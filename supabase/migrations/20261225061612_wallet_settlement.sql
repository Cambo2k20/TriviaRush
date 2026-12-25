-- R1b. Game hooks supply server-observed units. Only the pinned rule sets prices.
-- Persist the completion outside the optional credit subtransaction so a failure
-- leaves a retryable record and does not roll back the match.
create table trivia_private.wallet_completions (
  player_id uuid not null references public.profiles on delete cascade,
  run_id uuid not null,
  mode text not null check (mode in ('solo','live_duel','turn_based','daily',
    'party_rush','solo_rush','climb','solo_climb')),
  rule_version integer not null references trivia_private.wallet_rules(version),
  units jsonb not null check (trivia_private.valid_coin_map(units)),
  completed_at timestamptz not null default clock_timestamp(),
  settled_at timestamptz,
  retry_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  last_error_code text,
  primary key (player_id, run_id)
);
create index wallet_pending on trivia_private.wallet_completions(retry_at, player_id)
  where settled_at is null;
create index wallet_player_pending on trivia_private.wallet_completions(player_id)
  where settled_at is null;
alter table trivia_private.wallet_completions enable row level security;
revoke all on trivia_private.wallet_completions from public, anon, authenticated, service_role;

create function trivia_private.settle_wallet_run(p_player uuid, p_run uuid)
returns void language plpgsql set search_path = '' as $$
declare
  job trivia_private.wallet_completions%rowtype;
  prices jsonb;
  item record;
  coins bigint;
begin
  select * into job from trivia_private.wallet_completions
    where player_id = p_player and run_id = p_run and settled_at is null for update;
  if not found then return; end if;

  begin
    select rates into strict prices from trivia_private.wallet_rules where version = job.rule_version;
    for item in select * from jsonb_each_text(job.units) order by key loop
      coins := (prices ->> item.key)::bigint * item.value::bigint;
      if coins is null then
        raise exception using errcode = '22023', message = 'Unknown reward reason for this rule version';
      elsif coins > 0 then
        perform trivia_private.post_wallet_entry(p_player, 'reward', p_run, item.key, coins, job.rule_version);
      end if;
    end loop;
    update trivia_private.wallet_completions
      set settled_at = clock_timestamp(), attempts = attempts + 1, retry_at = null, last_error_code = null
      where player_id = p_player and run_id = p_run;
  exception when others then
    -- Even a partial multi-reason posting has rolled back here. Store no error text or player data.
    update trivia_private.wallet_completions
      set attempts = attempts + 1, last_error_code = sqlstate,
          retry_at = clock_timestamp() + interval '1 minute' * (1 << least(attempts, 6))
      where player_id = p_player and run_id = p_run;
  end;
end;
$$;

create function trivia_private.complete_wallet_run(
  p_player uuid, p_mode text, p_run uuid, p_version integer, p_units jsonb default '{}'
) returns void language plpgsql set search_path = '' as $$
begin
  if p_version is null or not exists (
    select from public.profiles p join auth.users u on u.id = p.id
      where p.id = p_player and not u.is_anonymous and u.deleted_at is null
  ) then return; end if;

  insert into trivia_private.wallet_completions(player_id, run_id, mode, rule_version, units)
    values (p_player, p_run, p_mode, p_version, p_units)
    on conflict (player_id, run_id) do nothing;
  -- A duplicate event cannot replace the frozen facts, even if the rule has changed.
  if found then
    perform trivia_private.settle_wallet_run(p_player, p_run);
  end if;
end;
$$;

create function trivia_private.retry_wallet_completions()
returns void language plpgsql set search_path = '' as $$
declare
  job record;
begin
  -- Take the oldest due jobs, then lock balances in the same order as multiplayer finishes.
  for job in
    select * from (
      select player_id, run_id from trivia_private.wallet_completions
      where settled_at is null and retry_at <= statement_timestamp()
      order by retry_at, player_id limit 50 for update skip locked
    ) due order by player_id, run_id
  loop
    perform trivia_private.settle_wallet_run(job.player_id, job.run_id);
  end loop;
end;
$$;
revoke all on function trivia_private.complete_wallet_run(uuid,text,uuid,integer,jsonb),
  trivia_private.settle_wallet_run(uuid,uuid), trivia_private.retry_wallet_completions()
  from public, anon, authenticated, service_role;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('retry-wallet-completions','* * * * *',
      'select trivia_private.retry_wallet_completions()');
  end if;
end;
$$;

-- One read snapshot and no target-player parameter. Return only display fields.
create function public.get_my_wallet()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := trivia_private.require_permanent_player();
begin
  return jsonb_build_object(
    'balance', coalesce((select balance from trivia_private.wallets where player_id = me), 0),
    'pending', exists (select from trivia_private.wallet_completions where player_id = me and settled_at is null),
    'transactions', coalesce((
      select jsonb_agg(t order by t.created_at desc, t.id desc)
        from (select id, amount, reason, created_at from trivia_private.wallet_entries
              where player_id = me order by created_at desc, id desc limit 10) t
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.get_my_wallet() from public, anon, authenticated, service_role;
grant execute on function public.get_my_wallet() to authenticated;
