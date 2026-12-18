-- Phase 5C. Private comparisons and awards use only the caller's saved
-- Party Rush results, including the games that predate server standings.
create function trivia_private.party_collection(guild text, page_no integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  page_size constant int := 6;
  result jsonb;
begin
  if who is null or not exists (
    select 1 from trivia_private.daily_server_members m
    join public.discord_links d on d.user_id=m.player_id
    where m.guild_id=guild and m.player_id=who and m.expires_at>statement_timestamp()
  ) then
    raise exception using errcode='PT403',message='Verify Discord server membership';
  end if;
  if page_no is null or page_no<0 then
    raise exception using errcode='22023',message='Invalid rivalry page';
  end if;

  with mine as (
    select r.game_id,g.finished_at,r.score,r.awards
    from trivia_private.party_results r
    join trivia_private.party_games g on g.id=r.game_id
    where r.player_id=who and g.guild_id=guild and g.mode='rush'
  ), earned as (
    -- Count the saved awards once per race, independently of opponent count.
    select a.key,count(*) as times,
      case when a.key in ('quick','wrong') then min(a.value::int)
           else max(a.value::int) end as best
    from mine cross join lateral jsonb_each_text(mine.awards) a
    where a.key in ('champion','quick','mastermind','streak','slow','wrong','comeback')
      and a.value is not null
    group by a.key
  ), races as (
    -- Each pair has one row per shared finish. Null player IDs are detached.
    select r.player_id,m.score as yours,r.score as theirs,m.finished_at,
      row_number() over(partition by r.player_id order by m.finished_at desc,m.game_id desc) as recency
    from mine m join trivia_private.party_results r on r.game_id=m.game_id
    where r.player_id<>who
  ), matchups as (
    select player_id,count(*) as games,max(finished_at) as latest,
      count(*) filter(where yours>theirs) as wins,
      count(*) filter(where yours=theirs) as draws,
      count(*) filter(where yours<theirs) as losses,
      max(yours) filter(where recency=1) as yours,
      max(theirs) filter(where recency=1) as theirs,
      jsonb_agg(case when yours>theirs then 'W' when yours<theirs then 'L' else 'D' end
        order by recency desc) filter(where recency<=5) as recent
    from races group by player_id
  ), visible as (
    select m.*,p.display_name
    from matchups m join public.profiles p on p.id=m.player_id
    where not trivia_private.blocked(who,m.player_id)
  ), opponents as (
    select * from visible order by games desc,latest desc,player_id
    limit page_size offset page_no::bigint*page_size
  )
  select jsonb_build_object(
    'awards',coalesce((select jsonb_object_agg(key,jsonb_build_object('count',times,'best',best)) from earned),'{}'::jsonb),
    'pages',(select (count(*)+page_size-1)/page_size from visible),
    'rivals',coalesce((select jsonb_agg(jsonb_build_object(
      'name',display_name,'wins',wins,'draws',draws,'losses',losses,
      'yours',yours,'theirs',theirs,'recent',recent
    ) order by games desc,latest desc,player_id) from opponents),'[]'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function trivia_private.party_collection(text,integer) from public,anon,authenticated,service_role;
grant execute on function trivia_private.party_collection(text,integer) to authenticated;

create function public.get_party_collection(p_guild text,p_page integer default 0)
returns jsonb language sql security invoker set search_path = ''
return trivia_private.party_collection(p_guild,p_page);
revoke all on function public.get_party_collection(text,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_party_collection(text,integer) to authenticated;
