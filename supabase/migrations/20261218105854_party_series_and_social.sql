-- New Party Rush matches freeze join order. A null order preserves any race
-- already in flight under the earlier five-round rules.
alter table trivia_private.party_rooms
  add column pick_order bigint[],
  add column rush_done boolean not null default false;
alter table trivia_private.party_seats
  add column round_score int not null default 0,
  add column rounds_won smallint not null default 0,
  add column won_round boolean not null default false;
alter table trivia_private.party_games add column questions smallint check (questions in (6,9,15));
alter table trivia_private.party_results add column rounds_won smallint check (rounds_won between 0 and 2);

-- Keep dealing, locked answers, deadlines and Climb admission on the same
-- server-owned path. Skip offline players without reordering a reconnect.

create or replace function trivia_private.party_pick(r trivia_private.party_rooms, t timestamptz)
returns trivia_private.party_rooms language plpgsql set search_path='' as $$
begin
  select s.seat into r.picker from trivia_private.party_seats s
    where s.room_id=r.id and s.playing and s.seen>t-interval '16 seconds'
    order by case when r.pick_order is null then s.seat>coalesce(r.picker,0)
      else array_position(r.pick_order,s.seat)>coalesce(array_position(r.pick_order,r.picker),0) end desc,
      array_position(r.pick_order,s.seat),s.seat limit 1;
  select jsonb_agg(jsonb_build_object('id',x.id,'label',x.label)) into r.candidates
  from (
    select c.id,c.label from public.question_categories c
    where c.is_active and not (c.id=any(r.categories))
      and (select count(*) from public.trivia_questions q where q.category_id=c.id and q.is_active)>=3
    order by random() limit 3
  ) x;
  if coalesce(jsonb_array_length(r.candidates),0)=0 then
    raise exception using errcode='PT409',message='No category is available';
  end if;
  r.cards:=null;
  r.phase:='pick';
  r.expires_at:=t+interval '12 seconds';
  return r;
end;
$$;

create or replace function trivia_private.party_score(r trivia_private.party_rooms)
returns void language plpgsql set search_path='' as $$
declare
  card jsonb:=r.cards->((r.qno-1)%3);
  fastest int;
