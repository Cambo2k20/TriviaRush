-- Pack-level rules keep a previously started server day untimed for everyone.
alter table trivia_private.daily_server_challenges add column timed boolean not null default false;
alter table trivia_private.daily_server_challenges alter column timed set default true;
alter table trivia_private.daily_server_attempts
  add column opened_at timestamptz,
  add column bonuses integer[] not null default '{}',
  add column elapsed_ms integer not null default 0 check (elapsed_ms between 0 and 75000),
  add column points integer not null default 0 check (points between 0 and 600);

-- Prefer five distinct categories. Avoid recycling prompts from the past month.
create or replace function trivia_private.daily_question_pack(p_guild_id text, p_day date)
returns jsonb language sql volatile set search_path = '' as $$
  with recent as (
    select item->>'prompt' as prompt, max(challenge_day) as seen
    from trivia_private.daily_server_challenges prev
    cross join lateral jsonb_array_elements(prev.questions) pack(item)
    where prev.guild_id = p_guild_id and prev.challenge_day >= p_day - 30 and prev.challenge_day < p_day
    group by item->>'prompt'
  ), candidates as (
    select q.question_text, q.answers, q.correct_index, c.label, r.seen,
      row_number() over (partition by q.category_id order by r.seen nulls first, random()) as category_pick
    from public.trivia_questions q join public.question_categories c on c.id = q.category_id
    left join recent r on r.prompt = q.question_text
    where q.is_active and c.is_active
  ), five as (
    select * from candidates order by category_pick, seen nulls first, random() limit 5
  )
  select jsonb_agg(jsonb_build_object(
    'prompt', question_text, 'category', label, 'correct_answer', answers ->> correct_index,
    'options', (select jsonb_agg(item order by random()) from jsonb_array_elements(answers) opts(item))
  ) order by random()) from five;
$$;

-- An unanswered deadline records choice 3, outside the three zero-based choices.
-- Missing values must count as misses, including in yesterday's recap.
create or replace function trivia_private.daily_server_recap(p_guild_id text, p_day date)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('prompt', q.item->>'prompt', 'answer', q.item->>'correct_answer',
    'finishers', count(*), 'misses', count(*) filter (
      where (q.item->'options'->>a.choices[q.position]) is distinct from (q.item->>'correct_answer')))
  from trivia_private.daily_server_challenges c
  join trivia_private.daily_server_attempts a using (guild_id, challenge_day)
  cross join lateral jsonb_array_elements(c.questions) with ordinality as q(item, position)
  where c.guild_id = p_guild_id and c.challenge_day = p_day and a.finished_at is not null
  group by q.position, q.item
  order by count(*) filter (
    where (q.item->'options'->>a.choices[q.position]) is distinct from (q.item->>'correct_answer')) desc, q.position
  limit 1;
$$;

