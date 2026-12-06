-- Discord verifies membership on demand. A client-supplied guild ID alone
-- must never grant access to a server's questions, results or player names.
create table trivia_private.daily_server_members (
  guild_id text not null check (guild_id ~ '^[0-9]{1,20}$'),
  player_id uuid not null references public.discord_links(user_id) on delete cascade,
  expires_at timestamptz not null,
  primary key (guild_id, player_id)
);

create table trivia_private.daily_server_challenges (
  guild_id text not null,
  challenge_day date not null,
  questions jsonb not null check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) = 5),
  primary key (guild_id, challenge_day)
);

create table trivia_private.daily_server_attempts (
  guild_id text not null,
  challenge_day date not null,
  player_id uuid not null references public.profiles(id) on delete cascade,
  choices integer[] not null default '{}',
  score smallint not null default 0,
  finished_at timestamptz,
  primary key (guild_id, challenge_day, player_id),
  foreign key (guild_id, challenge_day) references trivia_private.daily_server_challenges on delete cascade,
  check (cardinality(choices) <= 5 and score between 0 and cardinality(choices)),
  check ((cardinality(choices) = 5) = (finished_at is not null))
);

alter table trivia_private.daily_server_members enable row level security;
alter table trivia_private.daily_server_challenges enable row level security;
alter table trivia_private.daily_server_attempts enable row level security;
revoke all on trivia_private.daily_server_members, trivia_private.daily_server_challenges,
  trivia_private.daily_server_attempts from public, anon, authenticated;