begin
  select min(s.response_ms) into fastest from trivia_private.party_seats s
  where s.room_id=r.id and s.playing and card->'options'->>s.choice=card->>'answer';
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

  if r.qno%3=0 then
    if r.pick_order is not null then
      -- A tied round gives no victory. All three question scores contribute
      -- to total points, the second ranking criterion in a deciding round.
      with leaders as (
        select seat,round_score>0 and round_score=max(round_score) over()
          and count(*) over(partition by round_score)=1 as won
        from trivia_private.party_seats where room_id=r.id and playing
      )
      update trivia_private.party_seats s set won_round=x.won,rounds_won=s.rounds_won+x.won::int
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
begin
  select m.expires_at into verified_until from trivia_private.daily_server_members m
    join public.discord_links d on m.player_id=d.user_id
    where m.guild_id=guild and m.player_id=who;
  if verified_until is null or (verified_until<=t and
      (action in ('join','start','watch','play') or verified_until<=t-interval '15 minutes')) then
    raise exception using errcode='PT403',message='Verify Discord server membership';
  end if;
  if client is null or instance is null or instance !~ '^[a-zA-Z0-9._:-]{1,180}$'
    or action is null or action not in ('join','view','leave','play','watch','start','pick','answer','back')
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
    update trivia_private.party_seats set seen='-infinity'
      where room_id=r.id and player_id=who and connection=client;
    return jsonb_build_object('left',true);
  end if;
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
      joined=case when old.seen<=cutoff then t else old.joined end, seen=t
    returning * into mine;
  elsif mine.seen<t-interval '3 seconds' then
    -- A sleeping tab can wake after the last place has been claimed.
    if not mine.playing and mine.ready and mine.seen<=cutoff and
      (select count(*) from trivia_private.party_seats where room_id=r.id and (seen>cutoff or playing) and ready)>=16 then
      mine.ready:=false;
    end if;
    update trivia_private.party_seats set seen=t,ready=mine.ready,joined=case when seen<=cutoff then t else joined end
      where seat=mine.seat returning * into mine;
  end if;
  select s.seat into leader from trivia_private.party_seats s where s.room_id=r.id and s.seen>cutoff
    order by s.playing desc,s.ready desc,s.joined,s.seat limit 1;
  prior:=r.phase;
  if expected is distinct from r.step then
    -- A retried answer/pick/start must never operate on a later step.
    action:='view';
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
    elsif action='start' then
      if mine.seat is distinct from leader or not mine.ready then
        raise exception using errcode='PT409',message='Only the host can start';
      end if;
      delete from trivia_private.party_seats s where s.room_id=r.id and
        (s.seen<=cutoff or not exists (select 1 from trivia_private.daily_server_members m
          where m.guild_id=guild and m.player_id=s.player_id and m.expires_at>t));
      r.game_started_at:=t;
      r.rush_done:=false;
      select array_agg(seat order by joined,seat) into r.pick_order
        from trivia_private.party_seats where room_id=r.id and ready;
      update trivia_private.party_seats set playing=ready,round_score=0,rounds_won=0,won_round=false,score=0,hits=0,streak=0,best=0,
        quickest=null,slowest=null,wrong_ms=null,choice=null,response_ms=null,gain=0,first_hit=false,
        prev_rank=null,worst_rank=null,movement=null where room_id=r.id;
      select count(*) into n from trivia_private.party_seats where room_id=r.id and playing;
      if n not between 2 and 16 then
        raise exception using errcode='PT409',message='You need 2 to 16 players';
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
      game_started_at=r.game_started_at,pick_order=r.pick_order,rush_done=r.rush_done,
      qno=r.qno,picker=r.picker,candidates=r.candidates,categories=r.categories,cards=r.cards where id=r.id;
  elsif r.touched<t-interval '10 seconds' then
    update trivia_private.party_rooms set touched=t where id=r.id;
  end if;
  return trivia_private.party_view(r,who,leader,clock_timestamp());
end;
$$;

