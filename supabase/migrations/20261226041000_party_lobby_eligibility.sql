-- QA02: The lobby and the roster freeze use the same membership and
-- presence predicate. Active games retain their existing membership grace.
-- A renewal can restore readiness, but never overbook the 16 playing places.
create function trivia_private.party_lobby_seats(room uuid, guild text, at_time timestamptz)
returns table(seat bigint, ready boolean) language sql stable set search_path='' as $$
  select s.seat, s.ready and row_number() over (order by s.ready desc,s.joined,s.seat)<=16
  from trivia_private.party_seats s
  join trivia_private.daily_server_members m on m.guild_id=guild and m.player_id=s.player_id
  where s.room_id=room and s.seen>at_time-interval '16 seconds' and m.expires_at>at_time
$$;

-- Capture the eligible roster, host, ready seats and ballot in one query.
-- Ties belong to the eligible ready host; an uncast host vote means Rush.
create function trivia_private.party_lobby_ballot(room uuid, guild text, at_time timestamptz)
returns table(eligible bigint[], ready_seats bigint[], votes int[], selected int)
language sql stable set search_path='' as $$
  with ballot as (
    select coalesce(array_agg(s.seat order by e.ready desc,s.joined,s.seat),'{}') as eligible,
      coalesce(array_agg(s.seat order by s.joined,s.seat) filter(where e.ready),'{}') as ready_seats,
      count(*) filter(where e.ready and s.mode_vote=0)::int as rush,
      count(*) filter(where e.ready and s.mode_vote=1)::int as climb,
      (array_agg(s.mode_vote order by s.joined,s.seat) filter(where e.ready))[1] as host_vote
    from trivia_private.party_lobby_seats(room,guild,at_time) e
    join trivia_private.party_seats s on s.seat=e.seat
  )
  select eligible,ready_seats,array[rush,climb],
    case when climb>rush then 1 when climb<rush then 0 else coalesce(host_vote,0) end
  from ballot
$$;

