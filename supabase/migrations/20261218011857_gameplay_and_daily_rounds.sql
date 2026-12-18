-- Keep the three options exactly as dealt. Older decks have the original bank order.
-- Like question_id, these snapshots are private. Neither the answer key nor the
-- order in the source bank is returned to a player before they answer.
alter table public.game_run_questions add column card jsonb;
alter table public.duel_match_questions add column card jsonb;

-- Deal unseen questions first, then shuffle groups of ten from oldest to newest.
-- A pass still counts as unseen for solo coverage. In a duel, avoid anything
-- either participant recently saw, even if one of them passed on it.
create function trivia_private.draw_questions(players uuid[], category text, amount integer)
returns table (slot integer, question_id bigint, card jsonb)
language sql volatile set search_path = '' as $$
  with history as (
    select a.question_id, a.answered_at
    from public.game_runs r join public.game_run_answers a on a.run_id = r.id
    where r.player_id = any(players) and (cardinality(players) > 1 or a.selected_index is not null)
    union all
    select a.question_id, a.answered_at from public.duel_answers a
    where a.player_id = any(players) and (cardinality(players) > 1 or a.selected_index is not null)
  ), last_seen as (
    select h.question_id, max(h.answered_at) as seen from history h group by h.question_id
  ), pool as (
    select q.id, q.answers, q.correct_index, q.question_text,
      case when s.seen is null then -1 else (row_number() over (order by s.seen, q.id) - 1) / 10 end as batch
    from public.trivia_questions q left join last_seen s on s.question_id = q.id
    where q.is_active and (category = 'mixed' or q.category_id = category)
  ), dealt as (
    select (row_number() over (order by batch, random(), id))::integer as slot, id, answers, correct_index, question_text
    from pool order by slot limit amount
  )
  select d.slot, d.id, jsonb_build_object(
    'prompt', d.question_text, 'answer', d.answers ->> d.correct_index,
    'options', (select jsonb_agg(item order by random()) from jsonb_array_elements(d.answers) o(item)))
  from dealt d;
$$;
revoke all on function trivia_private.draw_questions(uuid[],text,integer)
  from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION trivia_private.game_run_question_payload(p_run_id uuid, p_position integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'position', grq.position,
    'question_id', q.id,
    'category_id', q.category_id,
    'category_label', qc.label,
    'difficulty', q.difficulty,
    'question', coalesce(grq.card ->> 'prompt', q.question_text),
    'answers', coalesce(grq.card -> 'options', q.answers)
  )
  from public.game_run_questions grq
  join public.trivia_questions q
    on q.id = grq.question_id
  join public.question_categories qc
    on qc.id = q.category_id
  where grq.run_id = p_run_id
    and grq.position = p_position
    and q.is_active;
$function$;

CREATE OR REPLACE FUNCTION trivia_private.duel_question_payload(p_match_id uuid, p_position integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'position', dmq.position,
    'question_id', q.id,
    'category_id', q.category_id,
    'category_label', qc.label,
    'difficulty', q.difficulty,
    'question', coalesce(dmq.card ->> 'prompt', q.question_text),
    'answers', coalesce(dmq.card -> 'options', q.answers)
  )
  from public.duel_match_questions dmq
  join public.trivia_questions q on q.id = dmq.question_id
  join public.question_categories qc on qc.id = q.category_id
  where dmq.match_id = p_match_id
    and dmq.position = p_position
    and q.is_active;
$function$;

