-- Daily Hub, independent of Discord's legacy guild-specific daily quiz.
-- A finished attempt already contains everything needed for progress and ranks.
create index daily_hub_finished_days on trivia_private.daily_hub_attempts
  (player_id, pack_day desc) where finished_at is not null;
create index daily_hub_finished_scores on trivia_private.daily_hub_attempts
  (pack_day, mode, points desc, player_id) where finished_at is not null;

create function trivia_private.read_daily_hub_standings(
  p_mode text, p_scope text, p_guild_id text
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  now_at timestamptz := statement_timestamp();
  today date := (now_at at time zone 'UTC')::date;
  monday date := today - (extract(isodow from today)::integer - 1);
  verified_until timestamptz;
  run_length integer;
  week_days jsonb;
  leaders jsonb;
begin
  if viewer is null or not exists (
    select 1 from auth.users u join public.profiles p on p.id = u.id
    where u.id = viewer and not u.is_anonymous and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now_at)
  ) then
    raise exception using errcode = 'PT403', message = 'Sign in to view daily standings';
  end if;
  if p_mode is null or p_mode not in ('trivia','estimate')
    or p_scope is null or p_scope not in ('friends','server','global') then
    raise exception using errcode = '22023', message = 'Invalid daily board';
  end if;

  -- Membership can only be issued by the existing Discord verification flow.
  -- No grace window or ability to inspect a guild from its ID alone.
  if p_scope = 'server' then
    select expires_at into verified_until from trivia_private.daily_server_members
    where guild_id = p_guild_id and player_id = viewer and expires_at > now_at;
    if not found then
      raise exception using errcode = 'PT403', message = 'Verify Discord server membership';
    end if;
  end if;

  -- Either mode keeps a streak. Today's unfinished day does not break yesterday's run.
  with days as (
    select distinct pack_day from trivia_private.daily_hub_attempts
    where player_id = viewer and finished_at is not null and pack_day <= today
  ), sequence as (
    select pack_day, max(pack_day) over () as last_day,
      (row_number() over (order by pack_day desc) - 1)::int as offset_days
    from days
  )
  select count(*) filter (where last_day >= today-1 and pack_day = last_day-offset_days),
    coalesce(jsonb_agg(pack_day order by pack_day) filter (where pack_day >= monday), '[]'::jsonb)
  into run_length, week_days from sequence;

  -- Filter before ranking. Only the public in-game name and score summary leave
  -- the database. Ties share rank and have a stable order in the five visible rows.
  with eligible as (
    select a.player_id, a.points, a.correct_count, p.display_name, p.account_number
    from trivia_private.daily_hub_attempts a
    join public.profiles p on p.id = a.player_id
    join auth.users u on u.id = a.player_id
    where a.pack_day = today and a.mode = p_mode and a.finished_at is not null
      and not u.is_anonymous and u.deleted_at is null
      and (u.banned_until is null or u.banned_until <= now_at)
      and not exists (
        select 1 from trivia_private.player_blocks b
        where (b.owner_id = viewer and b.blocked_id = a.player_id)
           or (b.owner_id = a.player_id and b.blocked_id = viewer)
      )
      and (
        a.player_id = viewer or p_scope = 'global'
        or (p_scope = 'friends' and exists (
          select 1 from public.friendships f where f.status = 'accepted'
            and ((f.requester_id = viewer and f.addressee_id = a.player_id)
              or (f.addressee_id = viewer and f.requester_id = a.player_id))
        ))
        or (p_scope = 'server' and exists (
          select 1 from trivia_private.daily_server_members m where m.guild_id = p_guild_id
            and m.player_id = a.player_id and m.expires_at > now_at
        ))
      )
  ), ranked as (
    select *, rank() over (order by points desc) as place,
      row_number() over (order by points desc, account_number) as slot from eligible
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'rank', place, 'name', display_name, 'points', points,
    'correct_count', correct_count, 'is_you', player_id = viewer
  ) order by slot),'[]'::jsonb) into leaders
  from ranked where slot <= 5 or player_id = viewer;

  return jsonb_build_object('day', today, 'server_now', now_at, 'mode', p_mode,
    'scope', p_scope, 'membership_expires_at', verified_until, 'leaders', leaders,
    'streak', run_length, 'week', week_days);
end;
$$;

create function public.daily_hub_standings(
  p_mode text, p_scope text default 'friends', p_guild_id text default null
) returns jsonb language sql stable security invoker set search_path = ''
return trivia_private.read_daily_hub_standings(p_mode, p_scope, p_guild_id);
revoke all on function public.daily_hub_standings(text,text,text),
  trivia_private.read_daily_hub_standings(text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.daily_hub_standings(text,text,text),
  trivia_private.read_daily_hub_standings(text,text,text) to authenticated;
