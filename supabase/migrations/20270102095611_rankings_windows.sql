-- A single snapshot for the podium, the requested five players and the viewer.
-- Never accept an account or a viewer from the caller. Retain the existing order
-- (including provisional Duels) and dense ranks when narrowing to friends.
create function trivia_private.rankings_page(
  p_mode text, p_scope text, p_period text, p_category text, p_format text, p_start integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  answer jsonb;
begin
  if not exists (select 1 from auth.users u where u.id=viewer
    and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
    then raise insufficient_privilege; end if;
  if p_mode is null or p_mode not in ('solo','duels') or p_scope is null or p_scope not in ('global','friends')
    or p_period is null or p_period not in ('all','week','today')
    or p_format is null or p_format not in ('all','live','turn_based')
    or p_category is null or length(p_category) > 128 then
    raise exception using errcode='22023', message='Invalid rankings filters';
  end if;

  with source as (
    select r.player_id, r.leaderboard_rank, r.account_number, to_jsonb(r) - 'player_id' as item
    from trivia_private.leaderboard_rankings_v2(p_period,p_category) r where p_mode='solo'
    union all
    select d.player_id, d.leaderboard_rank, d.account_number, to_jsonb(d) - 'player_id'
    from trivia_private.duel_rankings_v2(p_format) d where p_mode='duels'
  ), eligible as (
    select s.* from source s
    where s.player_id=viewer or (
      not exists (select 1 from trivia_private.player_blocks b
        where (b.owner_id=viewer and b.blocked_id=s.player_id) or (b.owner_id=s.player_id and b.blocked_id=viewer))
      and (p_scope='global' or exists (select 1 from public.friendships f
        where f.status='accepted' and ((f.requester_id=viewer and f.addressee_id=s.player_id)
           or (f.addressee_id=viewer and f.requester_id=s.player_id))))
    )
  ), placed as (
    select e.*, dense_rank() over(order by leaderboard_rank) as place,
      row_number() over(order by leaderboard_rank,account_number)-1 as idx,
      count(*) over(partition by leaderboard_rank)>1 as joint
    from eligible e
  ), bounds as (
    select count(*) as total,max(idx) filter(where player_id=viewer) as mine from placed
  ), limits as (
    select *,greatest(0,case when p_start is null then least(coalesce(mine,0)-2,total-5)
      else least(p_start,((total-1)/5)*5) end) as lo from bounds
  ), visible as (
    select p.idx,p.item || jsonb_build_object('leaderboard_rank',p.place,'tied',p.joint,
      'is_current_player',p.player_id=viewer,'discord_identity',n.discord_identity,'slot',p.idx) as row_data
    from placed p cross join limits l
    left join trivia_private.discord_player_names n on n.user_id=p.player_id
    where p.idx<5 or p.idx between l.lo and l.lo+4 or p.idx between l.mine-2 and l.mine+2
  )
  select jsonb_build_object('total',l.total,'start',l.lo,'mine',l.mine,'seen_at',now(),'day',timezone('UTC',now())::date,
    'rows',coalesce((select jsonb_agg(row_data order by idx) from visible),'[]'::jsonb))
  into answer from limits l;
  return answer;
end;
$$;

create function public.rankings_page(
  p_mode text, p_scope text, p_period text, p_category text, p_format text, p_start integer
) returns jsonb language sql stable security invoker set search_path = ''
return trivia_private.rankings_page(p_mode,p_scope,p_period,p_category,p_format,p_start);

-- Read only the participant's placement on either side of one completed event.
-- Exclude later games from both calculations, even if a result is opened again.
create function trivia_private.rankings_result(p_mode text,p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  cutoff timestamptz;
  server_id text;
  game bigint;
  board text;
  answer jsonb;
begin
  if not exists (select 1 from auth.users u where u.id=viewer
    and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
    then raise insufficient_privilege; end if;
  if p_mode='solo' then
    select s.played_at,case when s.category='mixed' then 'overall' else s.category end into cutoff,board
    from public.game_sessions s join public.game_modes m on m.mode=s.game_mode and m.mode_family='solo'
    where s.id=p_id and s.player_id=viewer;
    if not found or exists (select 1 from public.game_sessions other
      join public.game_modes m on m.mode=other.game_mode and m.mode_family='solo'
      where other.played_at=cutoff and other.id<>p_id and (board='overall' or other.category=board))
      then return null; end if;
    with totals as (
      select after_game, s.player_id, max(score) as points,
        round(coalesce(sum(correct_answers)::numeric*100/nullif(sum(questions_answered),0),0),1) as accuracy,
        max(best_streak) as streak
      from public.game_sessions s join public.game_modes m on m.mode=s.game_mode and m.mode_family='solo'
      join public.profiles profile on profile.id=s.player_id
      cross join (values (true),(false)) as sides(after_game)
      where (s.played_at<cutoff or (after_game and s.id=p_id))
        and (board='overall' or s.category=board)
        and not exists (select 1 from trivia_private.player_blocks b
          where (b.owner_id=viewer and b.blocked_id=s.player_id) or (b.owner_id=s.player_id and b.blocked_id=viewer))
      group by after_game,s.player_id
    ), positions as (
      select *,dense_rank() over(partition by after_game order by points desc,accuracy desc,streak desc) as place
      from totals
    )
    select jsonb_build_object('played_at',cutoff,'board',board,'before',min(place) filter(where not after_game),
      'after',min(place) filter(where after_game),'best',max(points) filter(where not after_game),
      'score',max(points) filter(where after_game)) into answer
    from positions where player_id=viewer;
  elsif p_mode='duels' then
    select d.completed_at,d.match_format into cutoff,board
    from public.duel_matches d join public.duel_players p on p.match_id=d.id
    where d.id=p_id and d.status='completed' and p.player_id=viewer;
    if cutoff is null or exists (select 1 from public.duel_matches other
      where other.completed_at=cutoff and other.id<>p_id and other.status='completed' and other.match_format=board)
      then return null; end if;
    with totals as (
      select after_game,p.player_id,count(*) filter(where p.outcome='win') as wins,
        count(*)>=5 as qualified,case when count(*)>=5 then
          round(count(*) filter(where p.outcome='win')::numeric*100/count(*),1) end as rate,
        sum(p.score) as points
      from public.duel_matches d join public.duel_players p on p.match_id=d.id
      join public.profiles profile on profile.id=p.player_id
      cross join (values (true),(false)) as sides(after_game)
      where d.status='completed' and d.match_format=board and (d.completed_at<cutoff or (after_game and d.id=p_id))
        and not exists (select 1 from trivia_private.player_blocks b
          where (b.owner_id=viewer and b.blocked_id=p.player_id) or (b.owner_id=p.player_id and b.blocked_id=viewer))
      group by after_game,p.player_id
    ), positions as (
      select *,dense_rank() over(partition by after_game order by wins desc,qualified desc,rate desc nulls last,points desc) as place
      from totals
    )
    select jsonb_build_object('played_at',cutoff,'board',board,'before',min(place) filter(where not after_game),
      'after',min(place) filter(where after_game)) into answer from positions where player_id=viewer;
  elsif p_mode='party' then
    -- A final step identifies exactly one room and start time. The viewer
    -- must still belong to the server and have played that ranked match.
    select g.id,g.guild_id,g.finished_at into game,server_id,cutoff
    from trivia_private.party_rooms room
    join trivia_private.party_games g on g.room_id=room.id and g.started_at=room.game_started_at
      and g.guild_id=room.guild_id and g.counts_for_server and g.mode='rush'
    join trivia_private.party_results participant on participant.game_id=g.id and participant.player_id=viewer
    join trivia_private.daily_server_members m on m.guild_id=g.guild_id and m.player_id=viewer
    where room.step=p_id and room.phase='final' and m.expires_at>statement_timestamp();
    if not found or exists (select 1 from trivia_private.party_games other
      where other.finished_at=cutoff and other.id<>game and other.guild_id=server_id
        and other.mode='rush' and other.counts_for_server) then return null; end if;
    with finishes as (
      select g.id,r.player_id,r.place=1 and r.score>0 as won,r.score,coalesce(g.questions,15) as questions,
        2*coalesce(r.rounds_won,0)-sum(coalesce(r.rounds_won,0)) over(partition by g.id) as diff
      from trivia_private.party_games g join trivia_private.party_results r on r.game_id=g.id
      where g.guild_id=server_id and g.counts_for_server and g.mode='rush'
        and g.finished_at >= (date_trunc('week',cutoff at time zone 'UTC') at time zone 'UTC')
        and (g.finished_at<cutoff or g.id=game)
    ), totals as (
      select after_game,player_id,count(*) filter(where won) as wins,sum(diff) as difference,
        round(sum(score)::numeric/nullif(sum(questions),0),2) as average
      from finishes cross join (values (true),(false)) as sides(after_game)
      where player_id is not null and (after_game or id<>game) group by after_game,player_id
    ), positions as (
      select *,rank() over(partition by after_game order by wins desc,difference desc,average desc) as place
      from totals
    )
    select jsonb_build_object('played_at',cutoff,'board','party','before',min(place) filter(where not after_game),
      'after',min(place) filter(where after_game)) into answer from positions where player_id=viewer;
  end if;
  return answer;
end;
$$;

create function public.rankings_result(p_mode text,p_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
return trivia_private.rankings_result(p_mode,p_id);

revoke all on function public.rankings_page(text,text,text,text,text,integer),
  trivia_private.rankings_page(text,text,text,text,text,integer),
  public.rankings_result(text,uuid),trivia_private.rankings_result(text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.rankings_page(text,text,text,text,text,integer),
  trivia_private.rankings_page(text,text,text,text,text,integer),
  public.rankings_result(text,uuid),trivia_private.rankings_result(text,uuid) to authenticated;
