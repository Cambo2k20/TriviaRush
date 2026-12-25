-- Resolve the optional display name by player ID while still inside a
-- verified projection. Never match by nickname or include collection data.
-- equipped_title also checks both block directions and account status.
create or replace function trivia_private.party_title(player uuid)
returns jsonb language sql stable set search_path = '' as $$
  select case when exists (
      select 1 from public.discord_links l join public.profiles p
        on p.id = l.user_id where p.id = player and p.display_name is not null)
    then jsonb_strip_nulls(jsonb_build_object('title',trivia_private.equipped_title(player)))
    else '{}'::jsonb end;
$$;
revoke all on function trivia_private.party_title(uuid) from public, anon, authenticated, service_role;

-- R2 still validates membership, locks the room and advances the game.
-- Keep the private XP receipt outside every shared row. An expired member
-- can finish a game during grace without receiving new social information.
create or replace function trivia_private.party_with_mastery(
  guild text, instance text, client uuid, action text, expected uuid, pick integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb := trivia_private.party_with_rewards(guild,instance,client,action,expected,pick);
  roster jsonb;
begin
  if result->>'phase' = 'final' then
    result := result || trivia_private.party_category_fields(guild,instance,result);
  end if;
  if result->>'phase' in ('lobby','standings','final')
      and (result->>'membership_expires_at')::timestamptz > clock_timestamp() then
    -- Join only seats already present in this view, in the original order.
    -- Session standings use those same seats and need no further identifiers.
    select jsonb_agg(item || trivia_private.party_title(s.player_id) order by ord)
      into roster
      from jsonb_array_elements(result->'players') with ordinality members(item,ord)
      join trivia_private.party_rooms r on r.guild_id=guild and r.instance_id=instance
        and r.step=(result->>'step')::uuid
      left join trivia_private.party_seats s on s.room_id=r.id and s.seat=(item->>'seat')::bigint;
    if roster is not null then
      result := jsonb_set(result,'{players}',roster);
    end if;
  end if;
  return result;
end;
$$;
revoke all on function trivia_private.party_with_mastery(text,text,uuid,text,uuid,integer)
  from public, anon, authenticated, service_role;
grant execute on function trivia_private.party_with_mastery(text,text,uuid,text,uuid,integer) to authenticated;
create or replace function public.party_rush(p_guild text,p_instance text,p_client uuid,
  p_action text default 'view',p_step uuid default null,p_pick int default null)
returns jsonb language sql security invoker set search_path = ''
return trivia_private.party_with_mastery(p_guild,p_instance,p_client,p_action,p_step,p_pick);
revoke execute on function trivia_private.party_with_rewards(text,text,uuid,text,uuid,integer) from authenticated;

-- Add the equipped title alongside the existing weekly alias while its
-- owner is still known. Keep the Phase 6 ranking and totals unchanged.
create or replace function trivia_private.party_competition(guild text, lobby_only boolean)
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

  with finishes as (
    select r.player_id,r.score,r.best_streak,r.best_round,(r.awards->>'quick')::int as quick,
      coalesce(g.questions,15) as questions,
      2*coalesce(r.rounds_won,0) - sum(coalesce(r.rounds_won,0)) over(partition by g.id) as round_diff,
      r.place=1 and r.score>0 as won,
      g.finished_at>=week_start and g.finished_at<week_end as this_week
    from trivia_private.party_games g join trivia_private.party_results r on r.game_id=g.id
    where g.guild_id=guild and g.mode='rush' and g.counts_for_server
  ), totals as (
    select player_id,count(*) filter(where this_week) as games,
      count(*) filter(where this_week and won) as wins,
      max(score) filter(where this_week) as weekly_best,
      sum(round_diff) filter(where this_week) as diff,
      round((sum(score) filter(where this_week))::numeric /
        nullif(sum(questions) filter(where this_week),0),2) as average,
      max(best_round) as round_record,
      max(score) as high_score,max(best_streak) as streak,min(quick) as fastest
    from finishes where player_id is not null group by player_id
  ), ranked as (
    select *,rank() over(order by wins desc,diff desc,average desc) as place,
      row_number() over(order by wins desc,diff desc,average desc,player_id) as row_num
    from totals where games>0
  ), marks as (
    select player_id,k.kind,k.value,
      rank() over(partition by k.kind order by k.sort_value) as pos
    from totals cross join lateral (values
      ('round',round_record,-round_record), ('score',high_score,-high_score), ('streak',streak,-streak), ('fastest',fastest,fastest)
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
    select g.mode,g.outcome,g.cleared,g.points,g.finished_at,g.id,g.questions,r.place,r.score,r.hits,r.best_streak
    from trivia_private.party_results r join trivia_private.party_games g on g.id=r.game_id
    where r.player_id=who and g.guild_id=guild
  )
  select jsonb_build_object(
    'week_start',week_start,'week_end',week_end,'last_win',last_win,
    'weekly',coalesce((select jsonb_agg(jsonb_build_object(
      'name',trivia_private.party_alias(who,player_id),'you',player_id=who,
      'rank',place,'games',games,'wins',wins,'diff',diff,'average',average,'best',weekly_best
    ) || trivia_private.party_title(player_id) order by row_num) from ranked where row_num<=25 or player_id=who),'[]'::jsonb),
    'records',coalesce((select jsonb_object_agg(kind,detail) from records),'{}'::jsonb),
    'climb',(select jsonb_build_object('points',g.points,'cleared',g.cleared,'outcome',g.outcome)
      from trivia_private.party_games g where g.guild_id=guild and g.mode='climb' and g.counts_for_server
      order by g.points desc,g.cleared desc,g.finished_at desc,g.id desc limit 1),
    'me',(select jsonb_build_object(
      'weekly_wins',coalesce((select wins from ranked where player_id=who),0),
      'weekly_rank',(select place from ranked where player_id=who),
      'games',count(*) filter(where mode='rush'),
      'wins',count(*) filter(where mode='rush' and place=1 and score>0),
      'questions',coalesce(sum(coalesce(questions,15)) filter(where mode='rush'),0),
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
