-- Global and Friends are separate from the existing Discord server table.
-- No historical or in-flight games enter a newly public competition.
alter table trivia_private.party_rooms add column competition_started_at timestamptz;
alter table trivia_private.party_games add column competition_status text
  check (competition_status in ('ranked','participation','limit','scoreless','unavailable'));
alter table trivia_private.party_results add column competition_player boolean not null default false;
create index party_public_week on trivia_private.party_games(finished_at,id) where competition_status='ranked';

-- The quota is shared across web, Activity, new room codes and rematches.
-- Store no list of players or links to a group in the quota table.
create table trivia_private.party_daily_groups (
  day date not null,
  group_key bytea not null,
  games smallint not null check (games between 1 and 3),
  primary key(day,group_key)
);
alter table trivia_private.party_daily_groups enable row level security;
revoke all on trivia_private.party_daily_groups from public,anon,authenticated,service_role;

create function trivia_private.mark_party_competition()
returns trigger language plpgsql set search_path='' as $$
begin
  new.competition_started_at:=new.game_started_at;
  return new;
end;
$$;
create trigger mark_party_competition before update on trivia_private.party_rooms
  for each row when (new.game_started_at is distinct from old.game_started_at and new.phase='pick')
  execute function trivia_private.mark_party_competition();

-- party_finished has already written immutable game scores at the terminal
-- reveal. Count actual, graded choices once per question, excluding timeouts.
create function trivia_private.settle_party_competition()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  game bigint;
  played date;
  entrants uuid[];
  v_status text;
  counted integer;
begin
  select g.id,(g.finished_at at time zone 'UTC')::date into game,played
  from trivia_private.party_games g
  where g.room_id=new.id and g.started_at=new.game_started_at and g.mode='rush'
    and g.competition_status is null and g.questions in (6,9)
  for update;
  if not found then return null; end if;

  select array_agg(s.player_id order by s.player_id) into entrants
  from trivia_private.party_seats s
  join trivia_private.party_results r on r.player_id=s.player_id and r.game_id=game
  join auth.users u on u.id=s.player_id
  where s.room_id=new.id and s.playing and s.seat=any(new.pick_order)
    and not s.wallet_left and not u.is_anonymous and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp())
    and 2*(select count(*) from jsonb_each(s.mastery_grades) entry
      where jsonb_typeof(entry.value->'hit')='boolean')>=new.qno;

  if coalesce(cardinality(entrants),0)<3 then
    v_status:='participation';
  elsif not exists (select from trivia_private.party_results
    where game_id=game and player_id=any(entrants) and place=1 and score>0) then
    v_status:='scoreless';
  else
    delete from trivia_private.party_daily_groups where day<played-1;
    insert into trivia_private.party_daily_groups as quota (day,group_key,games)
      values (played,sha256(convert_to(array_to_string(entrants,','),'UTF8')),1)
      on conflict(day,group_key) do update set games=quota.games+1 where quota.games<3
      returning games into counted;
    if counted is null then
      v_status:='limit';
    else
      v_status:='ranked';
      update trivia_private.party_results set competition_player=true
        where game_id=game and player_id=any(entrants);
    end if;
  end if;
  update trivia_private.party_games set competition_status=v_status where id=game;
  return null;
exception when others then
  -- An optional standings failure must never roll back the match or rewards.
  raise warning 'Party competition could not be recorded (%)',sqlstate;
  update trivia_private.party_games set competition_status='unavailable' where id=game;
  return null;
end;
$$;
create trigger party_rank_capture after update of phase on trivia_private.party_rooms
  for each row when (old.phase='question' and new.phase='reveal' and new.rush_done
    and new.game_started_at=new.competition_started_at and cardinality(new.pick_order)>1)
  execute function trivia_private.settle_party_competition();

-- Calculate round difference with all original competitors before filtering
-- visible players. Never project an opponent list, room, account or Discord ID.
create function trivia_private.party_week(viewer uuid,scope text,week_of timestamptz,
  stop_at timestamptz,include_game bigint)