create or replace function trivia_private.party_view(r trivia_private.party_rooms, who uuid, leader bigint, t timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  shown boolean:=r.phase='reveal';
  card jsonb:=r.cards->((r.qno-1)%3);
  roster jsonb;
  self trivia_private.party_seats%rowtype;
begin
  select * into self from trivia_private.party_seats where room_id=r.id and player_id=who;
  with players as (
    select s.*,s.seen>t-interval '16 seconds' as online,
      rank() over (partition by s.playing order by s.rounds_won desc,s.score desc) as place
    from trivia_private.party_seats s
    where s.room_id=r.id and (s.playing or s.seen>t-interval '16 seconds')
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'seat',s.seat,'name',p.display_name,'level',coalesce(g.level,1),
    'handle',case when l.share_handle_since is not null then l.discord_handle end,
    'avatar_key',case when l.share_handle_since is not null or s.player_id=who then
      encode(sha256(convert_to(r.instance_id||':'||l.discord_user_id,'UTF8')),'hex') end,
    'online',s.online,'left',s.seen='-infinity','ready',s.ready,'playing',s.playing,
    'round_score',s.round_score,'rounds_won',s.rounds_won,'won_round',s.won_round,
    'friend',case when r.phase='lobby' and s.player_id<>who then coalesce((
      select case when f.status='accepted' then 'friends' when f.requester_id=who then 'outgoing' else 'incoming' end
      from public.friendships f where f.status in ('accepted','pending') and
        ((f.requester_id=who and f.addressee_id=s.player_id) or (f.requester_id=s.player_id and f.addressee_id=who))
    ),'none') end,
    'score',s.score,'hits',s.hits,'streak',s.streak,
    'rank',case when s.playing then s.place end,
    'locked',s.choice is not null and r.phase='question',
    'choice',case when shown then s.choice end,
    'ms',case when shown then s.response_ms end,
    'points',case when shown then s.gain end,
    'fastest',shown and s.first_hit,
    'movement',case when r.phase in ('standings','final') then s.movement end,
    'stats',case when r.phase='final' and s.playing then jsonb_build_object(
      'best',s.best,'quick',s.quickest,'slow',s.slowest,'wrong',s.wrong_ms,
      'climb',s.worst_rank-s.place) end
  )) order by s.playing desc,s.rounds_won desc,s.score desc,s.joined,s.seat)
  into roster from players s join public.profiles p on p.id=s.player_id
    join public.discord_links l on l.user_id=s.player_id
    left join public.player_global_progress g on g.player_id=s.player_id;
  return jsonb_build_object(
    'membership_expires_at',(select m.expires_at from trivia_private.daily_server_members m
      where m.player_id=who and m.guild_id=r.guild_id),
    'phase',r.phase,'step',r.step,'server_now',t,'deadline',r.expires_at,
    'best_of_three',r.phase='lobby' or r.pick_order is not null,
    'invite',case when r.phase='lobby' then (
      select jsonb_build_object('name',p.display_name,'code',m.room_code,'seconds',gm.duration_seconds)
      from public.duel_matches m join public.profiles p on p.id=m.host_id
      join public.game_modes gm on gm.mode=m.game_mode
      where m.invited_player_id=who and m.match_format='live' and m.status='waiting'
        and m.waiting_expires_at>t and not trivia_private.blocked(who,m.host_id)
      order by m.created_at desc limit 1
    ) end,
    'players',roster,'me',self.seat,'host',leader,'number',r.qno,
    'picker',case when r.phase='pick' then r.picker end,
    'categories',case when r.phase='pick' then r.candidates end,
    'category',(select label from public.question_categories where id=r.categories[cardinality(r.categories)]),
    'question',case when r.phase in ('question','reveal') then
       jsonb_build_object('prompt',card->'prompt','options',card->'options',
        'answer',case when shown then card->>'answer' end) end,
    'mine',case when r.phase='question' then self.choice end
  );
end;
$$;

-- Keep a single immutable result per game. Record the winning round count
-- and actual length so six, nine and legacy fifteen-question games coexist.

create or replace function trivia_private.finish_party_game() returns trigger
language plpgsql set search_path='' as $$
declare
  game bigint;
  coop boolean := new.phase in ('climb_reveal','climb_final');
  prizes int[] := array[10,20,50,100,250,500,1000,2000,5000,10000,50000,100000];
begin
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
    (game_id,position,player_id,place,score,hits,best_streak,rounds_won,awards)
  select game,ordinal,player_id,
    case when not coop then pos end,
    case when not coop then score end,
    case when not coop then hits end,
    case when not coop then best end,
    case when not coop and new.pick_order is not null then rounds_won end,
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

drop trigger party_finished on trivia_private.party_rooms;
create trigger party_finished after update of phase on trivia_private.party_rooms
  for each row when (new.game_started_at is not null and old.phase<>new.phase and (
    (new.phase in ('reveal','final') and (new.rush_done or new.qno=15))
    or (new.phase in ('climb_reveal','climb_final') and new.climb->>'result' in ('bank','summit','miss','timeout'))
  )) execute function trivia_private.finish_party_game();

create or replace function trivia_private.read_party_history(guild text, before_game bigint)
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
      'mode',g.mode,'finished_at',g.finished_at,
      'questions',case when g.mode='rush' then coalesce(g.questions,15) end,'outcome',g.outcome,
      'cleared',g.cleared,'points',g.points,'lifelines',g.lifelines,
      'players',(
        select jsonb_agg(jsonb_build_object(
          'name',case when p.id is null then 'Former player'
            when trivia_private.blocked(who,p.id) then 'Hidden player' else p.display_name end,
          'you',coalesce(r.player_id=who,false),'rank',r.place,'score',r.score,
          'rounds_won',r.rounds_won,'hits',r.hits,'best',r.best_streak,'awards',r.awards
        ) order by r.place,r.position)
        from trivia_private.party_results r left join public.profiles p on p.id=r.player_id
        where r.game_id=g.id
      )
    )) order by g.id desc),'[]'::jsonb)
  ) into history from page g;
  return history;
