revoke insert, update on table public.profiles from authenticated;
grant insert (id, display_name), update (display_name)
  on table public.profiles to authenticated;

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

  with answer_history as (
    select a.question_id, a.answered_at
    from public.game_runs r
    join public.game_run_answers a on a.run_id = r.id
    where r.player_id = v_player_id and a.selected_index is not null
    union all
    select d.question_id, d.answered_at
    from public.duel_answers d
    where d.player_id = v_player_id and d.selected_index is not null
  ),
  last_answer as (
    select question_id, max(answered_at) as last_answered_at
    from answer_history
    group by question_id
  )
  insert into public.game_run_questions (run_id, position, question_id)
  select v_run_id,
    row_number() over (order by h.last_answered_at asc nulls first, random(), q.id)::integer as position,
    q.id
  from public.trivia_questions q
  left join last_answer h on h.question_id = q.id
  where q.is_active and (v_category = 'mixed' or q.category_id = v_category)
  order by position
  limit v_mode.max_questions;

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