returns table(player uuid,place bigint,games bigint,wins bigint,diff numeric,average numeric)
language sql stable set search_path='' as $$
  with finishes as (
    select r.player_id,r.competition_player,r.place=1 and r.score>0 as won,r.score,g.questions,
      2*coalesce(r.rounds_won,0)-sum(coalesce(r.rounds_won,0)) over(partition by g.id) as difference
    from trivia_private.party_games g join trivia_private.party_results r on r.game_id=g.id
    where g.competition_status='ranked' and g.mode='rush'
      and g.finished_at>=week_of and (g.finished_at<stop_at or g.id=include_game)
  ), totals as (
    select f.player_id,count(*) as played,count(*) filter(where f.won) as victories,
      sum(f.difference) as margin,round(sum(f.score)::numeric/nullif(sum(f.questions),0),2) as mean
    from finishes f join auth.users u on u.id=f.player_id join public.profiles p on p.id=u.id
    where f.competition_player and p.display_name is not null and not u.is_anonymous and u.deleted_at is null
      and (u.banned_until is null or u.banned_until<=statement_timestamp())
      and (f.player_id=viewer or (not trivia_private.blocked(viewer,f.player_id)
        and (scope='global' or exists (select 1 from public.friendships fr where fr.status='accepted'
          and ((fr.requester_id=viewer and fr.addressee_id=f.player_id)
            or (fr.addressee_id=viewer and fr.requester_id=f.player_id))))))
    group by f.player_id
  )
  select player_id,rank() over(order by victories desc,margin desc,mean desc),played,victories,margin,mean
  from totals;
$$;

-- An optional current final step requests a participant-only receipt. Otherwise
-- return a bounded window of the current UTC week, including the podium.
create function trivia_private.party_rankings(p_scope text,p_start integer,p_step uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  viewer uuid:=auth.uid();
  edge timestamptz:=statement_timestamp();
  monday timestamptz;
  game bigint;
  v_status text;
  qualified boolean;
  answer jsonb;
begin
  if not exists (select from auth.users u join public.profiles p on p.id=u.id where u.id=viewer
    and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=edge))
    then raise insufficient_privilege; end if;
  if p_scope is null or p_scope not in ('global','friends') then
    raise exception using errcode='22023',message='Invalid Party board';
  end if;
  if p_step is not null then
    select g.id,g.finished_at,g.competition_status,r.competition_player into game,edge,v_status,qualified
    from trivia_private.party_rooms room
    join trivia_private.party_games g on g.room_id=room.id and g.started_at=room.game_started_at
    join trivia_private.party_results r on r.game_id=g.id and r.player_id=viewer
    where room.step=p_step and room.phase='final' and g.mode='rush';
    if not found or v_status is null then return null; end if;
    if v_status<>'ranked' or not qualified then
      return jsonb_build_object('status',case when v_status='ranked' then 'individual' else v_status end);
    end if;
  end if;
  monday:=date_trunc('week',edge at time zone 'UTC') at time zone 'UTC';
  if game is not null then
    if exists (select from trivia_private.party_games g where g.finished_at=edge and g.id<>game and g.competition_status='ranked')
      then return jsonb_build_object('status','ranked'); end if;
    return jsonb_build_object('status','ranked','board',p_scope,'played_at',edge,
      'before',(select place from trivia_private.party_week(viewer,p_scope,monday,edge,null) where player=viewer),
      'after',(select place from trivia_private.party_week(viewer,p_scope,monday,edge,game) where player=viewer));
  end if;

  with ordered as (
    select w.*,row_number() over(order by place,player)-1 as idx,count(*) over(partition by place)>1 as joint
    from trivia_private.party_week(viewer,p_scope,monday,edge,null) w
  ), bounds as (
    select count(*) as total,max(idx) filter(where player=viewer) as mine from ordered
  ), limits as (
    select *,greatest(0,case when p_start is null then least(coalesce(mine,0)-2,total-5)
      else least(p_start,((total-1)/5)*5) end) as lo from bounds
  ), visible as (
    select p.idx,jsonb_build_object('slot',p.idx,'rank',p.place,'tied',p.joint,'you',p.player=viewer,
      'name',trivia_private.party_alias(viewer,p.player),'look',trivia_private.private_appearance(p.player),
      'games',p.games,'wins',p.wins,'diff',p.diff,'average',p.average) as row_data
    from ordered p cross join limits l
    where p.idx<5 or p.idx between l.lo and l.lo+4 or p.idx between l.mine-2 and l.mine+2
  )
  select jsonb_build_object('day',(edge at time zone 'UTC')::date,'seen_at',edge,'week_start',monday,
    'week_end',monday+interval '168 hours','total',l.total,'start',l.lo,'mine',l.mine,
    'rows',coalesce((select jsonb_agg(row_data order by idx) from visible),'[]'::jsonb))
  into answer from limits l;
  return answer;
end;
$$;
create function public.party_rankings(p_scope text,p_start integer default null,p_step uuid default null)
returns jsonb language sql stable security invoker set search_path=''
return trivia_private.party_rankings(p_scope,p_start,p_step);

revoke all on function trivia_private.mark_party_competition(),trivia_private.settle_party_competition(),
  trivia_private.party_week(uuid,text,timestamptz,timestamptz,bigint),
  trivia_private.party_rankings(text,integer,uuid),public.party_rankings(text,integer,uuid)
  from public,anon,authenticated,service_role;
grant execute on function trivia_private.party_rankings(text,integer,uuid),
  public.party_rankings(text,integer,uuid) to authenticated;
