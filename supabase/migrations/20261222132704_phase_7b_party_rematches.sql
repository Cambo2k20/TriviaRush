-- Phase 7B. Keep the turn queue and rematch requests on the existing private
-- seats. Removing a room removes both. A vote is valid for one final step only.
alter table trivia_private.party_seats
  add column last_category_at timestamptz,
  add column rematch_step uuid;

-- Use saved games rather than maintaining a second set of counters. Only
-- project seats on the current roster, never an account ID or past alias.
create function trivia_private.party_session(room uuid, t timestamptz)
returns jsonb language sql stable set search_path='' as $$
  with totals as (
    select s.seat, count(*) as games,
      count(*) filter (where p.place=1 and p.score>0) as wins,
      round(100.0 * sum(p.hits) / nullif(sum(g.questions),0)) as accuracy,
      max(p.best_streak) as best
    from trivia_private.party_games g
    join trivia_private.party_results p on p.game_id=g.id
    join trivia_private.party_seats s on s.room_id=g.room_id and s.player_id=p.player_id
    where g.room_id=room and g.mode='rush' and g.questions is not null
      and (s.playing or s.seen>t-interval '16 seconds')
    group by s.seat
  )
  select coalesce(jsonb_agg(to_jsonb(x) order by wins desc,accuracy desc,best desc,seat),'[]')
  from totals x;
$$;
revoke all on function trivia_private.party_session(uuid,timestamptz)
  from public,anon,authenticated,service_role;

-- Keep the original locked seat, clock and scoring path. Only party_route
-- may request a restart after counting all votes under the same room lock.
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
      -- Count both manual and timed-out turns once, when the deal succeeds.
      update trivia_private.party_seats set last_category_at=t where room_id=r.id and seat=r.picker;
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
begin
  if modern then action:=substr(action,4); end if;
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

    if not opted_in or total_count<2 or ready_count<>total_count or expected is distinct from r.step then
      return base || jsonb_build_object(
        'session',case when (base->>'membership_expires_at')::timestamptz>t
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
      return base || jsonb_build_object('mode',case when selected=1 then 'climb' else 'rush' end,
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
  if selected=0 then return base; end if;
  select * into strict r from trivia_private.party_rooms where guild_id=guild and instance_id=instance;
  r.cards:=trivia_private.climb_deck(r.id);
  if coalesce(jsonb_array_length(r.cards),0)<>15 then
    raise exception using errcode='PT409',message='Insufficient cards for The Climb';
  end if;
  r.climb:='{"used":[],"chance":false,"removed":[],"won":0,"safe":0}'::jsonb;
  r.phase:='climb_turn'; r.candidates:=null; r.expires_at:=clock_timestamp()+interval '45 seconds';
  update trivia_private.party_rooms set phase=r.phase,climb=r.climb,cards=r.cards,
    candidates=null,expires_at=r.expires_at where id=r.id;
  return trivia_private.climb_view(r,me,leader,clock_timestamp());
end;
$$;

-- Retain the existing public RPC and its grants. The internal restart
-- cannot be invoked directly by a client.
revoke all on function trivia_private.party_request(text,text,uuid,text,uuid,int)
  from public,anon,authenticated,service_role;
