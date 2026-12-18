-- Keep the current scoring and award triggers, including two game sessions
-- per completed duel. This migration never rewrites a previous result.
create function trivia_private.settle_live_duel(p_match_id uuid, p_now timestamptz, p_leaver uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_match public.duel_matches%rowtype;
  v_host public.duel_players%rowtype;
  v_guest public.duel_players%rowtype;
  v_host_outcome text;
  v_guest_outcome text;
  v_winner_id uuid;
  v_reason text;
  v_duration integer;
  v_average integer;
  v_session_id uuid;
begin
  select * into v_match
  from public.duel_matches
  where id = p_match_id and match_format = 'live'
  for update;

  if not found then
    raise exception 'Duel does not exist';
  end if;

  if v_match.status = 'completed' then
    return jsonb_build_object(
      'status', v_match.status,
      'match_id', v_match.id,
      'winner_id', v_match.winner_id,
      'result_reason', v_match.result_reason
    );
  end if;

  if v_match.status not in ('countdown', 'active')
     or v_match.ends_at is null
     or p_now is null or p_now < v_match.starts_at
     or (p_now < v_match.ends_at and p_leaver is null) then
    raise exception 'Duel is not ready to be finalised';
  end if;

  select * into v_host
  from public.duel_players
  where match_id = v_match.id and player_role = 'host'
  for update;

  select * into v_guest
  from public.duel_players
  where match_id = v_match.id and player_role = 'guest'
  for update;

  if v_host.player_id is null or v_guest.player_id is null then
    update public.duel_matches
    set status = 'cancelled', updated_at = p_now
    where id = v_match.id;
    return jsonb_build_object('status', 'cancelled', 'match_id', v_match.id);
  end if;

  -- Only an explicit departure before the deadline overrides the score.
  -- A stale connection alone never costs a player the win.
  if p_now < v_match.ends_at and p_leaver = v_guest.player_id then
    v_host_outcome := 'win';
    v_guest_outcome := 'forfeit';
    v_winner_id := v_host.player_id;
    v_reason := 'forfeit';
  elsif p_now < v_match.ends_at and p_leaver = v_host.player_id then
    v_host_outcome := 'forfeit';
    v_guest_outcome := 'win';
    v_winner_id := v_guest.player_id;
    v_reason := 'forfeit';
  elsif v_host.score > v_guest.score then
    v_host_outcome := 'win';
    v_guest_outcome := 'loss';
    v_winner_id := v_host.player_id;
    v_reason := 'score';
  elsif v_guest.score > v_host.score then
    v_host_outcome := 'loss';
    v_guest_outcome := 'win';
    v_winner_id := v_guest.player_id;
    v_reason := 'score';
  else
    v_host_outcome := 'draw';
    v_guest_outcome := 'draw';
    v_winner_id := null;
    v_reason := 'draw';
  end if;

  update public.duel_players
  set
    outcome = case
      when player_role = 'host' then v_host_outcome
      else v_guest_outcome
    end,
    updated_at = p_now
  where match_id = v_match.id;

  v_duration := extract(epoch from (v_match.ends_at - v_match.starts_at))::integer;

  for v_host in
    select *
    from public.duel_players
    where match_id = v_match.id
    order by player_role
  loop
    if v_host.completed_session_id is null then
      v_average := case
        when v_host.questions_answered = 0 then null
        else greatest(
          50,
          round(v_host.total_response_ms::numeric / v_host.questions_answered)::integer
        )
      end;

      insert into public.game_sessions (
        player_id,
        game_mode,
        category,
        questions_answered,
        correct_answers,
        incorrect_answers,
        score,
        best_streak,
        average_response_ms,
        duration_seconds,
        played_at,
        duel_match_id
      )
      values (
        v_host.player_id,
        v_match.game_mode,
        v_match.category_id,
        v_host.questions_answered,
        v_host.correct_answers,
        v_host.incorrect_answers,
        v_host.score,
        v_host.best_streak,
        v_average,
        v_duration,
        least(p_now, v_match.ends_at),
        v_match.id
      )
      returning id into v_session_id;

      update public.duel_players
      set completed_session_id = v_session_id
      where match_id = v_match.id and player_id = v_host.player_id;
    end if;
  end loop;

  update public.duel_matches
  set
    status = 'completed',
    winner_id = v_winner_id,
    result_reason = v_reason,
    completed_at = least(p_now, v_match.ends_at),
    updated_at = p_now
  where id = v_match.id;

  return jsonb_build_object(
    'status', 'completed',
    'match_id', v_match.id,
    'winner_id', v_winner_id,
    'result_reason', v_reason
  );
end;
$function$;

revoke all on function trivia_private.settle_live_duel(uuid,timestamptz,uuid)
  from public,anon,authenticated,service_role;

-- Preserve the signature used by get_duel_state, submissions and admission.
create or replace function trivia_private.finalise_duel(p_match_id uuid, p_now timestamptz default clock_timestamp())
returns jsonb language sql security definer set search_path = '' as $$
  select trivia_private.settle_live_duel(p_match_id, p_now, null);
$$;

create function player_controls.leave_live_duel(p_match_id uuid, p_forfeit boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := trivia_private.require_permanent_player();
  m public.duel_matches%rowtype;
  at_time timestamptz;
begin
  select * into m from public.duel_matches
  where id=p_match_id and match_format='live'
    and (me in (host_id,guest_id) or (status='waiting' and invited_player_id=me))
  for update;
  if not found then raise exception 'Live duel unavailable'; end if;
  at_time := clock_timestamp();

  if m.status in ('completed','cancelled') then
    return jsonb_build_object('status',m.status);
  elsif m.status='waiting' or (m.status='countdown' and at_time < m.starts_at) then
    update public.duel_matches set status='cancelled', closed_at=at_time,
      closed_reason=case when me=m.host_id then 'host_cancelled' else 'declined' end,
      updated_at=at_time where id=m.id;
    return jsonb_build_object('status','cancelled');
  elsif at_time >= m.ends_at then
    return trivia_private.finalise_duel(m.id, m.ends_at);
  elsif p_forfeit is not true then
    -- A room can start while a player is reading the confirmation.
    return jsonb_build_object('status','confirm_forfeit');
  end if;
  return trivia_private.settle_live_duel(m.id, at_time, me);
end;
$$;

-- This read is scoped to the current account. It does not reset clocks,
-- expose answers or start the next question before the player reconnects.
alter table public.discord_links add column kept_game_alias boolean not null default false;

create function player_controls.keep_game_alias() returns void
language sql security definer set search_path = '' as $$
  update public.discord_links set kept_game_alias=true where user_id=auth.uid();
$$;

create function player_controls.get_game_recovery(p_saved_match uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'server_now', statement_timestamp(),
    'solo', (
      select jsonb_build_object('run_id',r.id,'category_id',r.category_id,
        'ends_at',r.ends_at,'score',r.score,'streak',r.streak,'best_streak',r.best_streak,
        'correct_answers',r.correct_answers,'questions_answered',r.questions_answered)
      from public.game_runs r
      where r.player_id=auth.uid() and r.status='active' and r.ends_at>statement_timestamp()
      order by r.started_at desc limit 1
    ),
    'duel', (
      select jsonb_build_object('match_id',m.id,'room_code',m.room_code,'match_format',m.match_format,
        'is_host',m.host_id=auth.uid(),'status',m.status)
      from public.duel_matches m
      join public.duel_players dp on dp.match_id=m.id and dp.player_id=auth.uid()
      where (m.match_format='live' and m.status in ('countdown','active') and m.ends_at>statement_timestamp())
         or (m.match_format='live' and m.id=p_saved_match and m.status='waiting' and m.waiting_expires_at>statement_timestamp())
         or (m.match_format='turn_based' and m.status in ('host_turn','guest_turn')
             and dp.round_status in ('countdown','active') and dp.round_ends_at>statement_timestamp())
      order by (m.status='waiting'), m.created_at desc limit 1
    ),
    'choose_nickname', exists (
      select 1 from public.discord_links d join public.profiles p on d.user_id=p.id
      where d.user_id=auth.uid() and not d.kept_game_alias and p.display_name ~ '^Player [0-9a-f]{8}$'
    )
  ) where auth.uid() is not null;
$$;

create function public.leave_live_duel(p_match_id uuid, p_forfeit boolean default false)
returns jsonb language sql security invoker set search_path = '' as $$
  select player_controls.leave_live_duel(p_match_id, p_forfeit);
$$;
create function public.get_game_recovery(p_saved_match uuid default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select player_controls.get_game_recovery(p_saved_match);
$$;
create function public.keep_game_alias() returns void
language sql security invoker set search_path = '' as $$
  select player_controls.keep_game_alias();
$$;
revoke all on function player_controls.leave_live_duel(uuid,boolean),public.leave_live_duel(uuid,boolean),
  player_controls.get_game_recovery(uuid),public.get_game_recovery(uuid),
  player_controls.keep_game_alias(),public.keep_game_alias() from public,anon,authenticated;
grant execute on function player_controls.leave_live_duel(uuid,boolean),public.leave_live_duel(uuid,boolean),
  player_controls.get_game_recovery(uuid),public.get_game_recovery(uuid),
  player_controls.keep_game_alias(),public.keep_game_alias() to authenticated;

-- Neither browser has to stay open. Rows already being settled by a player
-- are skipped. The existing finaliser serialises retries on the match row.
create function trivia_private.settle_overdue_live_duels() returns void
language plpgsql set search_path = '' as $$
declare due record;
begin
  for due in
    select id, status, ends_at from public.duel_matches
    where match_format='live' and (
      (status in ('countdown','active') and ends_at<=statement_timestamp())
      or (status='waiting' and waiting_expires_at<=statement_timestamp())
    )
    order by coalesce(ends_at,waiting_expires_at), id limit 100 for update skip locked
  loop
    if due.status='waiting' then
      update public.duel_matches set status='cancelled', closed_reason='expired',
        closed_at=waiting_expires_at, updated_at=statement_timestamp() where id=due.id;
    else
      perform trivia_private.finalise_duel(due.id, due.ends_at);
    end if;
  end loop;
end;
$$;
revoke all on function trivia_private.settle_overdue_live_duels() from public,anon,authenticated,service_role;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('settle-overdue-live-duels','* * * * *','select trivia_private.settle_overdue_live_duels()');
  end if;
end;
$$;

-- Update only the six superseded prompts. Do not reseed unrelated questions,
-- reorder other choices, or alter historic answers, scores and daily snapshots.
-- A fresh install runs the current seed after migrations.
do $$
declare
  patch record;
  existing public.trivia_questions%rowtype;
begin
  for patch in
    select * from (values
      ('entertainment-108', 'What is Iron Man''s civilian name?', '["Tony Stark","Bruce Banner","Steve Rogers"]'::jsonb, 0,
       'Which film won Best Picture at the 70th Academy Awards in 1998?', '["Titanic","Good Will Hunting","L.A. Confidential"]'::jsonb, 0,
       'Academy Awards - 1998 ceremony', 'https://www.oscars.org/oscars/ceremonies/1998', '2026-07-17'::date),
      ('got_001', 'What is the name of the fictional world in which Game of Thrones is primarily set?', '["Westeros","Middle-earth","Essos"]'::jsonb, 0,
       'Which continent contains King''s Landing and Winterfell in Game of Thrones?', '["Essos","Westeros","Sothoryos"]'::jsonb, 1,
       'George R. R. Martin - Westeros overview', 'https://georgerrmartin.com/grrm_merch/game-of-thrones-westeros-mousepad/', '2026-07-17'::date),
      ('history-020', 'Who was the Roman god of war?', '["Jupiter","Neptune","Mars"]'::jsonb, 2,
       'Which Roman emperor ordered the construction of a defensive wall across northern Britain?', '["Nero","Augustus","Hadrian"]'::jsonb, 2,
       'British Museum - Hadrian', 'https://www.britishmuseum.org/collection/term/BIOG140687', '2026-07-17'::date),
      ('hp_002', 'Who wrote the Harry Potter book series?', '["C.S. Lewis","J.K. Rowling","Suzanne Collins"]'::jsonb, 1,
       'Which publisher released the first UK edition of Harry Potter and the Philosopher''s Stone?', '["Scholastic","Bloomsbury","Penguin"]'::jsonb, 1,
       'Bloomsbury - Harry Potter and the Philosopher''s Stone', 'https://www.bloomsbury.com/uk/harry-potter-and-the-philosophers-stone-9781408855652/', '2026-07-17'::date),
      ('mcu_001', 'What is Tony Stark''s superhero alias?', '["Iron Man","War Machine","Star-Lord"]'::jsonb, 0,
       'Which film kicked off the Marvel Cinematic Universe?', '["The Incredible Hulk","Iron Man","Thor"]'::jsonb, 1,
       'Marvel - MCU 10 Year Anniversary Watch Guide', 'https://www.marvel.com/articles/movies/the-essential-marvel-cinematic-universe-watch-guide', '2026-07-17'::date),
      ('mcu_012', 'What is the name of Thor''s enchanted hammer in the MCU films?', '["Mjolnir","Stormbreaker","Gungnir"]'::jsonb, 0,
       'Who proves able to wield Mjolnir during the final battle in Avengers: Endgame?', '["Steve Rogers","Clint Barton","Bruce Banner"]'::jsonb, 0,
       'Marvel - Captain America wields Mjolnir', 'https://www.marvel.com/watch/trailers-and-extras/captain-america-steve-rogers-wields-mjolnir-avengers-endgame-official-clip', '2026-07-17'::date)
    ) as fixes(key,old_prompt,old_answers,old_index,prompt,answers,idx,source_name,source_url,verified_at)
  loop
    select * into existing from public.trivia_questions where question_key=patch.key for update;
    if not found or (existing.question_text,existing.answers,existing.correct_index)
        is not distinct from (patch.prompt,patch.answers,patch.idx) then continue; end if;

    if (existing.question_text,existing.answers,existing.correct_index)
        is distinct from (patch.old_prompt,patch.old_answers,patch.old_index) then
      raise exception 'Review unexpected question change for %',patch.key;
    end if;
    if exists (
      select 1 from public.game_run_questions q join public.game_runs r on r.id=q.run_id
      where q.question_id=existing.id and r.status='active' and r.ends_at>statement_timestamp()
    ) or exists (
      select 1 from public.duel_match_questions q join public.duel_matches m on m.id=q.match_id
      where q.question_id=existing.id and m.status not in ('completed','cancelled','waiting')
    ) then
      raise exception 'Question % is in use. Retry after the match.',patch.key;
    end if;
    update public.trivia_questions set question_text=patch.prompt, answers=patch.answers,
      correct_index=patch.idx,source_name=patch.source_name,source_url=patch.source_url,
      verified_at=patch.verified_at,updated_at=statement_timestamp() where id=existing.id;
  end loop;
end;
$$;
