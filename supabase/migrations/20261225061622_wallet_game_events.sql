-- R1 records completions with no earning reasons. R2 can supply the eligible
-- units at these same server transitions. Leave in-flight games unversioned.
alter table public.game_runs add column wallet_version integer;
alter table public.duel_matches add column wallet_version integer;
alter table trivia_private.daily_server_attempts
  add column wallet_version integer, add column wallet_run_id uuid;
alter table trivia_private.party_rooms
  add column wallet_version integer, add column wallet_run_id uuid;

create function trivia_private.pin_wallet_rules() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.wallet_version := trivia_private.current_wallet_version();
  -- Daily keys contain a guild ID and party rooms survive rematches. Keep
  -- those keys out of the ledger and stamp one opaque ID per attempt.
  if tg_table_name in ('daily_server_attempts', 'party_rooms') then
    new.wallet_run_id := gen_random_uuid();
  end if;
  return new;
end;
$$;
revoke all on function trivia_private.pin_wallet_rules() from public, anon, authenticated, service_role;

create trigger wallet_solo_start before insert on public.game_runs
  for each row when (new.status = 'active') execute function trivia_private.pin_wallet_rules();

-- A live invitation only becomes a game when a guest joins. A turn-based
-- challenge starts immediately and keeps its rules for the second turn.
create trigger wallet_live_start before update of status on public.duel_matches
  for each row when (new.match_format = 'live' and old.status = 'waiting' and new.status = 'countdown')
  execute function trivia_private.pin_wallet_rules();
create trigger wallet_turn_start before insert on public.duel_matches
  for each row when (new.match_format = 'turn_based' and new.status = 'host_turn')
  execute function trivia_private.pin_wallet_rules();

create trigger wallet_daily_start before insert on trivia_private.daily_server_attempts
  for each row when (new.finished_at is null) execute function trivia_private.pin_wallet_rules();

-- Both party modes enter pick when the server freezes the starting roster.
create trigger wallet_party_start before update of game_started_at on trivia_private.party_rooms
  for each row when (new.phase = 'pick' and new.game_started_at is not null
    and old.game_started_at is distinct from new.game_started_at)
  execute function trivia_private.pin_wallet_rules();

create function trivia_private.record_wallet_finish() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  participant uuid;
  mode_name text;
begin
  if new.wallet_version is null then return null; end if;

  if tg_table_name = 'game_runs' then
    perform trivia_private.complete_wallet_run(new.player_id, 'solo', new.id, new.wallet_version);
  elsif tg_table_name = 'daily_server_attempts' then
    perform trivia_private.complete_wallet_run(new.player_id, 'daily', new.wallet_run_id, new.wallet_version);
  elsif tg_table_name = 'duel_matches' then
    mode_name := case when new.match_format = 'live' then 'live_duel' else 'turn_based' end;
    -- Lock wallets in a stable order across concurrent group finishes.
    for participant in select player_id from public.duel_players
      where match_id = new.id order by player_id
    loop
      perform trivia_private.complete_wallet_run(participant, mode_name, new.id, new.wallet_version);
    end loop;
  elsif tg_table_name = 'party_rooms' then
    mode_name := case
      when new.phase = 'reveal' then
        case when cardinality(new.pick_order) = 1 then 'solo_rush' else 'party_rush' end
      else case when cardinality(new.pick_order) = 1 then 'solo_climb' else 'climb' end
    end;
    -- Keep disconnected players. Never infer the starting format or roster
    -- from the number of connections that survived until the last reveal.
    for participant in select player_id from trivia_private.party_seats
      where room_id = new.id and playing and seat = any(new.pick_order) order by player_id
    loop
      perform trivia_private.complete_wallet_run(participant, mode_name, new.wallet_run_id, new.wallet_version);
    end loop;
  end if;
  return null;
end;
$$;
revoke all on function trivia_private.record_wallet_finish() from public, anon, authenticated, service_role;

create trigger wallet_solo_finish after update of completed_session_id on public.game_runs
  for each row when (old.completed_session_id is null and new.completed_session_id is not null
    and new.status = 'completed') execute function trivia_private.record_wallet_finish();
create trigger wallet_duel_finish after update of status on public.duel_matches
  for each row when (old.status <> 'completed' and new.status = 'completed')
  execute function trivia_private.record_wallet_finish();
create trigger wallet_daily_finish after update of finished_at on trivia_private.daily_server_attempts
  for each row when (old.finished_at is null and new.finished_at is not null)
  execute function trivia_private.record_wallet_finish();

-- Settle at the terminal reveal even if nobody opens the results screen.
-- A bank is the only Climb ending that skips the reveal. A protected miss
-- stays in climb_turn and the next question after a normal hit is unpaid.
create trigger wallet_party_finish after update of phase on trivia_private.party_rooms
  for each row when (old.phase <> new.phase and (
    (new.phase = 'reveal' and new.rush_done)
    or (new.phase = 'climb_reveal' and new.climb->>'result' in ('summit','miss','timeout'))
    or (new.phase = 'climb_final' and new.climb->>'result' = 'bank')
  )) execute function trivia_private.record_wallet_finish();
