-- Installing R2 leaves the R1 rules active. Only the owner can publish the
-- first paying version. Pausing creates an empty version for subsequent games.
create function trivia_private.set_earnings_enabled(enabled boolean)
returns integer language plpgsql strict set search_path = '' as $$
declare
  prior trivia_private.wallet_rules%rowtype;
  published integer;
  pilot constant jsonb := '{
    "rush_finish":20, "rush_hit":2, "rush_win":15, "first_win":25,
    "daily_finish":30, "daily_perfect":20, "duel_win":20, "solo_finish":10,
    "climb_1":2, "climb_2":4, "climb_3":7, "climb_4":10,
    "climb_5":15, "climb_6":20, "climb_7":30, "climb_8":40,
    "climb_9":50, "climb_10":65, "climb_11":85, "climb_12":150
  }';
begin
  lock table trivia_private.wallet_rules in share row exclusive mode;
  select * into strict prior from trivia_private.wallet_rules order by version desc limit 1;
  if (prior.rates <> '{}') = enabled then return prior.version; end if;
  insert into trivia_private.wallet_rules(version, rates)
    values (prior.version + 1, case when enabled then pilot else '{}'::jsonb end)
    returning version into published;
  return published;
end;
$$;

-- A claim belongs to the original completion, including while it is pending.
-- Daily packs and first Rush wins use separate slots for the same UTC date.
alter table trivia_private.wallet_completions add column claim_day date,
  add constraint wallet_claim_reason check (claim_day is null or
    (mode = 'daily' and units ? 'daily_finish') or
    (mode = 'party_rush' and units ? 'first_win'));
create unique index wallet_one_daily_claim
  on trivia_private.wallet_completions(player_id, mode, claim_day) where claim_day is not null;

create function trivia_private.finish_rewards(
  p_player uuid, p_mode text, p_run uuid, p_version integer, p_units jsonb, p_day date default null
) returns void language plpgsql set search_path = '' as $$
begin
  if p_version is null then return; end if;
  if p_version = 1 or not exists (
    select from trivia_private.wallet_rules where version = p_version and rates <> '{}'
  ) then
    p_units := '{}';
  end if;

  if (p_mode = 'daily' and p_units ? 'daily_finish') or
     (p_mode = 'party_rush' and p_units ? 'first_win') then
    if not exists (
      select from public.profiles p join auth.users u on u.id = p.id
      where p.id = p_player and not u.is_anonymous and u.deleted_at is null
    ) then return; end if;
    -- Let PostgreSQL arbitrate simultaneous eligible finishes on two servers.
    -- The losing request still gets its normal Rush award or a zero-coin Daily.
    insert into trivia_private.wallet_completions
      (player_id,run_id,mode,rule_version,units,claim_day)
      values (p_player,p_run,p_mode,p_version,p_units,
              coalesce(p_day,(statement_timestamp() at time zone 'UTC')::date))
      on conflict do nothing;
    if found then
      perform trivia_private.settle_wallet_run(p_player,p_run);
      return;
    end if;
    p_units := case when p_mode = 'daily' then '{}'::jsonb else p_units - 'first_win' end;
  end if;
  -- A replay of any run, even on a later day, retains its first completion.
  perform trivia_private.complete_wallet_run(p_player,p_mode,p_run,p_version,p_units);
end;
$$;

-- Empty object means no new result fields. Only posted, positive entries for
-- this caller and this game count. No IDs, rates, answer keys or balance.
create function trivia_private.reward_fields(p_run uuid, zero_notice text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('reward', jsonb_build_object(
      'pending', c.settled_at is null,
      'total', coalesce(sum(e.amount), 0),
      'items', coalesce(jsonb_agg(jsonb_build_object(
        'reason',e.reason, 'amount',e.amount, 'units',c.units->e.reason
      ) order by array_position(array['rush_finish','rush_hit','rush_win','first_win',
         'daily_finish','daily_perfect'],e.reason), e.reason)
        filter (where e.id is not null), '[]'::jsonb)
    ) || case when c.settled_at is not null and count(e.id) = 0
      then jsonb_build_object('notice',zero_notice) else '{}'::jsonb end)
    from trivia_private.wallet_completions c
    join trivia_private.wallet_rules rules on rules.version=c.rule_version and rules.rates <> '{}'
    left join trivia_private.wallet_entries e on c.settled_at is not null and
      e.player_id=c.player_id and e.source_id=c.run_id and e.kind='reward'
    where c.player_id=auth.uid() and c.run_id=p_run
    group by c.player_id, c.run_id
  ), '{}'::jsonb)
$$;

revoke all on function trivia_private.set_earnings_enabled(boolean),
  trivia_private.finish_rewards(uuid,text,uuid,integer,jsonb,date),
  trivia_private.reward_fields(uuid,text) from public, anon, authenticated, service_role;