-- Called exclusively by the Edge Function with identities verified separately
-- by Supabase Auth and Discord's guild member endpoint.
create function public.confirm_daily_server_member(p_player_id uuid, p_discord_id text, p_guild_id text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into trivia_private.daily_server_members(guild_id, player_id, expires_at)
  select p_guild_id, l.user_id, statement_timestamp() + interval '1 hour'
  from public.discord_links l where l.user_id = p_player_id and l.discord_user_id = p_discord_id
  on conflict (guild_id, player_id) do update set expires_at = excluded.expires_at;
  if not found then
    raise exception using errcode = 'PT403', message = 'Discord account does not match the signed-in player';
  end if;
end;
$$;
revoke all on function public.confirm_daily_server_member(uuid,text,text) from public, anon, authenticated;
grant execute on function public.confirm_daily_server_member(uuid,text,text) to service_role;

create function trivia_private.daily_question_pack(p_guild_id text, p_day date)
returns jsonb language sql volatile set search_path = '' as $$
  with yesterday as (
    select distinct item->>'prompt' as prompt
    from trivia_private.daily_server_challenges prev
    cross join lateral jsonb_array_elements(prev.questions) as pack(item)
    where prev.guild_id = p_guild_id and prev.challenge_day = p_day - 1
  ), candidates as (
    select q.question_text, q.answers, q.correct_index, c.label, y.prompt is not null as played_yesterday,
      row_number() over (partition by q.category_id order by y.prompt is not null, random()) as category_pick
    from public.trivia_questions q join public.question_categories c on c.id = q.category_id
    left join yesterday y on y.prompt = q.question_text
    where q.is_active and c.is_active
  ), five as (
    select * from candidates order by played_yesterday, category_pick, random() limit 5
  )
  select jsonb_agg(jsonb_build_object(
    'prompt', question_text, 'category', label, 'correct_answer', answers ->> correct_index,
    'options', (select jsonb_agg(option order by random()) from jsonb_array_elements(answers) as opts(option))
  ) order by random()) from five;
$$;

create function trivia_private.daily_server_recap(p_guild_id text, p_day date)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('prompt', q.item->>'prompt', 'answer', q.item->>'correct_answer',
    'finishers', count(*), 'misses', count(*) filter (
      where (q.item->'options'->>a.choices[q.position]) <> (q.item->>'correct_answer')))
  from trivia_private.daily_server_challenges c
  join trivia_private.daily_server_attempts a using (guild_id, challenge_day)
  cross join lateral jsonb_array_elements(c.questions) with ordinality as q(item, position)
  where c.guild_id = p_guild_id and c.challenge_day = p_day and a.finished_at is not null
  group by q.position, q.item
  order by count(*) filter (
    where (q.item->'options'->>a.choices[q.position]) <> (q.item->>'correct_answer')) desc, q.position
  limit 1;
$$;

create function trivia_private.daily_server_state(p_guild_id text, p_day date, p_player uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  attempt trivia_private.daily_server_attempts%rowtype;
  question jsonb;
  board jsonb;
  base jsonb := jsonb_build_object('day', p_day, 'server_now', statement_timestamp(),
    'resets_at', (p_day + 1)::timestamp at time zone 'UTC');
begin
  select * into attempt from trivia_private.daily_server_attempts
  where guild_id = p_guild_id and challenge_day = p_day and player_id = p_player;

  if attempt.player_id is not null and attempt.finished_at is null then
    select questions -> cardinality(attempt.choices) into strict question
    from trivia_private.daily_server_challenges where guild_id = p_guild_id and challenge_day = p_day;
    return base || jsonb_build_object('status', 'playing', 'question',
      jsonb_build_object('position', cardinality(attempt.choices) + 1,
        'prompt', question->'prompt', 'category', question->'category', 'options', question->'options'));
  end if;

  with ranked as (
    select rank() over (order by a.score desc) as place,
      row_number() over (order by a.score desc, p.account_number) as list_position,
      p.display_name, n.discord_identity, a.score, a.player_id = p_player as is_you
    from trivia_private.daily_server_attempts a join public.profiles p on p.id = a.player_id
    left join trivia_private.discord_player_names n on n.user_id = a.player_id
    where a.guild_id = p_guild_id and a.challenge_day = p_day and a.finished_at is not null
  )
  select coalesce(jsonb_agg(to_jsonb(r) - 'list_position' order by r.list_position), '[]'::jsonb) into board
  from ranked r where r.list_position <= 25 or r.is_you;

  return base || jsonb_build_object(
    'status', case when attempt.finished_at is null then 'ready' else 'complete' end,
    'score', attempt.score, 'board', board,
    'recap', case when attempt.finished_at is not null then trivia_private.daily_server_recap(p_guild_id, p_day) end,
    'yesterday', trivia_private.daily_server_recap(p_guild_id, p_day - 1));
end;
$$;

revoke all on function trivia_private.daily_question_pack(text,date),
  trivia_private.daily_server_recap(text,date), trivia_private.daily_server_state(text,date,uuid)
  from public, anon, authenticated;

create function public.daily_server_challenge(p_guild_id text, p_action text default 'view',
  p_day date default null, p_position integer default null, p_choice integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  today date := (statement_timestamp() at time zone 'UTC')::date;
  given_count integer;
  question jsonb;
begin
  if player is null or not exists (
    select 1 from trivia_private.daily_server_members m
    where m.guild_id = p_guild_id and m.player_id = player and m.expires_at > statement_timestamp()
  ) then
    raise exception using errcode = 'PT403', message = 'Verify Discord server membership';
  end if;

  if p_action is null or p_action not in ('view','start','answer') then
    raise exception using errcode = '22023', message = 'Unknown daily challenge action';
  end if;
  if p_action <> 'view' and p_day is null then
    raise exception using errcode = '22023', message = 'Challenge day required';
  end if;
  -- Midnight or a stale tab: show the new day without spending its attempt.
  if p_action = 'view' or p_day <> today then
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;

  if p_action = 'start' then
    if not exists (select 1 from trivia_private.daily_server_challenges
                   where guild_id = p_guild_id and challenge_day = today) then
      insert into trivia_private.daily_server_challenges(guild_id, challenge_day, questions)
      values (p_guild_id, today, trivia_private.daily_question_pack(p_guild_id, today))
      on conflict (guild_id, challenge_day) do nothing;
    end if;
    insert into trivia_private.daily_server_attempts(guild_id, challenge_day, player_id)
    values (p_guild_id, today, player) on conflict do nothing;
  else
    if p_choice is null or p_choice not between 0 and 2 or p_position is null or p_position not between 1 and 5 then
      raise exception using errcode = '22023', message = 'Invalid daily answer';
    end if;
    select cardinality(choices) into given_count from trivia_private.daily_server_attempts
    where guild_id = p_guild_id and challenge_day = today and player_id = player for update;
    if not found or p_position > given_count + 1 then
      raise exception using errcode = 'PT409', message = 'Refresh your daily challenge';
    end if;
    -- The first answer at a position wins, including simultaneous taps from two devices.
    if p_position = given_count + 1 then
      select questions -> (p_position - 1) into strict question from trivia_private.daily_server_challenges
      where guild_id = p_guild_id and challenge_day = today;
      update trivia_private.daily_server_attempts set
        choices = array_append(choices, p_choice),
        score = score + ((question->'options'->>p_choice) = (question->>'correct_answer'))::int,
        finished_at = case when p_position = 5 then statement_timestamp() end
      where guild_id = p_guild_id and challenge_day = today and player_id = player;
    end if;
  end if;
  return trivia_private.daily_server_state(p_guild_id, today, player);
end;
$$;
revoke all on function public.daily_server_challenge(text,text,date,integer,integer) from public, anon, authenticated;
grant execute on function public.daily_server_challenge(text,text,date,integer,integer) to authenticated;
