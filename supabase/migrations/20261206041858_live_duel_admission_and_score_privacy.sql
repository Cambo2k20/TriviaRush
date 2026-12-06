-- Lock participants before room rows so concurrent create/join calls cannot
-- admit the same player twice. Settle at the original deadline for history/XP.
create function trivia_private.prepare_duel_players(p_players uuid[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  overdue record;
  cutoff timestamptz;
begin
  perform id from public.profiles
  where id = any(p_players) order by id for no key update;

  cutoff := clock_timestamp();
  for overdue in
    select dm.id, dm.ends_at from public.duel_matches dm
    where dm.match_format = 'live' and dm.status in ('countdown', 'active')
      and dm.ends_at <= cutoff
      and (dm.host_id = any(p_players) or dm.guest_id = any(p_players))
    order by dm.id for update
  loop
    perform trivia_private.finalise_duel(overdue.id, overdue.ends_at);
  end loop;

  if exists (
    select 1 from public.duel_matches dm
    where dm.match_format = 'live' and dm.status in ('countdown', 'active')
      and (dm.host_id = any(p_players) or dm.guest_id = any(p_players))
  ) then
    raise exception 'A player already has an active duel';
  end if;
end;
$$;
revoke all on function trivia_private.prepare_duel_players(uuid[]) from public, anon, authenticated;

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

  insert into public.duel_match_questions (match_id, position, question_id)
  select
    v_match_id,
    row_number() over (order by selected.sort_key, selected.id)::integer,
    selected.id
  from (
    select q.id, random() as sort_key
    from public.trivia_questions q
    where q.is_active
      and (v_category = 'mixed' or q.category_id = v_category)
    order by sort_key
    limit v_mode.max_questions
  ) selected;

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

  insert into public.duel_match_questions (match_id, position, question_id)
  select
    v_match_id,
    row_number() over (order by selected.sort_key, selected.id)::integer,
    selected.id
  from (
    select q.id, random() as sort_key
    from public.trivia_questions q
    where q.is_active
      and (v_category = 'mixed' or q.category_id = v_category)
    order by sort_key
    limit v_mode.max_questions
  ) selected;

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

CREATE OR REPLACE FUNCTION public.start_turn_challenge(p_match_id uuid)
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
  v_starts_at timestamptz;
  v_ends_at timestamptz;
begin
  perform trivia_private.prepare_duel_players(array[v_player_id]);
  v_now := clock_timestamp();
  perform trivia_private.advance_due_turn_challenges(v_now);

  select * into v_match
  from public.duel_matches
  where id = p_match_id
    and match_format = 'turn_based'
    and guest_id = v_player_id
  for update;

  if not found then
    raise exception 'Turn-based challenge was not found';
  end if;

  if v_match.status <> 'awaiting_response'
     or v_match.response_expires_at <= v_now then
    raise exception 'This challenge is no longer ready to play';
  end if;

  if exists (
    select 1
    from public.duel_players dp
    join public.duel_matches dm on dm.id = dp.match_id
    where dp.player_id = v_player_id
      and dp.round_status in ('countdown', 'active')
      and dm.match_format = 'turn_based'
  ) then
    raise exception 'You already have an active timed match';
  end if;

  select duration_seconds into v_duration
  from public.game_modes
  where mode = v_match.game_mode and mode_family = 'duel' and is_active;

  if v_duration is null then
    raise exception 'Challenge mode is unavailable';
  end if;

  v_starts_at := v_now + interval '5 seconds';
  v_ends_at := v_starts_at + make_interval(secs => v_duration);

  update public.duel_players
  set
    round_status = 'countdown',
    round_starts_at = v_starts_at,
    round_ends_at = v_ends_at,
    current_question_started_at = v_starts_at,
    last_seen_at = v_now,
    updated_at = v_now
  where match_id = v_match.id and player_id = v_player_id;

  update public.duel_matches
  set status = 'guest_turn', updated_at = v_now
  where id = v_match.id;

  update public.notifications
  set read_at = coalesce(read_at, v_now)
  where recipient_id = v_player_id
    and duel_match_id = v_match.id
    and notification_type in (
      'turn_challenge_ready',
      'turn_challenge_reminder'
    );

  return jsonb_build_object(
    'match_id', v_match.id,
    'match_format', 'turn_based',
    'status', 'guest_turn',
    'starts_at', v_starts_at,
    'ends_at', v_ends_at,
    'server_now', v_now
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_duel_state(p_match_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_player_id uuid := trivia_private.require_permanent_player();
  v_match public.duel_matches%rowtype;
  v_self public.duel_players%rowtype;
  v_opponent public.duel_players%rowtype;
  v_now timestamptz := clock_timestamp();
  v_question jsonb;
  v_result jsonb;
begin
  select * into v_match
  from public.duel_matches
  where id = p_match_id
    and match_format = 'live'
    and v_player_id in (host_id, guest_id, invited_player_id)
  for update;

  if not found then
    raise exception 'Duel does not exist or is not available to this player';
  end if;

  if v_match.status = 'waiting' and v_match.waiting_expires_at <= v_now then
    update public.duel_matches
    set status = 'cancelled', updated_at = v_now
    where id = v_match.id
    returning * into v_match;
  elsif v_match.status = 'countdown' and v_now >= v_match.starts_at then
    update public.duel_matches
    set status = 'active', updated_at = v_now
    where id = v_match.id
    returning * into v_match;
  end if;

  if v_match.status in ('countdown', 'active') and v_now >= v_match.ends_at then
    v_result := trivia_private.finalise_duel(v_match.id, v_now);
    select * into v_match from public.duel_matches where id = v_match.id;
  end if;

  select * into v_self
  from public.duel_players
  where match_id = v_match.id and player_id = v_player_id;

  if v_self.player_id is not null and v_match.status in ('countdown', 'active') then
    update public.duel_players
    set last_seen_at = v_now, updated_at = v_now
    where match_id = v_match.id and player_id = v_player_id
    returning * into v_self;
  end if;

  select * into v_opponent
  from public.duel_players
  where match_id = v_match.id and player_id <> v_player_id
  limit 1;

  if v_match.status = 'active'
     and v_self.player_id is not null
     and (v_self.next_question_at is null or v_now >= v_self.next_question_at) then
    if v_self.current_question_started_at is null then
      update public.duel_players
      set
        current_question_started_at = v_now,
        next_question_at = null,
        updated_at = v_now
      where match_id = v_match.id and player_id = v_player_id
      returning * into v_self;
    end if;

    v_question := trivia_private.duel_question_payload(
      v_match.id,
      v_self.current_position
    );
  end if;

  return jsonb_build_object(
    'match_id', v_match.id,
    'room_code', v_match.room_code,
    'status', v_match.status,
    'game_mode', v_match.game_mode,
    'category_id', v_match.category_id,
    'server_now', v_now,
    'starts_at', v_match.starts_at,
    'ends_at', v_match.ends_at,
    'waiting_expires_at', v_match.waiting_expires_at,
    'winner_id', v_match.winner_id,
    'result_reason', v_match.result_reason,
    'is_host', v_match.host_id = v_player_id,
    'can_accept', v_match.status = 'waiting'
      and v_match.invited_player_id = v_player_id,
    'self', case when v_self.player_id is null then null else jsonb_build_object(
      'player_id', v_self.player_id,
      'score', v_self.score,
      'streak', v_self.streak,
      'best_streak', v_self.best_streak,
      'questions_answered', v_self.questions_answered,
      'correct_answers', v_self.correct_answers,
      'outcome', v_self.outcome
    ) end,
    'opponent', case when v_opponent.player_id is null then null else (
      select jsonb_build_object(
        'player_id', v_opponent.player_id,
        'display_name', p.display_name,
        'account_number', p.account_number,
        'score', v_opponent.score,
        'questions_answered', v_opponent.questions_answered,
        'outcome', v_opponent.outcome
      ) from public.profiles p where p.id = v_opponent.player_id
    ) end,
    'question', v_question,
    'next_question_at', v_self.next_question_at
  );
end;
$function$;