end;
$$;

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
    select g.mode,g.outcome,g.cleared,g.points,g.finished_at,g.id,g.questions,r.place,r.score,r.hits,r.best_streak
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

create or replace function trivia_private.party_collection(guild text, page_no integer)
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
    select r.game_id,g.finished_at,r.score,r.rounds_won,r.awards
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
    select r.player_id,m.score as yours,r.score as theirs,m.rounds_won as your_rounds,r.rounds_won as their_rounds,m.finished_at,
      case when (coalesce(m.rounds_won,0),m.score)>(coalesce(r.rounds_won,0),r.score) then 'W'
           when (coalesce(m.rounds_won,0),m.score)<(coalesce(r.rounds_won,0),r.score) then 'L' else 'D' end as outcome,
      row_number() over(partition by r.player_id order by m.finished_at desc,m.game_id desc) as recency
    from mine m join trivia_private.party_results r on r.game_id=m.game_id
    where r.player_id<>who
  ), matchups as (
    select player_id,count(*) as games,max(finished_at) as latest,
      count(*) filter(where outcome='W') as wins,
      count(*) filter(where outcome='D') as draws,
      count(*) filter(where outcome='L') as losses,
      max(yours) filter(where recency=1) as yours,
      max(theirs) filter(where recency=1) as theirs,
      max(your_rounds) filter(where recency=1) as your_rounds,
      max(their_rounds) filter(where recency=1) as their_rounds,
      jsonb_agg(outcome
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
    'rivals',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'name',display_name,'wins',wins,'draws',draws,'losses',losses,
      'yours',yours,'theirs',theirs,'your_rounds',your_rounds,'their_rounds',their_rounds,'recent',recent
    )) order by games desc,latest desc,player_id) from opponents),'[]'::jsonb)
  ) into result;
  return result;
end;
$$;

