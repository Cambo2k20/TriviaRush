-- Phase 5A. A room can host many games and is eventually deleted. Its internal
-- UUID and server start time identify one deal, independent of polls and retries.
create table trivia_private.party_games (
  id bigint generated always as identity primary key,
  guild_id text not null,
  room_id uuid not null,
  started_at timestamptz not null,
  finished_at timestamptz not null default clock_timestamp(),
  unique (room_id, started_at),
  mode text not null check (mode in ('rush','climb')),
  outcome text not null check (outcome in ('complete','summit','bank','miss','timeout')),
  cleared smallint check (cleared between 0 and 12),
  points int check (points >= 0),
  lifelines text[],
  check ((mode='rush' and outcome='complete' and cleared is null and points is null and lifelines is null)
      or (mode='climb' and outcome<>'complete' and cleared is not null and points is not null and lifelines is not null))
);
create index party_games_server on trivia_private.party_games (guild_id,id desc);

-- Keep a result after unlink/deletion, but permanently detach that player's
-- identity. Never snapshot Discord identities, aliases, cards or answers.
create table trivia_private.party_results (
  game_id bigint not null references trivia_private.party_games on delete cascade,
  position smallint not null,
  player_id uuid references public.discord_links(user_id) on delete set null,
  place smallint,
  score int,
  hits smallint,
  best_streak smallint,
  awards jsonb not null default '{}',
  primary key (game_id, position)
);
create unique index party_results_player on trivia_private.party_results (player_id,game_id desc);
alter table trivia_private.party_games enable row level security;
alter table trivia_private.party_results enable row level security;
revoke all on trivia_private.party_games, trivia_private.party_results from public,anon,authenticated,service_role;
revoke all on sequence trivia_private.party_games_id_seq from public,anon,authenticated,service_role;

create function trivia_private.finish_party_game() returns trigger
language plpgsql set search_path='' as $$
declare
  game bigint;
  coop boolean := new.phase in ('climb_reveal','climb_final');
  prizes int[] := array[10,20,50,100,250,500,1000,2000,5000,10000,50000,100000];
begin
  insert into trivia_private.party_games
    (guild_id, room_id, started_at, mode, outcome, cleared, points, lifelines)
  values (
    new.guild_id, new.id, new.game_started_at,
    case when coop then 'climb' else 'rush' end,
    case when coop then new.climb->>'result' else 'complete' end,
    case when coop then case when new.climb->>'result'='summit' then 12 else new.qno-1 end end,
    case when coop then coalesce(prizes[(new.climb->>'won')::int],0) end,
    case when coop then array(select jsonb_array_elements_text(new.climb->'used')) end
  ) on conflict (room_id,started_at) do nothing returning id into game;
  if game is null then return null; end if;

  -- Mirror the final standings, including disconnected competitors and ties.
  -- Each award carries the winning metric in its original units (time in ms).
  with ranked as (
    select s.*,row_number() over(order by s.seat) as ordinal,
      rank() over(order by s.score desc) as pos
    from trivia_private.party_seats s where s.room_id=new.id and s.playing
  ), results as (
    select *,worst_rank-pos as gained from ranked
  )
  insert into trivia_private.party_results
    (game_id,position,player_id,place,score,hits,best_streak,awards)
  select game,ordinal,player_id,
    case when not coop then pos end,
    case when not coop then score end,
    case when not coop then hits end,
    case when not coop then best end,
    case when coop then '{}'::jsonb else jsonb_strip_nulls(jsonb_build_object(
      'champion',case when pos=1 and score>0 then score end,
      'quick',case when quickest=min(quickest) over() then quickest end,
      'mastermind',case when hits>0 and hits=max(hits) over() then hits end,
      'streak',case when best>0 and best=max(best) over() then best end,
      'slow',case when slowest=max(slowest) over() then slowest end,
      'wrong',case when wrong_ms=min(wrong_ms) over() then wrong_ms end,
      'comeback',case when gained>0 and gained=max(gained) over() then gained end
    )) end
  from results;
  return null;
end;
$$;
revoke all on function trivia_private.finish_party_game() from public,anon,authenticated,service_role;

-- Commit alongside the terminal answer, even if nobody polls again. The final
-- transition also covers banking and rooms already revealing during deployment.
create trigger party_finished after update of phase on trivia_private.party_rooms
  for each row when (new.game_started_at is not null and old.phase<>new.phase and (
    (new.phase in ('reveal','final') and new.qno=15)
    or (new.phase in ('climb_reveal','climb_final') and new.climb->>'result' in ('bank','summit','miss','timeout'))
  )) execute function trivia_private.finish_party_game();

-- The caller can read only games they played in this verified server.
-- Five at a time, with a keyset cursor so new finishes cannot shift older pages.
create function trivia_private.read_party_history(guild text, before_game bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  history jsonb;
begin
  if who is null or not exists (
    select 1 from trivia_private.daily_server_members m
    join public.discord_links d on d.user_id=m.player_id
    where m.guild_id=guild and m.player_id=who and m.expires_at>statement_timestamp()
  ) then
    raise exception using errcode='PT403',message='Verify Discord server membership';
  end if;
  with recent as (
    select g.* from trivia_private.party_results own
    join trivia_private.party_games g on g.id=own.game_id
    where own.player_id=who and g.guild_id=guild and (before_game is null or g.id<before_game)
    order by g.id desc limit 6
  ), page as (
    select * from recent order by id desc limit 5
  )
  select jsonb_build_object(
    'next_before', case when (select count(*) from recent)>5 then min(g.id)::text end,
    'games',coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'mode',g.mode,'finished_at',g.finished_at,'outcome',g.outcome,
      'cleared',g.cleared,'points',g.points,'lifelines',g.lifelines,
      'players',(
        select jsonb_agg(jsonb_build_object(
          'name',case when p.id is null then 'Former player'
            when trivia_private.blocked(who,p.id) then 'Hidden player' else p.display_name end,
          'you',coalesce(r.player_id=who,false),'rank',r.place,'score',r.score,
          'hits',r.hits,'best',r.best_streak,'awards',r.awards
        ) order by r.place,r.position)
        from trivia_private.party_results r left join public.profiles p on p.id=r.player_id
        where r.game_id=g.id
      )
    )) order by g.id desc),'[]'::jsonb)
  ) into history from page g;
  return history;
end;
$$;
revoke all on function trivia_private.read_party_history(text,bigint) from public,anon,authenticated,service_role;
grant execute on function trivia_private.read_party_history(text,bigint) to authenticated;

create function public.get_party_history(p_guild text,p_before bigint default null)
returns jsonb language sql security invoker set search_path=''
return trivia_private.read_party_history(p_guild,p_before);
revoke all on function public.get_party_history(text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.get_party_history(text,bigint) to authenticated;
