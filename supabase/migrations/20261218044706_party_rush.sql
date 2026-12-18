-- One ephemeral party per Discord server and Activity instance. Only a verified
-- linked player can join. No questions, player identifiers or votes are published.
create table trivia_private.party_rooms (
  id uuid primary key default gen_random_uuid(),
  guild_id text not null,
  instance_id text not null,
  unique (guild_id, instance_id),
  phase text not null default 'lobby' check (phase in ('lobby','pick','ready','question','reveal','standings','final')),
  step uuid not null default gen_random_uuid(),
  expires_at timestamptz,
  touched timestamptz not null default clock_timestamp(),
  qno smallint not null default 0 check (qno between 0 and 15),
  picker bigint,
  candidates jsonb,
  categories text[] not null default '{}',
  cards jsonb
);
create index party_rooms_idle on trivia_private.party_rooms(touched);

create table trivia_private.party_seats (
  room_id uuid references trivia_private.party_rooms on delete cascade,
  player_id uuid references public.discord_links(user_id) on delete cascade,
  primary key(room_id,player_id),
  seat bigint generated always as identity unique,
  connection uuid not null,
  joined timestamptz not null,
  seen timestamptz not null,
  ready boolean not null default true,
  playing boolean not null default false,
  score int not null default 0,
  hits smallint not null default 0,
  streak smallint not null default 0,
  best smallint not null default 0,
  quickest int,
  slowest int,
  wrong_ms int,
  prev_rank int,
  worst_rank int,
  movement int,
  choice smallint check (choice between 0 and 2),
  response_ms int check (response_ms between 0 and 15000),
  gain int not null default 0,
  first_hit boolean not null default false
);
create index party_seats_player on trivia_private.party_seats(player_id);
alter table trivia_private.party_rooms enable row level security;
alter table trivia_private.party_seats enable row level security;
revoke all on trivia_private.party_rooms, trivia_private.party_seats from public, anon, authenticated, service_role;

-- Picks rotate through the seats still online. A timeout chooses one of the
-- same three options. Each category is used at most once within a game.
create function trivia_private.party_pick(r trivia_private.party_rooms, t timestamptz)
returns trivia_private.party_rooms language plpgsql set search_path='' as $$
begin
  select s.seat into r.picker from trivia_private.party_seats s
    where s.room_id=r.id and s.playing and s.seen>t-interval '16 seconds'
    order by (s.seat>coalesce(r.picker,0)) desc, s.seat limit 1;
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

-- Score all seats together, once, after the answer window closes. No partial
-- scores or choices are visible while another player could still answer.
create function trivia_private.party_score(r trivia_private.party_rooms)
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
    gain=e.points, score=s.score+e.points, hits=s.hits+e.hit::int,
    first_hit=e.hit and e.ms=fastest,
    streak=case when e.hit then e.chain else 0 end,
    best=case when e.hit then greatest(s.best,e.chain) else s.best end,
    quickest=case when e.hit then least(s.quickest,e.ms) else s.quickest end,
    slowest=case when e.hit then greatest(s.slowest,e.ms) else s.slowest end,
    wrong_ms=case when not e.hit then least(s.wrong_ms,e.ms) else s.wrong_ms end
  from totals e where s.seat=e.seat;

  if r.qno%3=0 then
    with ranked as (
      select seat,rank() over(order by score desc)::int as pos from trivia_private.party_seats
      where room_id=r.id and playing
    )
    update trivia_private.party_seats s set movement=coalesce(s.prev_rank-x.pos,0),
      prev_rank=x.pos,worst_rank=greatest(s.worst_rank,x.pos)
    from ranked x where s.seat=x.seat;
  end if;
end;
$$;