revoke all on function trivia_private.party_lobby_seats(uuid,text,timestamptz),
  trivia_private.party_lobby_ballot(uuid,text,timestamptz) from public, anon, authenticated, service_role;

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
    select s.*,case when r.phase='lobby' then e.seat is not null else s.seen>t-interval '16 seconds' end as online,
      case when r.phase='lobby' then coalesce(e.ready,false) else s.ready end as eligible_ready,
      rank() over (partition by s.playing order by s.rounds_won desc,s.score desc) as place
    from trivia_private.party_seats s
    left join trivia_private.party_lobby_seats(r.id,r.guild_id,t) e on r.phase='lobby' and e.seat=s.seat
    where s.room_id=r.id and (case when r.phase='lobby' then e.seat is not null or s.player_id=who
      else s.playing or s.seen>t-interval '16 seconds' end)
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'seat',s.seat,'name',p.display_name,'level',coalesce(g.level,1),
    'handle',case when l.share_handle_since is not null then l.discord_handle end,
    'avatar_key',case when l.share_handle_since is not null or s.player_id=who then
      encode(sha256(convert_to(r.instance_id||':'||l.discord_user_id,'UTF8')),'hex') end,
    'online',s.online,'left',s.seen='-infinity','ready',s.eligible_ready,'playing',s.playing,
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
    'mode',case when r.phase like 'climb_%' then 'climb' when r.phase<>'lobby' then 'rush' end,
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
       jsonb_build_object('prompt',card->'prompt','options',card->'options','difficulty',card->>'difficulty',
        'answer',case when shown then card->>'answer' end) end,
    'mine',case when r.phase='question' then self.choice end
  );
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
  eligible bigint[];
  ready_seats bigint[];
  selected int;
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
  select m.expires_at into verified_until from trivia_private.daily_server_members m
    join public.discord_links d on m.player_id=d.user_id
    where m.guild_id=guild and m.player_id=who;
  if verified_until is null then
    raise exception using errcode='PT403',message='Verify Discord server membership';
  end if;
  -- Recheck after locking. Expired grants cannot join a different game,
  -- claim a seat, reconnect after leaving, or carry over to the next lobby.
  if verified_until<=t and (action in ('join','start','restart','watch','play') or verified_until<=t-interval '15 minutes' or r.phase='lobby'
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
    and (case when r.phase='lobby' then s.seat in (select e.seat from trivia_private.party_lobby_seats(r.id,guild,t) e)
      else s.playing or s.seen>cutoff end) and s.player_id<>who
    and trivia_private.blocked(who,s.player_id)) then
    raise exception using errcode='PT423',message='This party is unavailable';
  end if;
  if action='join' then
    delete from trivia_private.party_seats where room_id=r.id and not playing and seen<=cutoff;
    insert into trivia_private.party_seats as old(room_id,player_id,connection,joined,seen,ready)
      select r.id,who,client,t,t,case when r.phase='lobby' then
        (select count(*)<16 from trivia_private.party_lobby_seats(r.id,guild,t) where ready)
        else count(*)<16 end from trivia_private.party_seats
      where room_id=r.id and (seen>cutoff or playing) and ready
    on conflict (room_id,player_id) do update set connection=client,
      rematch_step=case when old.connection=client and old.seen>cutoff then old.rematch_step end,
      joined=case when old.seen<=cutoff then t else old.joined end, seen=t
    returning * into mine;
  elsif mine.seen<t-interval '3 seconds' then
    -- A sleeping tab can wake after the last place has been claimed.
    if not mine.playing and mine.ready and mine.seen<=cutoff and
      (case when r.phase='lobby' then
        (select count(*) from trivia_private.party_lobby_seats(r.id,guild,t) where ready)
        else (select count(*) from trivia_private.party_seats where room_id=r.id and (seen>cutoff or playing) and ready) end)>=16 then
      mine.ready:=false;
    end if;
    update trivia_private.party_seats set seen=t,ready=mine.ready,
      rematch_step=case when seen>cutoff then rematch_step end,joined=case when seen<=cutoff then t else joined end
      where seat=mine.seat returning * into mine;
  end if;
  if r.phase='lobby' then
    select b.eligible[1] into leader from trivia_private.party_lobby_ballot(r.id,guild,t) b;
  else
    select s.seat into leader from trivia_private.party_seats s where s.room_id=r.id and s.seen>cutoff
      order by s.playing desc,s.ready desc,s.joined,s.seat limit 1;
  end if;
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
      if action='play' and not exists (select 1 from trivia_private.party_lobby_seats(r.id,guild,t) e where e.seat=mine.seat and e.ready) and
        (select count(*) from trivia_private.party_lobby_seats(r.id,guild,t) where ready)>=16 then
        raise exception using errcode='PT409',message='All 16 places are taken';
      end if;
      update trivia_private.party_seats set ready=action='play' where seat=mine.seat;
      select b.eligible[1] into leader from trivia_private.party_lobby_ballot(r.id,guild,t) b;
    elsif action in ('start','restart') then
      -- Recheck the ballot at the actual roster freeze, not just at the
      -- earlier route/view. A changed membership cannot change the mode silently.
      select b.eligible,b.ready_seats,b.selected into eligible,ready_seats,selected
        from trivia_private.party_lobby_ballot(r.id,guild,t) b;
      leader:=eligible[1];
      if action='start' and (mine.seat is distinct from leader or not (mine.seat=any(ready_seats))) then
        raise exception using errcode='PT409',message='Only the host can start';
      end if;
      if action='start' and pick is distinct from selected then
        raise exception using errcode='PT409',message='The selected mode changed';
      end if;
      delete from trivia_private.party_seats s where s.room_id=r.id and not (s.seat=any(eligible));
      update trivia_private.party_seats set ready=seat=any(ready_seats) where room_id=r.id;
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
      r.phase:='reveal'; r.expires_at:=t+interval '1 second';
    end if;

  elsif r.phase='reveal' and t>=r.expires_at then
    if r.rush_done or r.qno=15 then
      r.phase:='final'; r.expires_at:=t+interval '30 seconds';
    else
      r.phase:='standings'; r.expires_at:=t+interval '3 seconds';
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
    select b.eligible[1] into leader from trivia_private.party_lobby_ballot(r.id,guild,t) b;
  end if;

  if prior<>r.phase then
    r.step:=gen_random_uuid();
    update trivia_private.party_rooms set phase=r.phase,step=r.step,touched=t,expires_at=r.expires_at,
      game_started_at=r.game_started_at,climb=r.climb,pick_order=r.pick_order,rush_done=r.rush_done,
      qno=r.qno,picker=r.picker,candidates=r.candidates,categories=r.categories,cards=r.cards where id=r.id;
  elsif r.touched<t-interval '10 seconds' then
    update trivia_private.party_rooms set touched=t where id=r.id;
  end if;
  return trivia_private.party_view(r,who,leader,case when r.phase='lobby' then t else clock_timestamp() end);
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
  eligible bigint[];
  ready_seats bigint[];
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
      select b.eligible[1] into leader from trivia_private.party_lobby_ballot(r.id,guild,t) b;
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
      update trivia_private.party_seats set mode_vote=pick where room_id=r.id and seat=me
        and seat in (select e.seat from trivia_private.party_lobby_seats(r.id,guild,t) e where e.ready);
      if not found then raise exception using errcode='PT409',message='Join the game to vote'; end if;
    elsif action='watch' then
      update trivia_private.party_seats set mode_vote=null where room_id=r.id and seat=me;
    end if;
    -- The lobby projection and ballot share the same statement snapshot.
    select b.eligible,b.ready_seats,b.votes,b.selected,
      trivia_private.party_view(r,auth.uid(),b.eligible[1],t)
      into eligible,ready_seats,votes,selected,base
      from trivia_private.party_lobby_ballot(r.id,guild,t) b;
    leader:=eligible[1];
    select mode_vote into my_vote from trivia_private.party_seats
      where room_id=r.id and seat=me and seat=any(ready_seats);
    if action<>'start' then
      return base || trivia_private.party_solo_info(r,base)
        || jsonb_build_object('mode',case when selected=1 then 'climb' else 'rush' end,
        'votes',votes,'vote',my_vote,
        -- The last poll of a game can cross into the lobby during membership
        -- grace. That response must not include other players' session stats.
        'session',case when (base->>'membership_expires_at')::timestamptz>t
          then trivia_private.party_session(r.id,t) else '[]'::jsonb end,
        'next_picker',(select seat from trivia_private.party_seats
          where room_id=r.id and seat=any(ready_seats)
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
  leader:=(base->>'host')::bigint;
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
