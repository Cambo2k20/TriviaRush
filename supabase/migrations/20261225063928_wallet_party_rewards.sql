-- Keep participation on the same ephemeral seat as the accepted answers.
-- Never infer an early exit from a heartbeat timeout or a new connection.
alter table trivia_private.party_seats
  add column wallet_inputs smallint not null default 0,
  add column wallet_left boolean not null default false;

create function trivia_private.note_party_input()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Rush accepts one answer per question. Climb suggestions are editable
  -- and need only establish participation, even if a lifeline clears them.
  if old.choice is null and new.choice is not null then
    new.wallet_inputs := old.wallet_inputs + 1;
  end if;
  if new.seen = '-infinity' and not old.wallet_left then
    -- Leaving a terminal reveal or a result cannot rewrite the reason shown
    -- on a later reconnect. The game has already settled at that point.
    new.wallet_left := not exists (
      select from trivia_private.party_rooms r
      join trivia_private.wallet_completions c on c.run_id=r.wallet_run_id
      where r.id=new.room_id and c.player_id=new.player_id
    );
  end if;
  return new;
end;
$$;
create trigger wallet_party_input before update of choice, seen on trivia_private.party_seats
  for each row when (new.playing and ((old.choice is null and new.choice is not null)
    or new.seen = '-infinity')) execute function trivia_private.note_party_input();

create function trivia_private.note_party_turn()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.phase = 'pick' and new.game_started_at is distinct from old.game_started_at then
    -- Rematches reuse seats, even when switching between lobby games.
    update trivia_private.party_seats set wallet_inputs = 0, wallet_left = false
      where room_id = new.id and (wallet_inputs > 0 or wallet_left);
  elsif old.phase = 'climb_turn' and new.phase in ('climb_turn','climb_final')
      and (new.climb->'used' is distinct from old.climb->'used' or new.climb->>'result' = 'bank') then
    -- A validated bank or lifeline can be the captain's first action. Use
    -- the new captain after a handover. Automatic timeout choices never count.
    update trivia_private.party_seats set wallet_inputs = 1
      where room_id = new.id and seat = new.picker and playing and wallet_inputs = 0;
  end if;
  return new;
end;
$$;
create trigger wallet_party_turn before update of game_started_at, climb on trivia_private.party_rooms
  for each row execute function trivia_private.note_party_turn();

create function trivia_private.record_party_rewards(r trivia_private.party_rooms)
returns void language plpgsql set search_path = '' as $$
declare
  s trivia_private.party_seats%rowtype;
  solo boolean := cardinality(r.pick_order) = 1;
  coop boolean := r.phase in ('climb_reveal','climb_final');
  mode_name text := case when coop then case when solo then 'solo_climb' else 'climb' end
                         else case when solo then 'solo_rush' else 'party_rush' end end;
  prize_step integer := (r.climb->>'won')::integer;
  finish_day date := (clock_timestamp() at time zone 'UTC')::date;
  units jsonb;
begin
  -- Keep the frozen roster and stable wallet lock order even after a disconnect.
  for s in select * from trivia_private.party_seats
    where room_id = r.id and playing and seat = any(r.pick_order) order by player_id
  loop
    units := '{}';
    if r.wallet_version >= 2 and not s.wallet_left then
      if coop then
        -- The game resolves a bank, miss, timeout or summit to one final
        -- prize step. Never sum the ladder or split it between teammates.
        if s.wallet_inputs > 0 and prize_step between 1 and 12 then
          units := jsonb_build_object('climb_' || prize_step, 1);
        end if;
      elsif 2 * s.wallet_inputs >= r.qno then
        if solo then
          units := '{"solo_finish":1}';
        else
          units := '{"rush_finish":1}';
          if s.hits > 0 then units := units || jsonb_build_object('rush_hit', s.hits); end if;
          -- party_score stores the final round ranking including joint firsts.
          if s.prev_rank = 1 and s.score > 0 then
            units := units || '{"rush_win":1,"first_win":1}'::jsonb;
          end if;
        end if;
      end if;
    end if;
    perform trivia_private.finish_rewards(s.player_id, mode_name, r.wallet_run_id,
      r.wallet_version, units, finish_day);
  end loop;
end;
$$;

revoke all on function trivia_private.note_party_input(), trivia_private.note_party_turn(),
  trivia_private.record_party_rewards(trivia_private.party_rooms)
  from public, anon, authenticated, service_role;