-- Only the active prompt and the caller's selection leave the server before
-- reveal. A per-instance hash matches consenting players to local SDK avatars.
create function trivia_private.party_view(r trivia_private.party_rooms, who uuid, leader bigint, t timestamptz)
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
      rank() over (partition by s.playing order by s.score desc) as place
    from trivia_private.party_seats s
    where s.room_id=r.id and (s.playing or s.seen>t-interval '16 seconds')
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'seat',s.seat,'name',p.display_name,'level',coalesce(g.level,1),
    'handle',case when l.share_handle_since is not null then l.discord_handle end,
    'avatar_key',case when l.share_handle_since is not null or s.player_id=who then
      encode(sha256(convert_to(r.instance_id||':'||l.discord_user_id,'UTF8')),'hex') end,
    'online',s.online,'ready',s.ready,'playing',s.playing,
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
  )) order by s.playing desc,s.score desc,s.joined,s.seat)
  into roster from players s join public.profiles p on p.id=s.player_id
    join public.discord_links l on l.user_id=s.player_id
    left join public.player_global_progress g on g.player_id=s.player_id;
  return jsonb_build_object(
    'phase',r.phase,'step',r.step,'server_now',t,'deadline',r.expires_at,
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
revoke all on function trivia_private.party_pick(trivia_private.party_rooms,timestamptz),
  trivia_private.party_score(trivia_private.party_rooms),
  trivia_private.party_view(trivia_private.party_rooms,uuid,bigint,timestamptz)
  from public, anon, authenticated, service_role;

create function trivia_private.party_request(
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
begin
  if who is null or guild is null or guild !~ '^[0-9]{1,20}$' or not exists (
    select 1 from trivia_private.daily_server_members m
    join public.discord_links d on m.player_id=d.user_id
    where m.guild_id=guild and m.player_id=who and m.expires_at>t
  ) then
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
  if action='leave' then
    update trivia_private.party_seats set seen='-infinity'
      where room_id=r.id and player_id=who and connection=client;
    return jsonb_build_object('left',true);
  end if;
  if r.touched<t-interval '2 minutes' and r.phase<>'lobby' then
    r.phase:='lobby'; r.step:=gen_random_uuid(); r.expires_at:=null;
    r.qno:=0; r.cards:=null; r.categories:='{}'; r.picker:=null; r.candidates:=null;
    delete from trivia_private.party_seats where room_id=r.id;
    update trivia_private.party_rooms set phase=r.phase,step=r.step,expires_at=null,
      qno=0,cards=null,categories='{}',picker=null,candidates=null where id=r.id;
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
      delete from trivia_private.party_seats where room_id=r.id and seen<=cutoff;
      update trivia_private.party_seats set playing=ready,score=0,hits=0,streak=0,best=0,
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
      select jsonb_agg(d.card order by d.slot) into r.cards
        from trivia_private.draw_questions(array(select player_id from trivia_private.party_seats
          where room_id=r.id and playing),label_id,3) d;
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
    if t>=r.expires_at or not exists (select 1 from trivia_private.party_seats
        where room_id=r.id and playing and choice is null) then
      perform trivia_private.party_score(r);
      r.phase:='reveal'; r.expires_at:=t+interval '5 seconds';
    end if;

  elsif r.phase='reveal' and t>=r.expires_at then
    if r.qno=15 then
      r.phase:='final'; r.expires_at:=t+interval '30 seconds';
    else
      r.phase:='standings'; r.expires_at:=t+interval '6 seconds';
    end if;

  elsif r.phase='standings' and t>=r.expires_at then
    r.qno:=r.qno+1; r:=trivia_private.party_pick(r,t);
  elsif r.phase='final' and (t>=r.expires_at or (action='back' and mine.seat=leader)) then
    r.phase:='lobby'; r.qno:=0; r.cards:=null; r.categories:='{}'; r.picker:=null;
    r.expires_at:=null;
    delete from trivia_private.party_seats where room_id=r.id and seen<=cutoff;
    update trivia_private.party_seats set playing=false,score=0,hits=0,streak=0,choice=null,
      response_ms=null,first_hit=false,gain=0 where room_id=r.id;
    select s.seat into leader from trivia_private.party_seats s where s.room_id=r.id and s.seen>cutoff
      order by s.ready desc,s.joined,s.seat limit 1;
  end if;

  if prior<>r.phase then
    r.step:=gen_random_uuid();
    update trivia_private.party_rooms set phase=r.phase,step=r.step,touched=t,expires_at=r.expires_at,
      qno=r.qno,picker=r.picker,candidates=r.candidates,categories=r.categories,cards=r.cards where id=r.id;
  elsif r.touched<t-interval '10 seconds' then
    update trivia_private.party_rooms set touched=t where id=r.id;
  end if;
  return trivia_private.party_view(r,who,leader,clock_timestamp());
end;
$$;

-- A parsed SQL wrapper exposes just the authenticated operation. No schema
-- usage or underlying tables are granted to the web roles.
revoke all on function trivia_private.party_request(text,text,uuid,text,uuid,int)
  from public,anon,authenticated,service_role;
grant execute on function trivia_private.party_request(text,text,uuid,text,uuid,int) to authenticated;
create function public.party_rush(p_guild text,p_instance text,p_client uuid,
  p_action text default 'view',p_step uuid default null,p_pick int default null)
returns jsonb language sql security invoker set search_path=''
return trivia_private.party_request(p_guild,p_instance,p_client,p_action,p_step,p_pick);
revoke all on function public.party_rush(text,text,uuid,text,uuid,int) from public,anon,authenticated,service_role;
grant execute on function public.party_rush(text,text,uuid,text,uuid,int) to authenticated;

-- No permanent party history or extra credits in Solo / Duels.
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('clear-idle-activity-parties','17 * * * *',
      $cleanup$delete from trivia_private.party_rooms where touched < now()-interval '1 hour'$cleanup$);
  end if;
end;
$$;
