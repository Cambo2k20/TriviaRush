-- A solo run is a one-seat deal in the existing Discord room. Keep one
-- summary per player, server and mode, separate from multiplayer results.
create table trivia_private.party_solo_stats (
  player_id uuid not null references public.discord_links(user_id) on delete cascade,
  guild_id text not null,
  mode text not null check (mode in ('rush','climb')),
  games bigint not null default 1 check (games>0),
  total_points bigint not null,
  best_points integer not null,
  record_at timestamptz not null,
  hits bigint not null,
  streak smallint not null,
  cleared smallint not null,
  banked bigint not null,
  summits bigint not null,
  primary key (player_id,guild_id,mode)
);
alter table trivia_private.party_solo_stats enable row level security;
revoke all on trivia_private.party_solo_stats from public,anon,authenticated,service_role;

-- Membership and connection checks stay on party_route. Only the
-- owner can receive a target. Never project another player's private scores.
create function trivia_private.party_solo_info(r trivia_private.party_rooms, data jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  active boolean:=r.phase<>'lobby' and cardinality(r.pick_order)=1;
  result jsonb:=jsonb_build_object('solo',active);
  personal jsonb;
begin
  if (data->>'membership_expires_at')::timestamptz>clock_timestamp() and
      (r.phase='lobby' or (active and r.pick_order[1]=(data->>'me')::bigint)) then
    select jsonb_object_agg(b.mode,jsonb_build_object(
      'games',b.games,'best',b.best_points,'average',round(b.total_points::numeric/b.games),
      'record',active and b.best_points>0 and b.record_at=r.game_started_at
    ) || case when b.mode='rush' then jsonb_build_object(
      'hits',b.hits,'accuracy',round(100.0*b.hits/(9*b.games)),'streak',b.streak)
      else jsonb_build_object('cleared',b.cleared,'banked',b.banked,'summits',b.summits) end)
      into personal from trivia_private.party_solo_stats b
      where b.player_id=auth.uid() and b.guild_id=r.guild_id;
    result:=result || jsonb_build_object('solo_stats',coalesce(personal,'{}'));
  end if;
  return result;
end;
$$;
revoke all on function trivia_private.party_solo_info(trivia_private.party_rooms,jsonb)
  from public,anon,authenticated,service_role;

create or replace function trivia_private.party_score(r trivia_private.party_rooms)
returns void language plpgsql set search_path='' as $$
declare
  card jsonb:=r.cards->((r.qno-1)%3);
  fastest int;
begin
  -- A solo run keeps speed and streak points. There is no race bonus.
  if cardinality(r.pick_order)=1 then
    fastest:=-1;
  else
    select min(s.response_ms) into fastest from trivia_private.party_seats s
    where s.room_id=r.id and s.playing and card->'options'->>s.choice=card->>'answer';
  end if;
  with scored as (
    select seat, coalesce(card->'options'->>choice=card->>'answer', false) as hit,
      response_ms as ms, streak+1 as chain
    from trivia_private.party_seats where room_id=r.id and playing
  ), totals as (
    select *,case when hit then 100 + greatest(0,100-ms/150)
      + case when ms=fastest then 25 else 0 end
      + case when chain%3=0 then 50 else 0 end else 0 end as points
    from scored
  )
  update trivia_private.party_seats s set
    gain=e.points, round_score=s.round_score+e.points, score=s.score+e.points, hits=s.hits+e.hit::int,
    first_hit=e.hit and e.ms=fastest,
    streak=case when e.hit then e.chain else 0 end,
    best=case when e.hit then greatest(s.best,e.chain) else s.best end,
    quickest=case when e.hit then least(s.quickest,e.ms) else s.quickest end,
    slowest=case when e.hit then greatest(s.slowest,e.ms) else s.slowest end,
    wrong_ms=case when not e.hit then least(s.wrong_ms,e.ms) else s.wrong_ms end
  from totals e where s.seat=e.seat;

  if r.qno%3=0 and cardinality(r.pick_order) is distinct from 1 then
    if r.pick_order is not null then
      -- A tied round gives no victory. All three question scores contribute
      -- to total points, the second ranking criterion in a deciding round.
      with leaders as (
        select seat,round_score>0 and round_score=max(round_score) over()
          and count(*) over(partition by round_score)=1 as won
        from trivia_private.party_seats where room_id=r.id and playing
      )
      update trivia_private.party_seats s set won_round=x.won,rounds_won=s.rounds_won+x.won::int,
        -- The first completed round replaces the prior game's high water mark.
        best_round=case when r.qno=3 then s.round_score
          when s.best_round is not null then greatest(s.best_round,s.round_score) end
        from leaders x where x.seat=s.seat;
    end if;
    with ranked as (
      select seat,rank() over(order by rounds_won desc,score desc)::int as pos from trivia_private.party_seats
      where room_id=r.id and playing
    )
    update trivia_private.party_seats s set movement=coalesce(s.prev_rank-x.pos,0),
      prev_rank=x.pos,worst_rank=greatest(s.worst_rank,x.pos)
    from ranked x where s.seat=x.seat;
  end if;
end;
$$;

create or replace function trivia_private.finish_party_game() returns trigger
language plpgsql set search_path='' as $$
declare
  game bigint;
  coop boolean := new.phase in ('climb_reveal','climb_final');
  prizes int[] := array[10,20,50,100,250,500,1000,2000,5000,10000,50000,100000];
begin
  -- Count the terminal reveal exactly once. Banking skips the reveal.
  -- The frozen roster still identifies the format after a disconnect.
  if cardinality(new.pick_order)=1 then
    if old.phase in ('reveal','climb_reveal') then return null; end if;
    insert into trivia_private.party_solo_stats as stats
      (player_id,guild_id,mode,total_points,best_points,record_at,hits,streak,cleared,banked,summits)
    select s.player_id,new.guild_id,case when coop then 'climb' else 'rush' end,
      p.points,p.points,new.game_started_at,s.hits,s.best,
      case when not coop then 0 when new.climb->>'result'='summit' then 12 else new.qno-1 end,
      (coop and new.climb->>'result'='bank')::int,(coop and new.climb->>'result'='summit')::int
    from trivia_private.party_seats s
    cross join lateral (select case when coop then coalesce(prizes[(new.climb->>'won')::int],0)
      else s.score end as points) p
    where s.room_id=new.id and s.playing and s.seat=new.pick_order[1]
    on conflict (player_id,guild_id,mode) do update
      set games=stats.games+1,total_points=stats.total_points+excluded.total_points,
        best_points=greatest(stats.best_points,excluded.best_points),
        record_at=case when excluded.best_points>stats.best_points then excluded.record_at else stats.record_at end,
        hits=stats.hits+excluded.hits,streak=greatest(stats.streak,excluded.streak),
        cleared=greatest(stats.cleared,excluded.cleared),
        banked=stats.banked+excluded.banked,summits=stats.summits+excluded.summits;
    return null;
  end if;

  insert into trivia_private.party_games
    (guild_id, room_id, started_at, mode, outcome, cleared, points, lifelines, questions)
  values (
    new.guild_id, new.id, new.game_started_at,
    case when coop then 'climb' else 'rush' end,
    case when coop then new.climb->>'result' else 'complete' end,
    case when coop then case when new.climb->>'result'='summit' then 12 else new.qno-1 end end,
    case when coop then coalesce(prizes[(new.climb->>'won')::int],0) end,
    case when coop then array(select jsonb_array_elements_text(new.climb->'used')) end,
    case when not coop then new.qno end
  ) on conflict (room_id,started_at) do nothing returning id into game;
  if game is null then return null; end if;

  -- Mirror the final standings, including disconnected competitors and ties.
  -- Each award carries the winning metric in its original units (time in ms).
  with ranked as (
    select s.*,row_number() over(order by s.seat) as ordinal,
      rank() over(order by s.rounds_won desc,s.score desc) as pos
    from trivia_private.party_seats s where s.room_id=new.id and s.playing
  ), results as (
    select *,worst_rank-pos as gained from ranked
  )
  insert into trivia_private.party_results
    (game_id,position,player_id,place,score,hits,best_streak,rounds_won,best_round,awards)
  select game,ordinal,player_id,
    case when not coop then pos end,
    case when not coop then score end,
    case when not coop then hits end,
    case when not coop then best end,
    case when not coop and new.pick_order is not null then rounds_won end,
    case when not coop and new.pick_order is not null then best_round end,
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

create or replace function trivia_private.party_request(
  guild text, instance text, client uuid, action text, expected uuid, pick int
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid:=auth.uid();
  t timestamptz:=clock_timestamp();
  r trivia_private.party_rooms%rowtype;
  mine trivia_private.party_seats%rowtype;
  leader bigint;
  cutoff timestamptz;
  prior text;
  label_id text;
  n int;
  verified_until timestamptz;
  alone boolean:=action='solo';
begin
  if alone then action:='start'; end if;
  select m.expires_at into verified_until from trivia_private.daily_server_members m
    join public.discord_links d on m.player_id=d.user_id
    where m.guild_id=guild and m.player_id=who;
  if verified_until is null or (verified_until<=t and
      (action in ('join','start','restart','watch','play') or verified_until<=t-interval '15 minutes')) then
    raise exception using errcode='PT403',message='Verify Discord server membership';
  end if;
  if client is null or instance is null or instance !~ '^[a-zA-Z0-9._:-]{1,180}$'
    or action is null or action not in ('join','view','leave','play','watch','start','restart','pick','answer','back')
    or (action in ('answer','pick') and (pick is null or pick not between 0 and 2)) then
    raise exception using errcode='22023',message='Invalid party request';
  end if;
  if action='join' then
    insert into trivia_private.party_rooms(guild_id,instance_id) values(guild,instance)
    on conflict do nothing;
  end if;
  -- Serialize changes within this instance only. Never trust a client's timer,
  -- score, identity, host flag or category list.
  select * into r from trivia_private.party_rooms
  where guild_id=guild and instance_id=instance for update;
  if not found then
    raise exception using errcode='PT410',message='Rejoin this party';
  end if;
  t:=clock_timestamp();
  cutoff:=t-interval '16 seconds';
  -- Recheck after locking. Expired grants cannot join a different game,
  -- claim a seat, reconnect after leaving, or carry over to the next lobby.
  if verified_until<=t and (verified_until<=t-interval '15 minutes' or r.phase='lobby'
      or r.game_started_at is null or r.game_started_at>=verified_until or r.touched<t-interval '2 minutes'
      or not exists (select 1 from trivia_private.party_seats s where s.room_id=r.id
        and s.player_id=who and s.connection=client and s.playing and s.seen>cutoff and s.joined<verified_until))
  then
    raise exception using errcode='PT403',message='Verify Discord server membership';
  end if;
  if action='leave' then
    update trivia_private.party_seats set seen='-infinity',rematch_step=null
      where room_id=r.id and player_id=who and connection=client;
    if not found then return jsonb_build_object('left',true); end if;
  end if;

  -- Do not leave a spectator stuck in an unattended nine-question run.
  -- The owner can still reconnect to their seat while the room is empty.
  if r.phase<>'lobby' and cardinality(r.pick_order)=1 and not exists (
      select 1 from trivia_private.party_seats s
      where s.room_id=r.id and s.seat=r.pick_order[1] and
        (s.seen>cutoff or (s.player_id=who and s.seen<>'-infinity' and action<>'leave'))
    ) then
    delete from trivia_private.party_seats where room_id=r.id and playing;
    update trivia_private.party_rooms set phase='lobby',step=gen_random_uuid(),touched=t,expires_at=null,
      game_started_at=null,qno=0,cards=null,categories='{}',picker=null,candidates=null,climb=null,
      pick_order=null,rush_done=false where id=r.id returning * into r;
  end if;
  if action='leave' then return jsonb_build_object('left',true); end if;
  if r.touched<t-interval '2 minutes' and r.phase<>'lobby' then
    r.phase:='lobby'; r.step:=gen_random_uuid(); r.expires_at:=null;
    r.qno:=0; r.cards:=null; r.categories:='{}'; r.picker:=null; r.candidates:=null;
    r.pick_order:=null; r.rush_done:=false;
    delete from trivia_private.party_seats where room_id=r.id;
    update trivia_private.party_rooms set phase=r.phase,step=r.step,expires_at=null,
      qno=0,cards=null,categories='{}',picker=null,candidates=null,pick_order=null,rush_done=false where id=r.id;
  end if;
  select * into mine from trivia_private.party_seats where room_id=r.id and player_id=who;
  if action<>'join' and (not found or mine.connection<>client or mine.seen='-infinity') then
    raise exception using errcode='PT410',message='Rejoin this party';
  end if;
  if exists (select 1 from trivia_private.party_seats s where s.room_id=r.id
    and (s.playing or s.seen>cutoff) and s.player_id<>who
    and trivia_private.blocked(who,s.player_id)) then
    raise exception using errcode='PT423',message='This party is unavailable';
  end if;
  if action='join' then
    delete from trivia_private.party_seats where room_id=r.id and not playing and seen<=cutoff;
    insert into trivia_private.party_seats as old(room_id,player_id,connection,joined,seen,ready)
      select r.id,who,client,t,t,count(*)<16 from trivia_private.party_seats
      where room_id=r.id and (seen>cutoff or playing) and ready
    on conflict (room_id,player_id) do update set connection=client,
      rematch_step=case when old.connection=client and old.seen>cutoff then old.rematch_step end,
      joined=case when old.seen<=cutoff then t else old.joined end, seen=t
    returning * into mine;
  elsif mine.seen<t-interval '3 seconds' then
    -- A sleeping tab can wake after the last place has been claimed.
    if not mine.playing and mine.ready and mine.seen<=cutoff and
      (select count(*) from trivia_private.party_seats where room_id=r.id and (seen>cutoff or playing) and ready)>=16 then
      mine.ready:=false;
    end if;
    update trivia_private.party_seats set seen=t,ready=mine.ready,
      rematch_step=case when seen>cutoff then rematch_step end,joined=case when seen<=cutoff then t else joined end
      where seat=mine.seat returning * into mine;
  end if;
  select s.seat into leader from trivia_private.party_seats s where s.room_id=r.id and s.seen>cutoff
    order by s.playing desc,s.ready desc,s.joined,s.seat limit 1;
  prior:=r.phase;
  if expected is distinct from r.step then
    -- A retried answer/pick/start must never operate on a later step.
    action:='view';
  end if;

  if action='restart' then
    alone:=cardinality(r.pick_order) is not distinct from 1;
    if r.phase not in ('final','climb_final') or t>=r.expires_at or not mine.playing
       or exists (select 1 from trivia_private.party_seats s
         where s.room_id=r.id and s.playing and s.seen>cutoff
           and (s.rematch_step is distinct from r.step or not exists (
             select 1 from trivia_private.daily_server_members m
             where m.player_id=s.player_id and m.guild_id=guild and m.expires_at>t))) then
      raise exception using errcode='PT409',message='Rematch unavailable';
    end if;
    -- A late spectator can be ready for the next lobby game. They did not
    -- opt in to this rematch and cannot silently take a playing seat.
    update trivia_private.party_seats set ready=playing where room_id=r.id;
    r.phase:='lobby';
    r.climb:=null;
  end if;
  if r.phase='lobby' then
    if action in ('play','watch') then
      if action='play' and not mine.ready and
        (select count(*) from trivia_private.party_seats where room_id=r.id and seen>cutoff and ready)>=16 then
        raise exception using errcode='PT409',message='All 16 places are taken';
      end if;
      update trivia_private.party_seats set ready=action='play' where seat=mine.seat;
      select s.seat into leader from trivia_private.party_seats s where s.room_id=r.id and s.seen>cutoff
        order by s.ready desc,s.joined,s.seat limit 1;
    elsif action in ('start','restart') then
      if action='start' and (mine.seat is distinct from leader or not mine.ready) then
        raise exception using errcode='PT409',message='Only the host can start';
      end if;
      delete from trivia_private.party_seats s where s.room_id=r.id and
        (s.seen<=cutoff or not exists (select 1 from trivia_private.daily_server_members m
          where m.guild_id=guild and m.player_id=s.player_id and m.expires_at>t));
      r.game_started_at:=t;
      r.rush_done:=false;
      -- Freeze the least recent pickers first. A Climb keeps its original
      -- captain order and never consumes a Rush category turn.
      select array_agg(seat order by case when pick=0 then last_category_at end nulls first,joined,seat)
        into r.pick_order
        from trivia_private.party_seats where room_id=r.id and ready;
      update trivia_private.party_seats set playing=ready,rematch_step=null,best_round=null,round_score=0,rounds_won=0,won_round=false,score=0,hits=0,streak=0,best=0,
        quickest=null,slowest=null,wrong_ms=null,choice=null,response_ms=null,gain=0,first_hit=false,
        prev_rank=null,worst_rank=null,movement=null where room_id=r.id;
      select count(*) into n from trivia_private.party_seats where room_id=r.id and playing;
      -- A changed roster must never silently turn a solo start into a race
      -- or a multiplayer start into an unranked personal attempt.
      if (alone and n<>1) or (not alone and n not between 2 and 16) then
        raise exception using errcode='PT409',message='The number of ready players changed';
      end if;
      r.qno:=1; r.picker:=null; r.categories:='{}';
      r:=trivia_private.party_pick(r,t);
    end if;

  elsif r.phase='pick' then
    if t>=r.expires_at or action='pick' then
      if t>=r.expires_at then
        pick:=floor(random()*jsonb_array_length(r.candidates))::int;
      elsif mine.seat is distinct from r.picker or not mine.playing or pick>=jsonb_array_length(r.candidates) then
        raise exception using errcode='PT409',message='Wait for your turn to pick';
      end if;
      label_id:=r.candidates->pick->>'id';
      r.cards:=trivia_private.party_deck(r.id,label_id);
      if coalesce(jsonb_array_length(r.cards),0)<>3 then
        raise exception using errcode='PT409',message='This category is unavailable';
      end if;
      -- Solo practice never consumes a multiplayer category turn.
      if cardinality(r.pick_order)>1 then
        update trivia_private.party_seats set last_category_at=t where room_id=r.id and seat=r.picker;
      end if;
      r.categories:=array_append(r.categories,label_id);
      r.candidates:=null;
      r.phase:='ready'; r.expires_at:=clock_timestamp()+interval '3 seconds';
    end if;

  elsif r.phase='ready' or (r.phase='reveal' and r.qno%3<>0) then
    if t>=r.expires_at then
      if r.phase='reveal' then r.qno:=r.qno+1; end if;
      update trivia_private.party_seats set choice=null,response_ms=null,gain=0,first_hit=false
        where room_id=r.id and playing;
      r.phase:='question'; r.expires_at:=t+interval '15 seconds';
    end if;

  elsif r.phase='question' then
    if action='answer' and t<r.expires_at then
      if not mine.playing then
        raise exception using errcode='PT409',message='Spectators join next game';
      end if;
      update trivia_private.party_seats set choice=pick,
        response_ms=least(15000,greatest(0,floor(extract(epoch from (t-r.expires_at+interval '15 seconds'))*1000)::int))
        where seat=mine.seat and choice is null;
    end if;
    -- Spectators cannot close an empty room. Use the same presence
    -- cutoff for the counter, host election and early reveal.
    if t>=r.expires_at or (select bool_and(choice is not null) from trivia_private.party_seats
        where room_id=r.id and playing and seen>cutoff) then
      perform trivia_private.party_score(r);
      -- Solo has no round winners and always plays all nine questions.
      if r.pick_order is not null and r.qno in (6,9) then
        r.rush_done:=r.qno=9 or exists (select 1 from trivia_private.party_seats
          where room_id=r.id and playing and rounds_won=2);
      end if;
      r.phase:='reveal'; r.expires_at:=t+interval '5 seconds';
    end if;

  elsif r.phase='reveal' and t>=r.expires_at then
    if r.rush_done or r.qno=15 then
      r.phase:='final'; r.expires_at:=t+interval '30 seconds';
    else
      r.phase:='standings'; r.expires_at:=t+interval '6 seconds';
    end if;

  elsif r.phase='standings' and t>=r.expires_at then
    update trivia_private.party_seats set round_score=0,won_round=false where room_id=r.id;
    r.qno:=r.qno+1; r:=trivia_private.party_pick(r,t);
  elsif r.phase='final' and (t>=r.expires_at or (action='back' and mine.seat=leader)) then
    r.phase:='lobby'; r.pick_order:=null; r.rush_done:=false; r.qno:=0; r.cards:=null; r.categories:='{}'; r.picker:=null;
    r.expires_at:=null;
    delete from trivia_private.party_seats where room_id=r.id and seen<=cutoff;
    update trivia_private.party_seats set playing=false,rounds_won=0,round_score=0,won_round=false,score=0,hits=0,streak=0,choice=null,
      response_ms=null,first_hit=false,gain=0 where room_id=r.id;
    select s.seat into leader from trivia_private.party_seats s where s.room_id=r.id and s.seen>cutoff
      order by s.ready desc,s.joined,s.seat limit 1;
  end if;

  if prior<>r.phase then
    r.step:=gen_random_uuid();
    update trivia_private.party_rooms set phase=r.phase,step=r.step,touched=t,expires_at=r.expires_at,
      game_started_at=r.game_started_at,climb=r.climb,pick_order=r.pick_order,rush_done=r.rush_done,
      qno=r.qno,picker=r.picker,candidates=r.candidates,categories=r.categories,cards=r.cards where id=r.id;
  elsif r.touched<t-interval '10 seconds' then
    update trivia_private.party_rooms set touched=t where id=r.id;
  end if;
  return trivia_private.party_view(r,who,leader,clock_timestamp());
end;
$$;

create or replace function trivia_private.party_route(
  guild text, instance text, client uuid, action text, expected uuid, pick int
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  modern boolean:=left(action,3)='v2:';
  base jsonb;
  r trivia_private.party_rooms%rowtype;
  old_step uuid;
  old_picker bigint;
  me bigint;
  leader bigint;
  t timestamptz;
  votes int[];
  host_vote int;
  my_vote int;
  selected int;
  ready_count int;
  total_count int;
  opted_in boolean;
  initiating text:='start';
  alone boolean;
begin
  if modern then action:=substr(action,4); end if;
  if modern and action='solo' then
    action:='start';
    initiating:='solo';
  end if;
  -- Older clients can still submit a retired action. Ask them to refresh
  -- their state without treating this as a membership failure.
  if action in ('ask','poll') then
    raise exception using errcode='PT409',message='This lifeline has been retired';
  end if;
  if action is null or action not in ('join','view','leave','play','watch','start','pick','answer','back',
      'mode','suggest','lock','bank','fifty','chance','swap','again','withdraw')
    or (not modern and action in ('again','withdraw'))
    or (action in ('suggest','lock') and (pick is null or pick not between 0 and 2))
    or (action='mode' and (pick is null or pick not in (0,1))) then
    raise exception using errcode='22023',message='Invalid party action';
  end if;
  -- The existing authenticated path verifies membership, blocks, seat and
  -- connection. It also takes the room lock before we count the ballots.
  base:=trivia_private.party_request(guild,instance,client,
    case when action in ('join','leave','play','watch','pick','answer','back') then action else 'view' end,
    expected,pick);
  if action='leave' then return base; end if;
  select * into strict r from trivia_private.party_rooms where guild_id=guild and instance_id=instance;
  t:=clock_timestamp();
  me:=(base->>'me')::bigint;
  leader:=(base->>'host')::bigint;
  old_step:=r.step; old_picker:=r.picker;
  if expected is distinct from r.step then action:='view'; end if;
  if r.phase in ('climb_turn','climb_reveal','climb_final') then
    if not modern then
      raise exception using errcode='PT410',message='Reopen Trivia Rush to play The Climb';
    end if;
    r:=trivia_private.climb_turn(r,me,leader,action,pick,t);
    if old_step is distinct from r.step or old_picker is distinct from r.picker then
      update trivia_private.party_rooms set phase=r.phase,qno=r.qno,picker=r.picker,
        cards=r.cards,step=r.step,expires_at=r.expires_at,climb=r.climb,touched=t where id=r.id;
    end if;
    if r.phase<>'lobby' then
      base:=trivia_private.climb_view(r,me,leader,clock_timestamp());
    else
      select seat into leader from trivia_private.party_seats where room_id=r.id and seen>t-interval '16 seconds'
        order by ready desc,joined,seat limit 1;
      base:=trivia_private.party_view(r,auth.uid(),leader,t);
      action:='view';
    end if;
  end if;

  alone:=cardinality(r.pick_order) is not distinct from 1;
  if r.phase<>'lobby' and alone then
    base:=base || trivia_private.party_solo_info(r,base);
  end if;

  if r.phase in ('final','climb_final') then
    if action in ('again','withdraw') then
      if action='again' and (base->>'membership_expires_at')::timestamptz<=t then
        raise exception using errcode='PT403',message='Verify Discord server membership';
      end if;
      update trivia_private.party_seats set rematch_step=case when action='again' then r.step end
        where room_id=r.id and seat=me and playing;
      if not found then raise exception using errcode='PT409',message='Spectators cannot request a rematch'; end if;
    end if;
    -- A grace period can finish a game, never start another. Only count
    -- connected participants with a fresh membership towards unanimity.
    select count(*),count(*) filter(where s.rematch_step=r.step and m.expires_at>t),
      coalesce(bool_or(s.seat=me and s.rematch_step=r.step and m.expires_at>t),false)
      into total_count,ready_count,opted_in
    from trivia_private.party_seats s
    left join trivia_private.daily_server_members m on m.guild_id=guild and m.player_id=s.player_id
    where s.room_id=r.id and s.playing and s.seen>t-interval '16 seconds';

    if not opted_in or (total_count<2 and not alone) or ready_count<>total_count
        or expected is distinct from r.step then
      return base || jsonb_build_object(
        'session',case when not alone and (base->>'membership_expires_at')::timestamptz>t
          then trivia_private.party_session(r.id,t) else '[]'::jsonb end,
        'rematch',jsonb_build_object('ready',ready_count,'total',total_count,'mine',opted_in));
    end if;
    selected:=case when r.phase='climb_final' then 1 else 0 end;
    initiating:='restart';
  elsif r.phase='lobby' then
    if r.climb is not null then update trivia_private.party_rooms set climb=null where id=r.id; end if;
    if action='mode' then
      update trivia_private.party_seats set mode_vote=pick where room_id=r.id and seat=me and ready;
      if not found then raise exception using errcode='PT409',message='Join the game to vote'; end if;
    elsif action='watch' then
      update trivia_private.party_seats set mode_vote=null where room_id=r.id and seat=me;
    end if;
    select array[count(*) filter(where mode_vote=0),count(*) filter(where mode_vote=1)],
      max(mode_vote) filter(where seat=leader),max(mode_vote) filter(where seat=me)
      into votes,host_vote,my_vote from trivia_private.party_seats
      where room_id=r.id and ready and seen>t-interval '16 seconds';
    selected:=case when votes[2]>votes[1] then 1 when votes[2]<votes[1] then 0 else coalesce(host_vote,0) end;
    if action<>'start' then
      return base || trivia_private.party_solo_info(r,base)
        || jsonb_build_object('mode',case when selected=1 then 'climb' else 'rush' end,
        'votes',votes,'vote',my_vote,
        -- The last poll of a game can cross into the lobby during membership
        -- grace. That response must not include other players' session stats.
        'session',case when (base->>'membership_expires_at')::timestamptz>t
          then trivia_private.party_session(r.id,t) else '[]'::jsonb end,
        'next_picker',(select seat from trivia_private.party_seats
          where room_id=r.id and ready and seen>t-interval '16 seconds'
          order by last_category_at nulls first,joined,seat limit 1));
    end if;
    if (modern and pick is distinct from selected) or (not modern and selected=1) then
      raise exception using errcode='PT409',message='The selected mode changed';
    end if;
  else
    return base;
  end if;

  -- Start both modes through the same verified roster freeze and score reset.
  base:=trivia_private.party_request(guild,instance,client,initiating,expected,selected);
  if base->>'phase'<>'pick' then return base; end if;
  update trivia_private.party_seats set mode_vote=null where room_id=r.id;
  select * into strict r from trivia_private.party_rooms where guild_id=guild and instance_id=instance;
  if selected=0 then
    if cardinality(r.pick_order)=1 then
      base:=base || trivia_private.party_solo_info(r,base);
    end if;
    return base;
  end if;
  r.cards:=trivia_private.climb_deck(r.id);
  if coalesce(jsonb_array_length(r.cards),0)<>15 then
    raise exception using errcode='PT409',message='Insufficient cards for The Climb';
  end if;
  r.climb:='{"used":[],"chance":false,"removed":[],"won":0,"safe":0}'::jsonb;
  r.phase:='climb_turn'; r.candidates:=null; r.expires_at:=clock_timestamp()+interval '45 seconds';
  update trivia_private.party_rooms set phase=r.phase,climb=r.climb,cards=r.cards,
    candidates=null,expires_at=r.expires_at where id=r.id;
  base:=trivia_private.climb_view(r,me,leader,clock_timestamp());
  if cardinality(r.pick_order)=1 then
    base:=base || trivia_private.party_solo_info(r,base);
  end if;
  return base;
end;
$$;

-- Retain the existing public RPC and its grants. The internal restart
-- cannot be invoked directly by a client.
revoke all on function trivia_private.party_request(text,text,uuid,text,uuid,int)
  from public,anon,authenticated,service_role;