create or replace function trivia_private.daily_server_state(p_guild_id text, p_day date, p_player uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  attempt trivia_private.daily_server_attempts%rowtype;
  pack trivia_private.daily_server_challenges%rowtype;
  question jsonb;
  board jsonb;
  completed_count integer;
  base jsonb := jsonb_build_object('day', p_day, 'server_now', statement_timestamp(),
    'resets_at', (p_day + 1)::timestamp at time zone 'UTC');
begin
  select * into pack from trivia_private.daily_server_challenges
    where guild_id = p_guild_id and challenge_day = p_day;
  base := base || jsonb_build_object('timed', coalesce(pack.timed, true));
  select * into attempt from trivia_private.daily_server_attempts
    where guild_id = p_guild_id and challenge_day = p_day and player_id = p_player;
  completed_count := coalesce(cardinality(attempt.choices), 0);

  -- Only return the caller's locked choices, never a future answer.
  if completed_count > 0 then
    base := base || jsonb_build_object('review', (
      select jsonb_agg(jsonb_build_object(
        'position', n, 'prompt', item->>'prompt', 'choice', item->'options'->>attempt.choices[n],
        'correct_answer', item->>'correct_answer', 'bonus', coalesce(attempt.bonuses[n], 0),
        'is_correct', coalesce(item->'options'->>attempt.choices[n] = item->>'correct_answer',false)
      ) order by n) from jsonb_array_elements(pack.questions) with ordinality as q(item,n)
      where n <= completed_count));
  end if;

  if attempt.player_id is not null and attempt.finished_at is null then
    if pack.timed and attempt.opened_at is null then
      return base || jsonb_build_object('status', 'reveal', 'position', completed_count);
    end if;
    question := pack.questions -> completed_count;
    return base || jsonb_build_object('status', 'playing',
      'deadline', attempt.opened_at + interval '15 seconds',
      'question', jsonb_build_object('position', completed_count + 1,
        'prompt', question->'prompt', 'category', question->'category', 'options', question->'options'));
  end if;

  with ranked as (
    select rank() over (order by a.score desc, a.points desc, a.elapsed_ms) as place,
      row_number() over (order by a.score desc, a.points desc, a.elapsed_ms, p.account_number) as list_position,
      p.display_name, n.discord_identity, a.score, a.points, a.elapsed_ms, a.player_id = p_player as is_you
    from trivia_private.daily_server_attempts a join public.profiles p on p.id = a.player_id
    left join trivia_private.discord_player_names n on n.user_id = a.player_id
    where a.guild_id = p_guild_id and a.challenge_day = p_day and a.finished_at is not null
  )
  select coalesce(jsonb_agg(to_jsonb(r) - 'list_position' order by r.list_position), '[]'::jsonb) into board
  from ranked r where r.list_position <= 25 or r.is_you;

  return base || jsonb_build_object(
    'status', case when attempt.finished_at is null then 'ready' else 'complete' end,
    'score', attempt.score, 'points', attempt.points, 'elapsed_ms', attempt.elapsed_ms, 'board', board,
    'recap', case when attempt.finished_at is not null then trivia_private.daily_server_recap(p_guild_id, p_day) end,
    'yesterday', trivia_private.daily_server_recap(p_guild_id, p_day - 1));
end;
$$;

create or replace function public.daily_server_challenge(p_guild_id text, p_action text default 'view',
  p_day date default null, p_position integer default null, p_choice integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  now_at timestamptz := statement_timestamp();
  today date := (now_at at time zone 'UTC')::date;
  attempt trivia_private.daily_server_attempts%rowtype;
  pack trivia_private.daily_server_challenges%rowtype;
  n integer;
  item jsonb;
  pick integer;
  hit boolean;
  duration_ms integer := 0;
  bonus integer := 0;
begin
  if player is null or not exists (
    select 1 from trivia_private.daily_server_members m
    where m.guild_id = p_guild_id and m.player_id = player and m.expires_at > now_at
  ) then
    raise exception using errcode = 'PT403', message = 'Verify Discord server membership';
  end if;
  if p_action is null or p_action not in ('view','start','answer','next') then
    raise exception using errcode = '22023', message = 'Unknown daily challenge action';
  end if;
  if p_action <> 'view' and p_day is null then
    raise exception using errcode = '22023', message = 'Challenge day required';
  end if;
  if p_action <> 'view' and p_day <> today then
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;
  if p_action in ('answer','next') and (p_position is null or p_position not between 1 and 5) then
    raise exception using errcode = '22023', message = 'Invalid daily position';
  end if;
  if p_action = 'answer' and (p_choice is null or p_choice not between 0 and 2) then
    raise exception using errcode = '22023', message = 'Invalid daily answer';
  end if;
  if p_action = 'start' and not exists (
    select 1 from trivia_private.daily_server_challenges where guild_id = p_guild_id and challenge_day = today
  ) then
    insert into trivia_private.daily_server_challenges(guild_id, challenge_day, questions)
    values (p_guild_id, today, trivia_private.daily_question_pack(p_guild_id, today))
    on conflict do nothing;
  end if;
  select * into pack from trivia_private.daily_server_challenges
    where guild_id = p_guild_id and challenge_day = today;
  if p_action = 'start' then
    insert into trivia_private.daily_server_attempts(guild_id, challenge_day, player_id, opened_at)
    values (p_guild_id, today, player, case when pack.timed then now_at end)
    on conflict do nothing;
  end if;
  -- A second device, a retry and the expiry handler all lock the same attempt.
  select * into attempt from trivia_private.daily_server_attempts
    where guild_id = p_guild_id and challenge_day = today and player_id = player for update;
  if not found then
    if p_action <> 'view' then
      raise exception using errcode = 'PT409', message = 'Refresh your daily challenge';
    end if;
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;
  n := cardinality(attempt.choices);
  if n = 5 then
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;

  -- No next prompt is sent until the reveal is dismissed. A stale Next cannot
  -- restart the current clock or skip a question on another device.
  if pack.timed and attempt.opened_at is null then
    if p_action = 'next' and p_position = n then
      update trivia_private.daily_server_attempts set opened_at = now_at
      where guild_id = p_guild_id and challenge_day = today and player_id = player;
    elsif p_action = 'answer' and p_position > n then
      raise exception using errcode = 'PT409', message = 'Open the next question first';
    end if;
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;
  if pack.timed and now_at >= attempt.opened_at + interval '15 seconds' then
    pick := 3;
  elsif p_action = 'answer' and p_position = n + 1 then
    pick := p_choice;
  elsif p_action = 'answer' and p_position > n + 1 then
    raise exception using errcode = 'PT409', message = 'Refresh your daily challenge';
  else
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;
  item := pack.questions -> n;
  hit := pick < 3 and item->'options'->>pick = item->>'correct_answer';
  if pack.timed then
    duration_ms := least(15000, greatest(0, floor(extract(epoch from (now_at - attempt.opened_at)) * 1000)))::int;
    -- Accuracy always wins. Give the first half-second full credit.
    if hit then bonus := greatest(0, 20 - ceil(greatest(0, duration_ms - 500) / 725.0)::int); end if;
  end if;
  update trivia_private.daily_server_attempts set
    choices = array_append(choices, pick),
    score = score + hit::int,
    bonuses = array_append(bonuses, bonus),
    elapsed_ms = elapsed_ms + duration_ms,
    points = points + case when pack.timed and hit then 100 + bonus else 0 end,
    opened_at = null,
    finished_at = case when n = 4 then now_at end
  where guild_id = p_guild_id and challenge_day = today and player_id = player;
  return trivia_private.daily_server_state(p_guild_id, today, player);
end;
$$;
revoke all on function public.daily_server_challenge(text,text,date,integer,integer) from public, anon;
grant execute on function public.daily_server_challenge(text,text,date,integer,integer) to authenticated;