-- A roster action resolves an ephemeral seat only inside the verified lobby.
-- Reuse the normal invitation, notification, admission and block rules. Never
-- return another player's Discord identity, account number or user ID.
create function trivia_private.party_social(
  guild text, instance text, client uuid, expected uuid, action text, target bigint,
  category text, duration int, code text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  who uuid:=trivia_private.require_permanent_player();
  room uuid;
  other uuid;
  account bigint;
  f public.friendships%rowtype;
  t timestamptz;
  result jsonb;
begin
  select r.id into room from trivia_private.party_rooms r where r.guild_id=guild
    and r.instance_id=instance and r.phase='lobby' and r.step=expected for update;
  t:=clock_timestamp();
  if room is null or not exists (
    select 1 from trivia_private.party_seats s join trivia_private.daily_server_members m
      on m.player_id=s.player_id and m.guild_id=guild
    where s.room_id=room and s.player_id=who and s.connection=client
      and s.seen>t-interval '16 seconds' and m.expires_at>t
  ) then
    raise exception using errcode='PT409',message='Rejoin the lobby before trying again.';
  end if;

  if action='join' then
    -- Only an invitation addressed to this player may be accepted here.
    if not exists (select 1 from public.duel_matches m where m.room_code=code
      and m.invited_player_id=who and m.match_format='live' and m.status='waiting'
      and m.waiting_expires_at>t and not trivia_private.blocked(who,m.host_id)) then
      raise exception using errcode='PT409',message='This invitation has expired.';
    end if;
    result:=public.join_duel(code);
  else
    select s.player_id,p.account_number into other,account
    from trivia_private.party_seats s
    join public.profiles p on p.id=s.player_id
    join trivia_private.daily_server_members m on m.player_id=s.player_id and m.guild_id=guild
    where s.room_id=room and s.seat=target and s.player_id<>who
      and s.seen>t-interval '16 seconds' and m.expires_at>t;
    if other is null or trivia_private.blocked(who,other) then
      raise exception using errcode='PT409',message='This player is unavailable.';
    end if;
    if action in ('add','accept','decline') then
      select * into f from public.friendships where
        (requester_id=who and addressee_id=other) or (requester_id=other and addressee_id=who)
        for update;
      if action='add' and (f.id is null or f.status='declined') then
        perform public.send_friend_request(account);
        return jsonb_build_object('friend','outgoing');
      elsif action in ('accept','decline') and f.status='pending' and f.addressee_id=who then
        perform public.respond_friend_request(f.id,action='accept');
        return jsonb_build_object('friend',case when action='accept' then 'friends' else 'none' end);
      end if;
      raise exception using errcode='PT409',message='The friend request has already changed.';
    elsif action='live' then
      if exists(select 1 from public.duel_matches m where m.host_id=who and m.status='waiting'
        and m.waiting_expires_at>t) then
        raise exception using errcode='PT409',message='You already have a live room. Check Online first.';
      end if;
      result:=public.create_duel(category,duration,account);
    elsif action='turn_based' then
      result:=public.create_turn_challenge(category,duration,account);
    else
      raise exception using errcode='22023',message='Invalid roster action.';
    end if;
  end if;

  -- Do not let the party start with a player who has just entered a duel.
  update trivia_private.party_seats set seen='-infinity' where room_id=room and player_id=who;
  return result;
end;
$$;
revoke all on function trivia_private.party_social(text,text,uuid,uuid,text,bigint,text,int,text)
  from public,anon,authenticated,service_role;
grant execute on function trivia_private.party_social(text,text,uuid,uuid,text,bigint,text,int,text) to authenticated;

create function public.party_social(
  p_guild text,p_instance text,p_client uuid,p_step uuid,p_action text,p_seat bigint default null,
  p_category text default 'mixed',p_duration integer default 60,p_code text default null
) returns jsonb language sql security invoker set search_path=''
return trivia_private.party_social(p_guild,p_instance,p_client,p_step,p_action,p_seat,p_category,p_duration,p_code);
revoke all on function public.party_social(text,text,uuid,uuid,text,bigint,text,int,text)
  from public,anon,authenticated,service_role;
grant execute on function public.party_social(text,text,uuid,uuid,text,bigint,text,int,text) to authenticated;

-- Only the player can refresh their own short-lived session. Presence
-- never discloses a location, opponent, category or last-seen timestamp.
create table trivia_private.friend_presence (
  player_id uuid not null references public.profiles(id) on delete cascade,
  client_id uuid not null,
  seen_at timestamptz not null,
  primary key (player_id,client_id)
);
create index friend_presence_expiry on trivia_private.friend_presence(seen_at);
alter table trivia_private.friend_presence enable row level security;
revoke all on trivia_private.friend_presence from public,anon,authenticated,service_role;

create function trivia_private.update_presence(client uuid, visible boolean)
returns void language plpgsql security definer set search_path='' as $$
declare who uuid:=trivia_private.require_permanent_player();
begin
  if visible then
    insert into trivia_private.friend_presence(player_id,client_id,seen_at)
    values(who,client,statement_timestamp())
    on conflict (player_id,client_id) do update set seen_at=excluded.seen_at;
  else
    delete from trivia_private.friend_presence where player_id=who and client_id=client;
  end if;
end;
$$;
revoke all on function trivia_private.update_presence(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function trivia_private.update_presence(uuid,boolean) to authenticated;
create function public.update_friend_presence(p_client uuid,p_visible boolean)
returns void language sql security invoker set search_path=''
return trivia_private.update_presence(p_client,p_visible);
revoke all on function public.update_friend_presence(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.update_friend_presence(uuid,boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.get_social_dashboard()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_player_id uuid := trivia_private.require_permanent_player();
begin
  return jsonb_build_object(
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
        'friendship_id', f.id,
        'player_id', other.id,
        'display_name', other.display_name,
        'account_number', other.account_number,
        'friends_since', f.accepted_at,
        'presence_status', case
          when not exists (select 1 from trivia_private.friend_presence h
            where h.player_id=other.id and h.seen_at>statement_timestamp()-interval '60 seconds') then 'Offline'
          when exists (select 1 from trivia_private.party_seats s join trivia_private.party_rooms r on r.id=s.room_id
            where s.player_id=other.id and s.playing and s.seen>statement_timestamp()-interval '16 seconds'
              and r.phase not in ('lobby','final','climb_final'))
            or exists (select 1 from public.game_runs g where g.player_id=other.id
              and g.status='active' and g.ends_at>statement_timestamp())
            or exists (select 1 from public.duel_players dp join public.duel_matches dm on dm.id=dp.match_id
              where dp.player_id=other.id and (
                (dm.match_format='live' and dm.status in ('countdown','active') and dm.ends_at>statement_timestamp())
                or (dm.match_format='turn_based' and dm.status in ('host_turn','guest_turn')
                  and dp.round_status in ('countdown','active') and dp.round_ends_at>statement_timestamp())))
            or exists (select 1 from trivia_private.daily_server_attempts a where a.player_id=other.id
              and a.finished_at is null and a.opened_at>statement_timestamp()-interval '15 seconds')
          then 'In a game' else 'Online' end
      ) order by lower(other.display_name))
      from public.friendships f
      join public.profiles other
        on other.id = case
          when f.requester_id = v_player_id then f.addressee_id
          else f.requester_id
        end
      where f.status = 'accepted' and not trivia_private.blocked(v_player_id,other.id)
        and v_player_id in (f.requester_id, f.addressee_id)
    ), '[]'::jsonb),
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object(
        'friendship_id', f.id,
        'player_id', p.id,
        'display_name', p.display_name,
        'account_number', p.account_number,
        'created_at', f.created_at
      ) order by f.created_at desc)
      from public.friendships f
      join public.profiles p on p.id = f.requester_id
      where f.addressee_id = v_player_id and f.status = 'pending'
    ), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(jsonb_build_object(
        'friendship_id', f.id,
        'player_id', p.id,
        'display_name', p.display_name,
        'account_number', p.account_number,
        'created_at', f.created_at
      ) order by f.created_at desc)
      from public.friendships f
      join public.profiles p on p.id = f.addressee_id
      where f.requester_id = v_player_id and f.status = 'pending'
    ), '[]'::jsonb)
  );
end;
$function$;

create or replace function trivia_private.privacy_maintenance()
returns void language plpgsql security invoker set search_path = '' as $$
declare cutoff timestamptz := now()-interval '90 days';
begin
  delete from trivia_private.friend_presence where seen_at<=now()-interval '60 seconds';
  delete from trivia_private.daily_server_members where expires_at<=now()-interval '15 minutes';
  delete from trivia_private.player_reports where reviewed_at<cutoff;
  delete from auth.users u where u.id in (
    select a.id from auth.users a
    where a.is_anonymous and a.email is null
      and a.created_at >= (select enabled_at from trivia_private.retention_start)
      and greatest(a.created_at,a.updated_at,a.last_sign_in_at)<cutoff
      and not exists (select 1 from auth.sessions s where s.user_id=a.id and greatest(s.created_at,s.updated_at)>=cutoff)
      and not exists (select 1 from public.profiles p where p.id=a.id)
      and not exists (select 1 from public.discord_links d where d.user_id=a.id)
      and not exists (select 1 from trivia_private.player_reports r where r.reporter=a.id)
      and not exists (select 1 from trivia_private.account_requests r where r.player_id=a.id)
    order by a.created_at limit 100 for update skip locked
  ) and u.is_anonymous;
end;
$$;
