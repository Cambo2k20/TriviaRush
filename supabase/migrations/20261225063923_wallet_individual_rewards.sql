-- R2a. Price only the server's accepted inputs and completed results. The R1
-- completion still exists for players who earned nothing.
create function trivia_private.record_solo_rewards(r public.game_runs)
returns void language plpgsql set search_path = '' as $$
declare
  units jsonb := '{}';
begin
  -- Passes have a NULL selection and still increment questions_answered.
  if r.wallet_version >= 2 and r.game_mode = 'rush_60' and
    (select count(selected_index) from public.game_run_answers where run_id = r.id) >= 3
  then
    units := '{"solo_finish":1}';
  end if;
  perform trivia_private.finish_rewards(r.player_id, 'solo', r.id, r.wallet_version, units);
end;
$$;

create function trivia_private.record_daily_rewards(r trivia_private.daily_server_attempts)
returns void language plpgsql set search_path = '' as $$
declare
  units jsonb := '{}';
begin
  -- The existing five-card pack records 3 for a timeout. Only the choices
  -- 0, 1 and 2 are answers. An ineligible pack leaves the day's claim open.
  if r.wallet_version >= 2 and cardinality(r.choices) = 5 and
    (select count(*) from unnest(r.choices) pick where pick between 0 and 2) >= 3
  then
    units := '{"daily_finish":1}';
    if r.score = 5 then units := units || '{"daily_perfect":1}'::jsonb; end if;
  end if;
  perform trivia_private.finish_rewards(r.player_id, 'daily', r.wallet_run_id, r.wallet_version,
    units, r.challenge_day);
end;
$$;

-- finish_turn_round clears the question clock before the other player's
-- result is settled. Remember whether that turn ended on an open question.
alter table public.duel_players add column wallet_turn_timeout boolean not null default false;
create function trivia_private.remember_turn_timeout()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.wallet_turn_timeout := old.current_question_started_at is not null;
  return new;
end;
$$;
create trigger wallet_turn_timeout before update of round_status on public.duel_players
  for each row when (old.round_status <> 'completed' and new.round_status = 'completed')
  execute function trivia_private.remember_turn_timeout();

create function trivia_private.record_duel_rewards(r public.duel_matches)
returns void language plpgsql set search_path = '' as $$
declare
  participant uuid;
  eligible boolean := false;
  mode_name text := case when r.match_format = 'live' then 'live_duel' else 'turn_based' end;
begin
  if r.wallet_version >= 2 and r.result_reason = 'score' and r.winner_id is not null then
    -- The timed deck is pre-generated. Count only each player's submitted
    -- cards (including passes) plus a final dealt card left open at timeout.
    -- A timeout during the answer reveal does not deal another card.
    select count(*) = 2 and bool_and(answered > 0 and 2 * answered >= dealt)
    into eligible from (
      select (select count(a.selected_index) from public.duel_answers a
              where a.match_id = r.id and a.player_id = p.player_id) as answered,
        p.questions_answered + case when
          (p.current_question_started_at is not null or p.wallet_turn_timeout)
          and exists (select from public.duel_match_questions d
                      where d.match_id = r.id and d.position = p.current_position)
          then 1 else 0 end as dealt
      from public.duel_players p where p.match_id = r.id
    ) participation;
  end if;

  for participant in select player_id from public.duel_players where match_id = r.id order by player_id loop
    perform trivia_private.finish_rewards(participant, mode_name, r.id, r.wallet_version,
      case when eligible and participant = r.winner_id then '{"duel_win":1}'::jsonb else '{}'::jsonb end);
  end loop;
end;
$$;

revoke all on function trivia_private.record_solo_rewards(public.game_runs),
  trivia_private.record_daily_rewards(trivia_private.daily_server_attempts),
  trivia_private.remember_turn_timeout(), trivia_private.record_duel_rewards(public.duel_matches)
  from public, anon, authenticated, service_role;
