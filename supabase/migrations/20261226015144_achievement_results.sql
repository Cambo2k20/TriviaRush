-- R5 integration. Process each player's events in their original order.
-- Failure to apply a new rule never undoes the score, R2 receipt or R3 XP.
create or replace function trivia_private.process_achievement_events(who uuid)
returns void language plpgsql set search_path='' as $$
declare
  e trivia_private.achievement_events%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('achievements:' || who::text,0));
  for e in select * from trivia_private.achievement_events where player_id=who
    and processed_at is null order by seq limit 25 for update
  loop
    if e.retry_at>clock_timestamp() then return; end if;
    begin
      perform trivia_private.advance_achievements(who,e.run_id,e.mode,e.day,e.facts);
      perform trivia_private.advance_goals(who,e.run_id,e.mode,e.day,e.facts);
      update trivia_private.achievement_events set processed_at=clock_timestamp(),
        attempts=attempts+1,last_error_code=null where player_id=who and run_id=e.run_id;
    exception when others then
      update trivia_private.achievement_events set attempts=attempts+1,last_error_code=sqlstate,
        retry_at=clock_timestamp()+interval '1 minute'*(1 << least(attempts,6))
        where player_id=who and run_id=e.run_id;
      return;
    end;
  end loop;
end;
$$;

-- Reuse the existing one-minute job. Skip players already being processed
-- by a match rather than waiting with an unrelated wallet lock held.
alter function trivia_private.retry_wallet_completions() rename to retry_wallet_and_goals;
create function trivia_private.retry_wallet_completions()
returns void language plpgsql set search_path='' as $$
declare
  who uuid;
begin
  perform trivia_private.retry_wallet_and_goals();
  for who in
    select player_id from (select distinct on (player_id) player_id,seq,retry_at
      from trivia_private.achievement_events where processed_at is null order by player_id,seq) heads
    where retry_at<=clock_timestamp() order by player_id limit 50
  loop
    if pg_try_advisory_xact_lock(hashtextextended('achievements:' || who::text,0)) then
      perform trivia_private.process_achievement_events(who);
    end if;
  end loop;
end;
$$;

create function trivia_private.achievement_fields(p_run uuid)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  me uuid := auth.uid();
  titles jsonb;
  goals jsonb;
begin
  if not exists (select from trivia_private.achievement_events e where e.player_id=me
      and e.run_id=p_run and e.processed_at is not null and (e.facts->>'eligible')::boolean)
    then return '{}'; end if;
  titles := trivia_private.run_titles(me,p_run);
  goals := trivia_private.run_goals(me,p_run);
  if goals is null and titles='[]'::jsonb then return '{}'; end if;
  return jsonb_build_object('achievements',jsonb_build_object('titles',titles,'goals',goals));
end;
$$;

-- R2 skips the party reward helper while earnings are paused. In the lobby
-- modes attach R5 via the verified final-step R3 projection in either case.
alter function trivia_private.party_category_fields(text,text,jsonb) rename to party_mastery_fields;
create function trivia_private.party_category_fields(guild text,instance text,result jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  data jsonb := trivia_private.party_mastery_fields(guild,instance,result);
  run uuid;
begin
  if data ? 'category_xp' then
    select wallet_run_id into run from trivia_private.party_rooms
      where guild_id=guild and instance_id=instance and step=(result->>'step')::uuid;
    data := data || trivia_private.achievement_fields(run);
  end if;
  return data;
end;
$$;

-- The existing private receipts already sum all posted reward reasons with
-- the same player and run. Suppress partial totals during a bonus retry.
alter function trivia_private.reward_fields(uuid,text) rename to base_reward_fields;
create function trivia_private.reward_fields(p_run uuid,zero_notice text)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  data jsonb := trivia_private.base_reward_fields(p_run,zero_notice);
begin
  if data ? 'reward' and trivia_private.pending_goals(auth.uid(),p_run) then
    data := '{"reward":{"pending":true,"total":0,"items":[]}}';
  end if;
  if exists (select from trivia_private.wallet_completions where player_id=auth.uid() and run_id=p_run
             and mode in ('solo','daily','live_duel','turn_based')) then
    data := data || trivia_private.achievement_fields(p_run);
  end if;
  return data;
end;
$$;

revoke all on function trivia_private.retry_wallet_completions(),trivia_private.retry_wallet_and_goals(),
  trivia_private.process_achievement_events(uuid),trivia_private.achievement_fields(uuid),
  trivia_private.party_category_fields(text,text,jsonb),trivia_private.reward_fields(uuid,text)
  from public,anon,authenticated,service_role;

-- Apply this last migration only for the approved tracking release. Bonus
-- payments require a separate decision. Neither R2 nor shop flags change.
update trivia_private.achievement_settings set tracking=true where singleton;
