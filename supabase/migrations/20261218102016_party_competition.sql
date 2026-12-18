-- Phase 5B. Preserve private-only games even after restores and room reuse.
-- The existing completion trigger omits this column, so only future inserts
-- enter the server competition. Never change the history or XP write paths.
alter table trivia_private.party_games add column counts_for_server boolean not null default false;
alter table trivia_private.party_games alter column counts_for_server set default true;
create index party_competition_finishes on trivia_private.party_games
  (guild_id,mode,finished_at desc,id desc) where counts_for_server;

-- Resolve current game aliases at read time. Never return handles, IDs or a
-- team roster to the server. A block applies in either direction.
create function trivia_private.party_alias(viewer uuid, player uuid)
returns text language sql stable set search_path='' as $$
  select case when player is null then 'Former player'
    when trivia_private.blocked(viewer,player) then 'Hidden player'
    else coalesce((select display_name from public.profiles where id=player),'Former player') end;
$$;
revoke all on function trivia_private.party_alias(uuid,uuid) from public,anon,authenticated,service_role;

create function trivia_private.party_competition(guild text, lobby_only boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  who uuid := auth.uid();
  week_start timestamptz := date_trunc('week', statement_timestamp() at time zone 'UTC') at time zone 'UTC';
  week_end timestamptz := week_start + interval '168 hours';
  last_win jsonb;
  summary jsonb;
begin
  if who is null or not exists (
    select 1 from trivia_private.daily_server_members m
      join public.discord_links d on d.user_id=m.player_id
    where m.guild_id=guild and m.player_id=who and m.expires_at>statement_timestamp()
  ) then
    raise exception using errcode='PT403',message='Verify Discord server membership';
  end if;

  -- A scoreless draw leaves the last winning result in place.
  select jsonb_build_object(
    'names',jsonb_agg(trivia_private.party_alias(who,r.player_id) order by r.position),
    'score',max(r.score)
  ) into last_win
  from trivia_private.party_results r
  where r.place=1 and r.game_id=(
    select g.id from trivia_private.party_games g
    where g.guild_id=guild and g.counts_for_server and g.mode='rush'
      and exists (select 1 from trivia_private.party_results p
        where p.game_id=g.id and p.place=1 and p.score>0)
    order by g.finished_at desc,g.id desc limit 1
  ) having count(*)>0;
  if lobby_only then return jsonb_build_object('last_win',last_win); end if;

  with rush as (
    select r.player_id,r.score,r.best_streak,(r.awards->>'quick')::int as quick,
      r.place=1 and r.score>0 as won,
      g.finished_at>=week_start and g.finished_at<week_end as this_week
    from trivia_private.party_games g join trivia_private.party_results r on r.game_id=g.id
    where g.guild_id=guild and g.mode='rush' and g.counts_for_server and r.player_id is not null
  ), totals as (
    select player_id,count(*) filter(where this_week) as games,
      count(*) filter(where this_week and won) as wins,
      max(score) filter(where this_week) as weekly_best,
      max(score) as high_score,max(best_streak) as streak,min(quick) as fastest
    from rush group by player_id
  ), ranked as (
    select *,rank() over(order by wins desc,weekly_best desc) as place,
      row_number() over(order by wins desc,weekly_best desc,player_id) as row_num
    from totals where games>0
  ), marks as (
    select player_id,k.kind,k.value,
      rank() over(partition by k.kind order by k.sort_value) as pos
    from totals cross join lateral (values
      ('score',high_score,-high_score), ('streak',streak,-streak), ('fastest',fastest,fastest)
    ) k(kind,value,sort_value)
    where k.value>0 or (k.kind='fastest' and k.value=0)
  ), holders as (
    select *,row_number() over(partition by kind order by player_id) as n from marks where pos=1
  ), records as (
    select kind,jsonb_build_object('value',max(value),'count',count(*),
      'names',jsonb_agg(trivia_private.party_alias(who,player_id) order by n) filter(where n<=3)) as detail
    from holders group by kind
  ), mine as (
    -- Private personal totals also include the player's own pre-competition
    -- history, independently of the server competition and history paging.
    select g.mode,g.outcome,g.cleared,g.points,g.finished_at,g.id,r.place,r.score,r.hits,r.best_streak
    from trivia_private.party_results r join trivia_private.party_games g on g.id=r.game_id
    where r.player_id=who and g.guild_id=guild
  )
  select jsonb_build_object(
    'week_start',week_start,'week_end',week_end,'last_win',last_win,
    'weekly',coalesce((select jsonb_agg(jsonb_build_object(
      'name',trivia_private.party_alias(who,player_id),'you',player_id=who,
      'rank',place,'games',games,'wins',wins,'best',weekly_best
    ) order by row_num) from ranked where row_num<=25 or player_id=who),'[]'::jsonb),
    'records',coalesce((select jsonb_object_agg(kind,detail) from records),'{}'::jsonb),
    'climb',(select jsonb_build_object('points',g.points,'cleared',g.cleared,'outcome',g.outcome)
      from trivia_private.party_games g where g.guild_id=guild and g.mode='climb' and g.counts_for_server
      order by g.points desc,g.cleared desc,g.finished_at desc,g.id desc limit 1),
    'me',(select jsonb_build_object(
      'weekly_wins',coalesce((select wins from ranked where player_id=who),0),
      'weekly_rank',(select place from ranked where player_id=who),
      'games',count(*) filter(where mode='rush'),
      'wins',count(*) filter(where mode='rush' and place=1 and score>0),
      'hits',coalesce(sum(hits),0),'best',max(score),'streak',max(best_streak),
      'climbs',count(*) filter(where mode='climb'),
      'summits',count(*) filter(where outcome='summit'),
      'banked',count(*) filter(where outcome='bank'),
      'climb',(select jsonb_build_object('points',points,'cleared',cleared,'outcome',outcome)
        from mine where mode='climb' order by points desc,cleared desc,finished_at desc,id desc limit 1)
    ) from mine)
  ) into summary;
  return summary;
end;
$$;
revoke all on function trivia_private.party_competition(text,boolean) from public,anon,authenticated,service_role;
grant execute on function trivia_private.party_competition(text,boolean) to authenticated;
create function public.get_party_competition(p_guild text,p_lobby_only boolean default false)
returns jsonb language sql security invoker set search_path=''
return trivia_private.party_competition(p_guild,p_lobby_only);
revoke all on function public.get_party_competition(text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.get_party_competition(text,boolean) to authenticated;