CREATE OR REPLACE FUNCTION public.start_solo_game(p_game_mode text DEFAULT 'rush_60'::text, p_category text DEFAULT 'mixed'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_player_id uuid := auth.uid();
  v_mode public.game_modes%rowtype;
  v_category text := lower(btrim(coalesce(nullif(p_category, ''), 'mixed')));
  v_run_id uuid;
  v_started_at timestamptz := clock_timestamp();
  v_ends_at timestamptz;
  v_question_count integer;
begin
  if v_player_id is null then
    raise exception 'Player must be signed in';
  end if;

  if not exists (
    select 1 from public.profiles where id = v_player_id
  ) then
    raise exception 'Player profile does not exist';
  end if;

  select *
  into v_mode
  from public.game_modes
  where mode = lower(btrim(p_game_mode))
    and mode_family = 'solo'
    and is_active;

  if not found or v_mode.duration_seconds is null then
    raise exception 'Unknown or unsupported solo game mode';
  end if;

  if v_category <> 'mixed' and not exists (
    select 1
    from public.question_categories
    where id = v_category and is_active
  ) then
    raise exception 'Unknown question category';
  end if;

  select count(*)::integer
  into v_question_count
  from public.trivia_questions
  where is_active
    and (v_category = 'mixed' or category_id = v_category);

  if v_question_count < v_mode.max_questions then
    raise exception
      'Question bank is incomplete for category %: requires %, found %',
      v_category,
      v_mode.max_questions,
      v_question_count;
  end if;

  -- Record a disconnected round at its deadline, even if the player returns days later.
  perform trivia_private.finalise_solo_game(r.id, r.ends_at)
  from public.game_runs r
  where r.player_id = v_player_id
    and r.status = 'active'
    and r.ends_at <= v_started_at;

  if exists (
    select 1
    from public.game_runs
    where player_id = v_player_id
      and status = 'active'
  ) then
    raise exception 'Player already has an active game';
  end if;

  v_ends_at := v_started_at + make_interval(secs => v_mode.duration_seconds);

  insert into public.game_runs (
    player_id,
    game_mode,
    category_id,
    started_at,
    ends_at,
    current_question_started_at
  )
  values (
    v_player_id,
    v_mode.mode,
    v_category,
    v_started_at,
    v_ends_at,
    v_started_at
  )
  returning id into v_run_id;

  insert into public.game_run_questions (run_id, position, question_id, card)
  select v_run_id, slot, question_id, card
  from trivia_private.draw_questions(array[v_player_id], v_category, v_mode.max_questions);

  return jsonb_build_object(
    'run_id', v_run_id,
    'game_mode', v_mode.mode,
    'category_id', v_category,
    'duration_seconds', v_mode.duration_seconds,
    'server_now', v_started_at,
    'started_at', v_started_at,
    'ends_at', v_ends_at,
    'score', 0,
    'streak', 0,
    'best_streak', 0,
    'questions_answered', 0,
    'correct_answers', 0,
    'question', trivia_private.game_run_question_payload(v_run_id, 1)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_duel(p_category text DEFAULT 'mixed'::text, p_duration_seconds integer DEFAULT 60, p_invited_account_number bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_player_id uuid := trivia_private.require_permanent_player();
  v_category text := lower(btrim(coalesce(nullif(p_category, ''), 'mixed')));
  v_mode public.game_modes%rowtype;
  v_invited_id uuid;
  v_match_id uuid;
  v_room_code text;
begin
  select * into v_mode
  from public.game_modes
  where mode = 'duel_' || p_duration_seconds::text
    and mode_family = 'duel'
    and is_active;

  if not found then
    raise exception 'Duel length must be 30, 60 or 90 seconds';
  end if;

  if v_category <> 'mixed' and not exists (
    select 1 from public.question_categories
    where id = v_category and is_active
  ) then
    raise exception 'Unknown question category';
  end if;

  if (
    select count(*)
    from public.trivia_questions q
    where q.is_active
      and (v_category = 'mixed' or q.category_id = v_category)
  ) < v_mode.max_questions then
    raise exception 'Question bank is incomplete for this duel';
  end if;

  perform trivia_private.prepare_duel_players(array[v_player_id]);

  update public.duel_matches
  set status = 'cancelled', updated_at = now()
  where host_id = v_player_id
    and status = 'waiting';

  if p_invited_account_number is not null then
    select p.id into v_invited_id
    from public.profiles p
    join auth.users au on au.id = p.id and au.is_anonymous = false
    where p.account_number = p_invited_account_number;

    if v_invited_id is null then
      raise exception 'Permanent invited player not found';
    end if;

    if v_invited_id = v_player_id then
      raise exception 'You cannot challenge yourself';
    end if;
  end if;

  v_room_code := trivia_private.new_room_code();

  insert into public.duel_matches (
    room_code,
    host_id,
    invited_player_id,
    game_mode,
    category_id
  )
  values (
    v_room_code,
    v_player_id,
    v_invited_id,
    v_mode.mode,
    v_category
  )
  returning id into v_match_id;

  insert into public.duel_players (match_id, player_id, player_role)
  values (v_match_id, v_player_id, 'host');

  -- Deal a live match on join, once the guest is known.

  return jsonb_build_object(
    'match_id', v_match_id,
    'room_code', v_room_code,
    'status', 'waiting',
    'game_mode', v_mode.mode,
    'duration_seconds', v_mode.duration_seconds,
    'category_id', v_category,
    'invited_player_id', v_invited_id,
    'waiting_expires_at', now() + interval '15 minutes'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_turn_challenge(p_category text, p_duration_seconds integer, p_invited_account_number bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_player_id uuid := trivia_private.require_permanent_player();
  v_category text := lower(btrim(coalesce(nullif(p_category, ''), 'mixed')));
  v_mode public.game_modes%rowtype;
  v_invited_id uuid;
  v_match_id uuid;
  v_room_code text;
  v_now timestamptz := clock_timestamp();
  v_starts_at timestamptz;
  v_ends_at timestamptz;
begin
  perform trivia_private.prepare_duel_players(array[v_player_id]);
  v_now := clock_timestamp();
  perform trivia_private.advance_due_turn_challenges(v_now);

  if p_invited_account_number is null then
    raise exception 'Turn-based challenges require an opponent account number';
  end if;

  select * into v_mode
  from public.game_modes
  where mode = 'duel_' || p_duration_seconds::text
    and mode_family = 'duel'
    and is_active;

  if not found then
    raise exception 'Challenge length must be 30, 60 or 90 seconds';
  end if;

  if v_category <> 'mixed' and not exists (
    select 1
    from public.question_categories
    where id = v_category and is_active
  ) then
    raise exception 'Unknown question category';
  end if;

  if (
    select count(*)
    from public.trivia_questions q
    where q.is_active
      and (v_category = 'mixed' or q.category_id = v_category)
  ) < v_mode.max_questions then
    raise exception 'Question bank is incomplete for this challenge';
  end if;

  select p.id into v_invited_id
  from public.profiles p
  join auth.users au on au.id = p.id and au.is_anonymous = false
  where p.account_number = p_invited_account_number;

  if v_invited_id is null then
    raise exception 'Permanent invited player not found';
  end if;

  if v_invited_id = v_player_id then
    raise exception 'You cannot challenge yourself';
  end if;

  if (
    select count(*)
    from public.duel_matches dm
    where dm.match_format = 'turn_based'
      and dm.host_id = v_player_id
      and dm.status in ('host_turn', 'awaiting_response', 'guest_turn')
  ) >= 5 then
    raise exception 'You already have five outstanding turn-based challenges';
  end if;

  if exists (
    select 1
    from public.duel_matches dm
    where dm.match_format = 'turn_based'
      and dm.status in ('host_turn', 'awaiting_response', 'guest_turn')
      and least(dm.host_id::text, dm.guest_id::text)
          = least(v_player_id::text, v_invited_id::text)
      and greatest(dm.host_id::text, dm.guest_id::text)
          = greatest(v_player_id::text, v_invited_id::text)
  ) then
    raise exception 'An unfinished turn-based challenge already exists between these players';
  end if;

  v_room_code := trivia_private.new_room_code();
  v_starts_at := v_now + interval '5 seconds';
  v_ends_at := v_starts_at + make_interval(secs => v_mode.duration_seconds);

  insert into public.duel_matches (
    room_code,
    host_id,
    guest_id,
    invited_player_id,
    game_mode,
    category_id,
    match_format,
    status
  ) values (
    v_room_code,
    v_player_id,
    v_invited_id,
    v_invited_id,
    v_mode.mode,
    v_category,
    'turn_based',
    'host_turn'
  )
  returning id into v_match_id;

  insert into public.duel_players (
    match_id,
    player_id,
    player_role,
    round_status,
    round_starts_at,
    round_ends_at,
    current_question_started_at
  ) values (
    v_match_id,
    v_player_id,
    'host',
    'countdown',
    v_starts_at,
    v_ends_at,
    v_starts_at
  );

  insert into public.duel_players (
    match_id, player_id, player_role, round_status
  ) values (
    v_match_id, v_invited_id, 'guest', 'pending'
  );

  -- Both participants are known before the host's first turn.
  insert into public.duel_match_questions (match_id, position, question_id, card)
  select v_match_id, slot, question_id, card
  from trivia_private.draw_questions(array[v_player_id, v_invited_id], v_category, v_mode.max_questions);

  return jsonb_build_object(
    'match_id', v_match_id,
    'match_format', 'turn_based',
    'status', 'host_turn',
    'game_mode', v_mode.mode,
    'duration_seconds', v_mode.duration_seconds,
    'category_id', v_category,
    'starts_at', v_starts_at,
    'ends_at', v_ends_at,
    'server_now', v_now
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.join_duel(p_room_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_player_id uuid := trivia_private.require_permanent_player();
  v_match public.duel_matches%rowtype;
  v_duration integer;
  v_now timestamptz := clock_timestamp();
begin
  select * into v_match
  from public.duel_matches
  where room_code = upper(btrim(p_room_code)) and match_format = 'live';

  if not found then
    raise exception 'Duel room not found';
  end if;

  if v_match.status <> 'waiting' or v_match.waiting_expires_at <= v_now then
    raise exception 'Duel room is no longer available';
  end if;

  if v_match.host_id = v_player_id then
    raise exception 'The host cannot join their own room';
  end if;

  if v_match.invited_player_id is not null
     and v_match.invited_player_id <> v_player_id then
    raise exception 'This challenge is reserved for another player';
  end if;

  perform trivia_private.prepare_duel_players(array[v_player_id, v_match.host_id]);
  -- Another caller could have joined or cancelled while we waited for the locks.
  select * into v_match from public.duel_matches where id = v_match.id for update;
  v_now := clock_timestamp();
  if v_match.status <> 'waiting' or v_match.waiting_expires_at <= v_now then
    raise exception 'Duel room is no longer available';
  end if;

  select duration_seconds into v_duration
  from public.game_modes
  where mode = v_match.game_mode and mode_family = 'duel' and is_active;

  if v_duration is null then
    raise exception 'Duel mode is unavailable';
  end if;

  -- Only a locked waiting room can reach here. Preserve any pre-upgrade deck.
  if not exists (select 1 from public.duel_match_questions where match_id = v_match.id) then
    insert into public.duel_match_questions (match_id, position, question_id, card)
    select v_match.id, slot, question_id, card
    from trivia_private.draw_questions(array[v_match.host_id, v_player_id], v_match.category_id,
      (select max_questions from public.game_modes where mode = v_match.game_mode));
    if (select count(*) from public.duel_match_questions where match_id = v_match.id)
       < (select max_questions from public.game_modes where mode = v_match.game_mode) then
      raise exception 'Not enough questions to start this duel';
    end if;
  end if;
  v_now := clock_timestamp();

  update public.duel_matches
  set
    guest_id = v_player_id,
    status = 'countdown',
    starts_at = v_now + interval '5 seconds',
    ends_at = v_now + interval '5 seconds' + make_interval(secs => v_duration),
    updated_at = v_now
  where id = v_match.id
  returning * into v_match;

  update public.duel_players
  set current_question_started_at = v_match.starts_at, updated_at = v_now
  where match_id = v_match.id and player_role = 'host';

  insert into public.duel_players (
    match_id,
    player_id,
    player_role,
    current_question_started_at
  )
  values (v_match.id, v_player_id, 'guest', v_match.starts_at);

  return jsonb_build_object(
    'match_id', v_match.id,
    'room_code', v_match.room_code,
    'status', v_match.status,
    'starts_at', v_match.starts_at,
    'ends_at', v_match.ends_at,
    'server_now', v_now
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.submit_solo_answer(p_run_id uuid, p_position integer, p_selected_index integer, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_player_id uuid := auth.uid();
  v_run public.game_runs%rowtype;
  v_question record;
  v_existing public.game_run_answers%rowtype;
  v_now timestamptz := clock_timestamp();
  v_response_ms integer;
  v_is_correct boolean;
  v_new_streak integer;
  v_new_best_streak integer;
  v_speed_bonus integer;
  v_multiplier numeric;
  v_points integer := 0;
  v_correct_answer text;
  v_session_id uuid;
begin
  if p_request_id is null then
    raise exception 'Answer request ID is required';
  end if;

  if p_selected_index is not null
     and p_selected_index not between 0 and 2 then
    raise exception 'Selected answer index is invalid';
  end if;

  select *
  into v_run
  from public.game_runs
  where id = p_run_id
    and player_id = v_player_id
  for update;

  if not found then
    raise exception 'Game run does not exist';
  end if;

  select *
  into v_existing
  from public.game_run_answers
  where run_id = p_run_id
    and request_id = p_request_id;

  if found then
    select coalesce(d.card ->> 'answer', q.answers ->> q.correct_index)
    into v_correct_answer
    from public.game_run_questions d join public.trivia_questions q on q.id = d.question_id
    where d.run_id = v_existing.run_id and d.position = v_existing.position;

    return jsonb_build_object(
      'status', 'accepted',
      'idempotent_replay', true,
      'run_id', v_run.id,
      'position', v_existing.position,
      'is_correct', v_existing.is_correct,
      'correct_answer', v_correct_answer,
      'points_awarded', v_existing.points_awarded,
      'response_ms', v_existing.response_ms,
      'score', v_run.score,
      'streak', v_run.streak,
      'best_streak', v_run.best_streak,
      'questions_answered', v_run.questions_answered,
      'correct_answers', v_run.correct_answers,
      'server_now', v_now,
      'ends_at', v_run.ends_at,
      'next_question_at', v_run.next_question_at
    );
  end if;

  if v_run.status <> 'active' then
    raise exception 'Game is not active';
  end if;

  if v_now >= v_run.ends_at then
    v_session_id := trivia_private.finalise_solo_game(v_run.id, v_now);
    return jsonb_build_object(
      'status', case when v_session_id is null then 'expired' else 'completed' end,
      'run_id', v_run.id,
      'session_id', v_session_id,
      'server_now', v_now,
      'ends_at', v_run.ends_at
    );
  end if;

  if p_position is null or p_position <> v_run.current_position then
    raise exception 'Answer does not match the current question';
  end if;

  if v_run.current_question_started_at is null then
    raise exception 'Current question has not been delivered';
  end if;

  select q.id, coalesce(grq.card ->> 'answer', q.answers ->> q.correct_index) as answer,
         coalesce(grq.card -> 'options', q.answers) as options
  into v_question
  from public.game_run_questions grq
  join public.trivia_questions q
    on q.id = grq.question_id
  where grq.run_id = v_run.id
    and grq.position = v_run.current_position
    and q.is_active;

  if not found then
    raise exception 'Current question is unavailable';
  end if;

  v_response_ms := greatest(
    0,
    round(
      extract(epoch from (v_now - v_run.current_question_started_at)) * 1000
    )::integer
  );

  v_is_correct := p_selected_index is not null
    and (v_question.options ->> p_selected_index) = v_question.answer;

  if v_is_correct then
    v_new_streak := v_run.streak + 1;
    v_speed_bonus := greatest(0, 100 - floor(v_response_ms / 60.0)::integer);
    v_multiplier := least(
      3.0,
      1.0 + floor((v_new_streak - 1) / 3.0) * 0.5
    );
    v_points := round((100 + v_speed_bonus) * v_multiplier)::integer;
  else
    v_new_streak := 0;
  end if;

  v_new_best_streak := greatest(v_run.best_streak, v_new_streak);
  v_correct_answer := v_question.answer;

  insert into public.game_run_answers (
    run_id,
    position,
    question_id,
    request_id,
    selected_index,
    is_correct,
    response_ms,
    points_awarded,
    answered_at
  )
  values (
    v_run.id,
    v_run.current_position,
    v_question.id,
    p_request_id,
    p_selected_index,
    v_is_correct,
    v_response_ms,
    v_points,
    v_now
  );

  update public.game_runs
  set
    current_position = current_position + 1,
    current_question_started_at = null,
    next_question_at = v_now + case when v_is_correct then interval '850 milliseconds' else interval '1500 milliseconds' end,
    score = score + v_points,
    streak = v_new_streak,
    best_streak = v_new_best_streak,
    questions_answered = questions_answered + 1,
    correct_answers = correct_answers + case when v_is_correct then 1 else 0 end,
    incorrect_answers = incorrect_answers + case when v_is_correct then 0 else 1 end,
    total_response_ms = total_response_ms + v_response_ms,
    updated_at = v_now
  where id = v_run.id
  returning * into v_run;

  return jsonb_build_object(
    'status', 'accepted',
    'idempotent_replay', false,
    'run_id', v_run.id,
    'position', p_position,
    'is_correct', v_is_correct,
    'correct_answer', v_correct_answer,
    'points_awarded', v_points,
    'response_ms', v_response_ms,
    'score', v_run.score,
    'streak', v_run.streak,
    'best_streak', v_run.best_streak,
    'questions_answered', v_run.questions_answered,
    'correct_answers', v_run.correct_answers,
    'server_now', v_now,
    'ends_at', v_run.ends_at,
    'next_question_at', v_run.next_question_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.submit_duel_answer(p_match_id uuid, p_position integer, p_selected_index integer, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_player_id uuid := trivia_private.require_permanent_player();
  v_match public.duel_matches%rowtype;
  v_player public.duel_players%rowtype;
  v_existing public.duel_answers%rowtype;
  v_question record;
  v_now timestamptz := clock_timestamp();
  v_response_ms integer;
  v_is_correct boolean;
  v_new_streak integer;
  v_new_best_streak integer;
  v_speed_bonus integer;
  v_multiplier numeric;
  v_points integer := 0;
  v_correct_answer text;
begin
  if p_request_id is null then
    raise exception 'Answer request ID is required';
  end if;

  if p_selected_index is not null and p_selected_index not between 0 and 2 then
    raise exception 'Selected answer index is invalid';
  end if;

  select * into v_match
  from public.duel_matches
  where id = p_match_id
    and v_player_id in (host_id, guest_id)
  for update;

  if not found then
    raise exception 'Duel does not exist';
  end if;

  select * into v_player
  from public.duel_players
  where match_id = v_match.id and player_id = v_player_id
  for update;

  select * into v_existing
  from public.duel_answers
  where match_id = v_match.id
    and player_id = v_player_id
    and request_id = p_request_id;

  if found then
    select coalesce(d.card ->> 'answer', q.answers ->> q.correct_index)
    into v_correct_answer
    from public.duel_match_questions d join public.trivia_questions q on q.id = d.question_id
    where d.match_id = v_existing.match_id and d.position = v_existing.position;

    return jsonb_build_object(
      'status', 'accepted',
      'idempotent_replay', true,
      'position', v_existing.position,
      'is_correct', v_existing.is_correct,
      'correct_answer', v_correct_answer,
      'points_awarded', v_existing.points_awarded,
      'score', v_player.score,
      'streak', v_player.streak,
      'best_streak', v_player.best_streak,
      'questions_answered', v_player.questions_answered,
      'correct_answers', v_player.correct_answers,
      'server_now', v_now,
      'ends_at', v_match.ends_at,
      'next_question_at', v_player.next_question_at
    );
  end if;

  if v_match.status = 'countdown' and v_now >= v_match.starts_at then
    update public.duel_matches set status = 'active', updated_at = v_now
    where id = v_match.id;
    v_match.status := 'active';
  end if;

  if v_match.ends_at is not null and v_now >= v_match.ends_at then
    perform trivia_private.finalise_duel(v_match.id, v_now);
    return jsonb_build_object(
      'status', 'completed',
      'match_id', v_match.id,
      'server_now', v_now,
      'ends_at', v_match.ends_at
    );
  end if;

  if v_match.status <> 'active' then
    raise exception 'Duel has not started';
  end if;

  if p_position is null or p_position <> v_player.current_position then
    raise exception 'Answer does not match the current question';
  end if;

  if v_player.current_question_started_at is null
     or (v_player.next_question_at is not null and v_now < v_player.next_question_at) then
    raise exception 'Current question is not ready';
  end if;

  select q.id, coalesce(dmq.card ->> 'answer', q.answers ->> q.correct_index) as answer,
         coalesce(dmq.card -> 'options', q.answers) as options
  into v_question
  from public.duel_match_questions dmq
  join public.trivia_questions q on q.id = dmq.question_id
  where dmq.match_id = v_match.id
    and dmq.position = v_player.current_position
    and q.is_active;

  if not found then
    raise exception 'Current duel question is unavailable';
  end if;

  v_response_ms := greatest(
    0,
    round(extract(epoch from (v_now - v_player.current_question_started_at)) * 1000)::integer
  );
  v_is_correct := p_selected_index is not null
    and (v_question.options ->> p_selected_index) = v_question.answer;

  if v_is_correct then
    v_new_streak := v_player.streak + 1;
    v_speed_bonus := greatest(0, 100 - floor(v_response_ms / 60.0)::integer);
    v_multiplier := least(
      3.0,
      1.0 + floor((v_new_streak - 1) / 3.0) * 0.5
    );
    v_points := round((100 + v_speed_bonus) * v_multiplier)::integer;
  else
    v_new_streak := 0;
  end if;

  v_new_best_streak := greatest(v_player.best_streak, v_new_streak);
  v_correct_answer := v_question.answer;

  insert into public.duel_answers (
    match_id,
    player_id,
    position,
    question_id,
    request_id,
    selected_index,
    is_correct,
    response_ms,
    points_awarded,
    answered_at
  ) values (
    v_match.id,
    v_player_id,
    v_player.current_position,
    v_question.id,
    p_request_id,
    p_selected_index,
    v_is_correct,
    v_response_ms,
    v_points,
    v_now
  );

  update public.duel_players
  set
    current_position = current_position + 1,
    current_question_started_at = null,
    next_question_at = v_now + case when v_is_correct then interval '850 milliseconds' else interval '1500 milliseconds' end,
    score = score + v_points,
    streak = v_new_streak,
    best_streak = v_new_best_streak,
    questions_answered = questions_answered + 1,
    correct_answers = correct_answers + case when v_is_correct then 1 else 0 end,
    incorrect_answers = incorrect_answers + case when v_is_correct then 0 else 1 end,
    total_response_ms = total_response_ms + v_response_ms,
    last_seen_at = v_now,
    updated_at = v_now
  where match_id = v_match.id and player_id = v_player_id
  returning * into v_player;

  return jsonb_build_object(
    'status', 'accepted',
    'idempotent_replay', false,
    'position', p_position,
    'is_correct', v_is_correct,
    'correct_answer', v_correct_answer,
    'points_awarded', v_points,
    'score', v_player.score,
    'streak', v_player.streak,
    'best_streak', v_player.best_streak,
    'questions_answered', v_player.questions_answered,
    'correct_answers', v_player.correct_answers,
    'server_now', v_now,
    'ends_at', v_match.ends_at,
    'next_question_at', v_player.next_question_at
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.submit_turn_challenge_answer(p_match_id uuid, p_position integer, p_selected_index integer, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_player_id uuid := trivia_private.require_permanent_player();
  v_match public.duel_matches%rowtype;
  v_player public.duel_players%rowtype;
  v_existing public.duel_answers%rowtype;
  v_question record;
  v_now timestamptz := clock_timestamp();
  v_response_ms integer;
  v_is_correct boolean;
  v_new_streak integer;
  v_new_best_streak integer;
  v_speed_bonus integer;
  v_multiplier numeric;
  v_points integer := 0;
  v_correct_answer text;
begin
  if p_request_id is null then
    raise exception 'Answer request ID is required';
  end if;

  if p_selected_index is not null and p_selected_index not between 0 and 2 then
    raise exception 'Selected answer index is invalid';
  end if;

  select * into v_match
  from public.duel_matches
  where id = p_match_id
    and match_format = 'turn_based'
    and v_player_id in (host_id, guest_id)
  for update;

  if not found then
    raise exception 'Turn-based challenge does not exist';
  end if;

  select * into v_player
  from public.duel_players
  where match_id = v_match.id and player_id = v_player_id
  for update;

  select * into v_existing
  from public.duel_answers
  where match_id = v_match.id
    and player_id = v_player_id
    and request_id = p_request_id;

  if found then
    select coalesce(d.card ->> 'answer', q.answers ->> q.correct_index)
    into v_correct_answer
    from public.duel_match_questions d join public.trivia_questions q on q.id = d.question_id
    where d.match_id = v_existing.match_id and d.position = v_existing.position;

    return jsonb_build_object(
      'status', 'accepted',
      'idempotent_replay', true,
      'position', v_existing.position,
      'is_correct', v_existing.is_correct,
      'correct_answer', v_correct_answer,
      'points_awarded', v_existing.points_awarded,
      'score', v_player.score,
      'streak', v_player.streak,
      'best_streak', v_player.best_streak,
      'questions_answered', v_player.questions_answered,
      'correct_answers', v_player.correct_answers,
      'server_now', v_now,
      'ends_at', v_player.round_ends_at,
      'next_question_at', v_player.next_question_at
    );
  end if;

  if v_player.round_status = 'countdown'
     and v_now >= v_player.round_starts_at
     and v_now < v_player.round_ends_at then
    update public.duel_players
    set round_status = 'active', updated_at = v_now
    where match_id = v_match.id and player_id = v_player_id
    returning * into v_player;
  end if;

  if v_player.round_ends_at is not null and v_now >= v_player.round_ends_at then
    perform trivia_private.finish_turn_round(v_match.id, v_player_id, v_now);
    return jsonb_build_object(
      'status', 'round_completed',
      'match_id', v_match.id,
      'server_now', v_now,
      'ends_at', v_player.round_ends_at
    );
  end if;

  if v_player.round_status <> 'active'
     or not (
       (v_match.status = 'host_turn' and v_player.player_role = 'host')
       or (v_match.status = 'guest_turn' and v_player.player_role = 'guest')
     ) then
    raise exception 'Your turn-based round has not started';
  end if;

  if p_position is null or p_position <> v_player.current_position then
    raise exception 'Answer does not match the current question';
  end if;

  if v_player.current_question_started_at is null
     or (v_player.next_question_at is not null and v_now < v_player.next_question_at) then
    raise exception 'Current question is not ready';
  end if;

  select q.id, coalesce(dmq.card ->> 'answer', q.answers ->> q.correct_index) as answer,
         coalesce(dmq.card -> 'options', q.answers) as options
  into v_question
  from public.duel_match_questions dmq
  join public.trivia_questions q on q.id = dmq.question_id
  where dmq.match_id = v_match.id
    and dmq.position = v_player.current_position
    and q.is_active;

  if not found then
    raise exception 'Current challenge question is unavailable';
  end if;

  v_response_ms := greatest(
    0,
    round(
      extract(epoch from (v_now - v_player.current_question_started_at)) * 1000
    )::integer
  );
  v_is_correct := p_selected_index is not null
    and (v_question.options ->> p_selected_index) = v_question.answer;

  if v_is_correct then
    v_new_streak := v_player.streak + 1;
    v_speed_bonus := greatest(0, 100 - floor(v_response_ms / 60.0)::integer);
    v_multiplier := least(
      3.0,
      1.0 + floor((v_new_streak - 1) / 3.0) * 0.5
    );
    v_points := round((100 + v_speed_bonus) * v_multiplier)::integer;
  else
    v_new_streak := 0;
  end if;

  v_new_best_streak := greatest(v_player.best_streak, v_new_streak);
  v_correct_answer := v_question.answer;

  insert into public.duel_answers (
    match_id,
    player_id,
    position,
    question_id,
    request_id,
    selected_index,
    is_correct,
    response_ms,
    points_awarded,
    answered_at
  ) values (
    v_match.id,
    v_player_id,
    v_player.current_position,
    v_question.id,
    p_request_id,
    p_selected_index,
    v_is_correct,
    v_response_ms,
    v_points,
    v_now
  );

  update public.duel_players
  set
    current_position = current_position + 1,
    current_question_started_at = null,
    next_question_at = v_now + case when v_is_correct then interval '850 milliseconds' else interval '1500 milliseconds' end,
    score = score + v_points,
    streak = v_new_streak,
    best_streak = v_new_best_streak,
    questions_answered = questions_answered + 1,
    correct_answers = correct_answers + case when v_is_correct then 1 else 0 end,
    incorrect_answers = incorrect_answers + case when v_is_correct then 0 else 1 end,
    total_response_ms = total_response_ms + v_response_ms,
    last_seen_at = v_now,
    updated_at = v_now
  where match_id = v_match.id and player_id = v_player_id
  returning * into v_player;

  return jsonb_build_object(
    'status', 'accepted',
    'idempotent_replay', false,
    'position', p_position,
    'is_correct', v_is_correct,
    'correct_answer', v_correct_answer,
    'points_awarded', v_points,
    'score', v_player.score,
    'streak', v_player.streak,
    'best_streak', v_player.best_streak,
    'questions_answered', v_player.questions_answered,
    'correct_answers', v_player.correct_answers,
    'server_now', v_now,
    'ends_at', v_player.round_ends_at,
    'next_question_at', v_player.next_question_at
  );
end;
$function$;

-- Only the caller's submitted questions are eligible, and only after their
-- round has ended. No joins to the opponent's choices or to undealt questions.
create function public.get_round_review(p_round_id uuid, p_format text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with mine as (
    select a.position, a.selected_index, a.is_correct, a.points_awarded, a.question_id, d.card
    from public.game_runs r
    join public.game_run_answers a on a.run_id = r.id
    join public.game_run_questions d on d.run_id = r.id and d.position = a.position
    where p_format = 'solo' and r.id = p_round_id and r.player_id = auth.uid()
      and r.status = 'completed'
    union all
    select a.position, a.selected_index, a.is_correct, a.points_awarded, a.question_id, d.card
    from public.duel_matches m
    join public.duel_players p on p.match_id = m.id and p.player_id = auth.uid()
    join public.duel_answers a on a.match_id = p.match_id and a.player_id = p.player_id
    join public.duel_match_questions d on d.match_id = m.id and d.position = a.position
    where p_format = 'duel' and m.id = p_round_id
      and (m.status = 'completed' or (m.match_format = 'turn_based' and p.round_status = 'completed'))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'position', a.position, 'prompt', coalesce(a.card ->> 'prompt', q.question_text),
    'choice', coalesce(a.card -> 'options', q.answers) ->> a.selected_index,
    'correct_answer', coalesce(a.card ->> 'answer', q.answers ->> q.correct_index), 'is_correct', a.is_correct,
    'points', a.points_awarded
  ) order by a.position), '[]'::jsonb)
  from mine a join public.trivia_questions q on q.id = a.question_id;
$$;
revoke all on function public.get_round_review(uuid,text) from public,anon,authenticated;
grant execute on function public.get_round_review(uuid,text) to authenticated;
