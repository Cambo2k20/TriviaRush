-- Shorten the answer reveals in both Discord modes and the break between
-- Party Rush rounds. In-progress phases keep their existing deadlines.
-- Replacing these two functions preserves their existing access grants.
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

create or replace function trivia_private.climb_turn(r trivia_private.party_rooms,
  who bigint, leader bigint, action text, pick int, t timestamptz)
returns trivia_private.party_rooms language plpgsql set search_path='' as $$
declare
  s jsonb:=r.climb;
  cutoff timestamptz:=t-interval '16 seconds';
  team boolean;
  answer_index int;
  removed int;
  is_hit boolean;
  ending text;
  clear_votes boolean:=false;
  expired boolean:=t>=r.expires_at;
begin
  select playing into team from trivia_private.party_seats where room_id=r.id and seat=who;
  if r.phase='climb_turn' and not exists (
    select 1 from trivia_private.party_seats where room_id=r.id and seat=r.picker and playing and seen>cutoff
  ) then
    r.picker:=trivia_private.climb_captain(r.id,r.picker,t);
  end if;

  if r.phase='climb_final' then
    if not expired and not (action='back' and who=leader) then return r; end if;
    r.phase:='lobby'; r.qno:=0; r.picker:=null; r.cards:=null; r.climb:=null; r.expires_at:=null;
    r.step:=gen_random_uuid();
    delete from trivia_private.party_seats where room_id=r.id and seen<=cutoff;
    update trivia_private.party_seats set playing=false,choice=null,mode_vote=null
      where room_id=r.id;
    return r;
  elsif r.phase='climb_reveal' then
    if not expired then return r; end if;
    if s->>'result'='hit' then
      r.qno:=r.qno+1;
      r.picker:=trivia_private.climb_captain(r.id,r.picker,t);
      s:=(s-'result'-'chosen'-'missed'-'swapped') || '{"removed":[],"chance":false}'::jsonb;
      clear_votes:=true;
      r.phase:='climb_turn'; r.expires_at:=t+interval '45 seconds';
    else
      r.phase:='climb_final'; r.expires_at:=t+interval '30 seconds';
    end if;
  elsif r.phase='climb_turn' then
    if not expired and action not in ('suggest','lock','bank','fifty','chance','swap') then
      return r;
    end if;
    if not expired and (not team or (action<>'suggest' and who is distinct from r.picker)) then
      raise exception using errcode='PT409',message='Only the captain can decide';
    end if;
    if not expired and action='suggest' then
      if (s->'removed') @> to_jsonb(pick) then
        raise exception using errcode='PT409',message='That option was removed';
      end if;
      update trivia_private.party_seats set choice=pick where room_id=r.id and seat=who;
      return r;
    elsif not expired and action='bank' then
      if r.qno<=1 then raise exception using errcode='PT409',message='No points to bank'; end if;
      s:=s || '{"result":"bank"}'::jsonb;
      r.phase:='climb_final'; r.expires_at:=t+interval '30 seconds';
    elsif not expired and action in ('fifty','chance','swap') then
      if (s->'used') ? action then raise exception using errcode='PT409',message='Lifeline used'; end if;
      s:=jsonb_set(s,'{used}',(s->'used') || to_jsonb(action));
      case action
        when 'fifty' then
          if jsonb_array_length(s->'removed')>0 then
            raise exception using errcode='PT409',message='Already down to two';
          end if;
          select i into removed from generate_series(0,2) i
            where r.cards->(r.qno-1)->'options'->>i <> r.cards->(r.qno-1)->>'answer'
            order by random() limit 1;
          s:=jsonb_set(s,'{removed}',jsonb_build_array(removed));
          update trivia_private.party_seats set choice=null where room_id=r.id and choice=removed;
        when 'chance' then s:=s || '{"chance":true}'::jsonb;
        when 'swap' then
          r.cards:=jsonb_set(r.cards,array[(r.qno-1)::text],r.cards->(12+(r.qno-1)/4));
          s:=(s-'missed') || '{"swapped":true,"removed":[]}'::jsonb;
          r.expires_at:=t+interval '45 seconds'; clear_votes:=true;
      end case;
    else
      -- At zero, use the captain's current choice or the team's unique lead.
      -- No vote or a tie with no captain selection ends at the last checkpoint.
      select choice into answer_index from trivia_private.party_seats
        where room_id=r.id and seat=r.picker;
      if not expired and (answer_index is null or answer_index is distinct from pick) then
        raise exception using errcode='PT409',message='Select the answer before locking';
      end if;
      if expired and answer_index is null then
        with tally as (
          select choice,count(*) as votes from trivia_private.party_seats
          where room_id=r.id and playing and seen>cutoff and choice is not null group by choice
        )
        select case when count(*)=1 then min(choice) end into answer_index from tally
          where votes=(select max(votes) from tally);
      end if;
      is_hit:=coalesce(r.cards->(r.qno-1)->'options'->>answer_index=r.cards->(r.qno-1)->>'answer',false);
      if not is_hit and (s->>'chance')::boolean then
        s:=s || jsonb_build_object('chance',false,'missed',coalesce(answer_index,-1),
          'removed',case when answer_index is null then s->'removed'
            else (s->'removed') || jsonb_build_array(answer_index) end);
        clear_votes:=true; r.expires_at:=t+interval '30 seconds';
      else
        ending:=case when is_hit and r.qno=12 then 'summit' when is_hit then 'hit'
          when answer_index is null then 'timeout' else 'miss' end;
        s:=s || jsonb_build_object('result',ending,'chosen',answer_index,
          'won',case when is_hit then r.qno else (s->>'safe')::int end,
          'safe',case when is_hit and r.qno in (4,8) then r.qno else (s->>'safe')::int end);
        r.phase:='climb_reveal'; r.expires_at:=t+interval '2 seconds';
      end if;
    end if;
  end if;
  if clear_votes then
    update trivia_private.party_seats set choice=null where room_id=r.id;
  end if;
  r.step:=gen_random_uuid();
  r.climb:=s;
  return r;
end;
$$;
