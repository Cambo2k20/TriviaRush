-- Keep R1's start and terminal triggers. Each mode assesses its own frozen
-- result, including games that nobody polls after the last answer.
create or replace function trivia_private.record_wallet_finish() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.wallet_version is null then return null; end if;
  case tg_table_name
    when 'game_runs' then perform trivia_private.record_solo_rewards(new);
    when 'duel_matches' then perform trivia_private.record_duel_rewards(new);
    when 'daily_server_attempts' then perform trivia_private.record_daily_rewards(new);
    when 'party_rooms' then perform trivia_private.record_party_rewards(new);
  end case;
  return null;
end;
$$;

-- Retain the full validation, authorisation, game clocks and locked outcomes
-- in the original functions. Keep their public signatures compatible.
alter function public.finish_solo_game(uuid) set schema trivia_private;
alter function public.get_duel_state(uuid) set schema trivia_private;
alter function public.get_turn_challenge_state(uuid) set schema trivia_private;
revoke all on function trivia_private.finish_solo_game(uuid),
  trivia_private.get_duel_state(uuid), trivia_private.get_turn_challenge_state(uuid)
  from public, anon, authenticated, service_role;

create function public.finish_solo_game(p_run_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb := trivia_private.finish_solo_game(p_run_id);
begin
  return result || trivia_private.reward_fields(p_run_id,'solo_minimum');
end;
$$;

create function public.get_duel_state(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb := trivia_private.get_duel_state(p_match_id);
begin
  if result->>'status' = 'completed' then
    result := result || trivia_private.reward_fields(p_match_id,'duel');
  end if;
  return result;
end;
$$;

create function public.get_turn_challenge_state(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb := trivia_private.get_turn_challenge_state(p_match_id);
begin
  if result->>'status' = 'completed' then
    result := result || trivia_private.reward_fields(p_match_id,'duel');
  end if;
  return result;
end;
$$;

revoke all on function public.finish_solo_game(uuid), public.get_duel_state(uuid),
  public.get_turn_challenge_state(uuid) from public, anon, authenticated, service_role;
grant execute on function public.finish_solo_game(uuid), public.get_duel_state(uuid),
  public.get_turn_challenge_state(uuid) to authenticated;

alter function trivia_private.daily_server_state(text,date,uuid) rename to daily_server_summary;
create function trivia_private.daily_server_state(p_guild_id text, p_day date, p_player uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  result jsonb := trivia_private.daily_server_summary(p_guild_id,p_day,p_player);
  run uuid;
  answered integer;
begin
  if result->>'status' = 'complete' and p_player = auth.uid() then
    select wallet_run_id, (select count(*) from unnest(choices) pick where pick between 0 and 2)
      into run, answered from trivia_private.daily_server_attempts
      where guild_id=p_guild_id and challenge_day=p_day and player_id=p_player;
    result := result || trivia_private.reward_fields(run,
      case when answered >= 3 then 'already_paid' else 'participation' end);
  end if;
  return result;
end;
$$;
revoke all on function trivia_private.daily_server_state(text,date,uuid),
  trivia_private.daily_server_summary(text,date,uuid) from public, anon, authenticated, service_role;

-- Add private fields only to the caller's envelope, never to a roster row,
-- standings, history, or share text. Read after the existing route takes the
-- room lock and resolves actions, timeouts and rematches.
create function trivia_private.party_with_rewards(
  guild text, instance text, client uuid, action text, expected uuid, pick integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb := trivia_private.party_route(guild,instance,client,action,expected,pick);
  snapshot record;
begin
  if result->>'phase' <> 'lobby' and result ? 'step' then
    select r.wallet_run_id, r.phase, r.qno, r.climb, r.rush_done, rules.rates, s.wallet_left,
       s.wallet_inputs > 0 and not s.wallet_left as eligible
    into snapshot
    from trivia_private.party_rooms r
    join trivia_private.wallet_rules rules on rules.version=r.wallet_version and rules.rates <> '{}'
    join trivia_private.party_seats s on s.room_id=r.id and s.player_id=auth.uid()
      and s.playing and s.seat=any(r.pick_order)
    where r.guild_id=guild and r.instance_id=instance and r.step=(result->>'step')::uuid;
    if found then
      if snapshot.phase in ('final','climb_final') then
        result := result || trivia_private.reward_fields(snapshot.wallet_run_id,
          case when snapshot.wallet_left then 'left'
               when snapshot.phase = 'final' then 'participation'
               when not snapshot.eligible then 'voice_only'
               else 'no_checkpoint' end);
      elsif snapshot.phase in ('climb_turn','climb_reveal') then
        result := result || jsonb_build_object('coin_preview',jsonb_build_object(
          'target', (snapshot.rates->>('climb_' || snapshot.qno))::integer,
          'bank', coalesce((snapshot.rates->>('climb_' || (snapshot.climb->>'won')))::integer,0),
          'safe', coalesce((snapshot.rates->>('climb_' || (snapshot.climb->>'safe')))::integer,0),
          'eligible',snapshot.eligible) ||
          case when snapshot.wallet_left then '{"left":true}'::jsonb else '{}'::jsonb end);
      end if;
      -- At the last reveal the run is already settled. Leaving it is safe.
      if not snapshot.wallet_left and snapshot.phase not in ('final','climb_final')
         and not (snapshot.phase='reveal' and snapshot.rush_done)
         and not (snapshot.phase='climb_reveal' and snapshot.climb->>'result' in ('miss','timeout','summit')) then
        result := result || '{"coins_enabled":true}'::jsonb;
      end if;
    end if;
  end if;
  return result;
end;
$$;
revoke all on function trivia_private.party_with_rewards(text,text,uuid,text,uuid,integer)
  from public, anon, authenticated, service_role;
grant execute on function trivia_private.party_with_rewards(text,text,uuid,text,uuid,integer)
  to authenticated;
create or replace function public.party_rush(p_guild text,p_instance text,p_client uuid,
  p_action text default 'view',p_step uuid default null,p_pick int default null)
returns jsonb language sql security invoker set search_path = ''
return trivia_private.party_with_rewards(p_guild,p_instance,p_client,p_action,p_step,p_pick);
revoke execute on function trivia_private.party_route(text,text,uuid,text,uuid,integer) from authenticated;
