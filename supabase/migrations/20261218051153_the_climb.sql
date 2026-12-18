-- Co-op games share Party Rush admission, presence, cleanup and the per-room lock.
-- Existing games and clients keep their original steps, decks, deadlines and scores.
alter table trivia_private.party_rooms
  add column climb jsonb,
  drop constraint party_rooms_phase_check,
  add constraint party_rooms_phase_check check (phase in
    ('lobby','pick','ready','question','reveal','standings','final',
     'climb_turn','climb_poll','climb_reveal','climb_final'));
alter table trivia_private.party_seats
  add column mode_vote smallint check (mode_vote in (0,1)),
  add column poll_vote smallint check (poll_vote between 0 and 2);

-- Four questions in each difficulty tier and one spare per tier. Keep the
-- shared order, the spares and the keys private. Prefer unseen cards.
create function trivia_private.climb_deck(room uuid)
returns jsonb language sql volatile set search_path='' as $$
  with team as (
    select player_id from trivia_private.party_seats where room_id=room and playing
  ), history as (
    select a.question_id from public.game_runs g join public.game_run_answers a on a.run_id=g.id
      where g.player_id in (select player_id from team)
    union
    select a.question_id from public.duel_answers a where a.player_id in (select player_id from team)
  ), pool as (
    select distinct on (lower(btrim(q.question_text))) q.id,q.question_text,q.answers,q.correct_index,
      c.label, array_position(array['easy','medium','hard'],lower(q.difficulty)) as tier,
      h.question_id is not null as seen
    from public.trivia_questions q join public.question_categories c on c.id=q.category_id
    left join history h on h.question_id=q.id
    where q.is_active and c.is_active and lower(q.difficulty) in ('easy','medium','hard')
    order by lower(btrim(q.question_text)), q.id
  ), ranked as (
    select *, row_number() over (partition by tier order by seen,random()) as num from pool
  )
  select jsonb_agg(jsonb_build_object('category',label,'prompt',question_text,
    'options',(select jsonb_agg(item order by random()) from jsonb_array_elements(answers) e(item)),
    'answer',answers->>correct_index) order by num=5,tier,num)
  from ranked where num<=5;
$$;

create function trivia_private.climb_captain(room uuid, previous bigint, t timestamptz)
returns bigint language sql stable set search_path='' as $$
  select seat from trivia_private.party_seats
    where room_id=room and playing and seen>t-interval '16 seconds'
    order by (seat>coalesce(previous,0)) desc,seat limit 1;
$$;

-- A change of turn, a lifeline or a reveal gets a fresh step. Suggestions
-- stay editable until lock-in. A repeated request cannot lock the next card.
create function trivia_private.climb_turn(r trivia_private.party_rooms,
  who bigint, leader bigint, action text, pick int, t timestamptz)
returns trivia_private.party_rooms language plpgsql set search_path='' as $$
declare
  s jsonb:=r.climb;
  cutoff timestamptz:=t-interval '16 seconds';
  team boolean;
  answer_index int;
  counts int[];
  removed int;
  is_hit boolean;
  ending text;
  clear_votes boolean:=false;
  expired boolean:=t>=r.expires_at;
begin
  select playing into team from trivia_private.party_seats where room_id=r.id and seat=who;
  if r.phase in ('climb_turn','climb_poll') and not exists (
    select 1 from trivia_private.party_seats where room_id=r.id and seat=r.picker and playing and seen>cutoff
  ) then
    r.picker:=trivia_private.climb_captain(r.id,r.picker,t);
  end if;

  if r.phase='climb_final' then
    if not expired and not (action='back' and who=leader) then return r; end if;
    r.phase:='lobby'; r.qno:=0; r.picker:=null; r.cards:=null; r.climb:=null; r.expires_at:=null;
    r.step:=gen_random_uuid();
    delete from trivia_private.party_seats where room_id=r.id and seen<=cutoff;
    update trivia_private.party_seats set playing=false,choice=null,poll_vote=null,mode_vote=null
      where room_id=r.id;
    return r;
  elsif r.phase='climb_reveal' then
    if not expired then return r; end if;
    if s->>'result'='hit' then
      r.qno:=r.qno+1;
      r.picker:=trivia_private.climb_captain(r.id,r.picker,t);
      s:=(s-'result'-'chosen'-'missed'-'poll'-'swapped') || '{"removed":[],"chance":false}'::jsonb;
      clear_votes:=true;
      r.phase:='climb_turn'; r.expires_at:=t+interval '45 seconds';
    else
      r.phase:='climb_final'; r.expires_at:=t+interval '30 seconds';
    end if;
  elsif r.phase='climb_poll' then
    if action='poll' and not expired then
      if who=r.picker or (s->'removed') @> to_jsonb(pick) then
        raise exception using errcode='PT409',message='Vote unavailable';
      end if;
      update trivia_private.party_seats set poll_vote=pick
        where room_id=r.id and seat=who and poll_vote is null;
    end if;
    if not expired and exists (select 1 from trivia_private.party_seats
      where room_id=r.id and seat is distinct from r.picker and seen>cutoff and poll_vote is null)
      then return r; end if;
    select array[count(*) filter(where poll_vote=0),count(*) filter(where poll_vote=1),
        count(*) filter(where poll_vote=2)] into counts
      from trivia_private.party_seats where room_id=r.id and seat is distinct from r.picker;
    r.expires_at:=t+make_interval(secs=>greatest(8,(s->>'remaining')::int));
    s:=(s-'remaining') || jsonb_build_object('poll',counts);
    r.phase:='climb_turn';
  elsif r.phase='climb_turn' then
    if not expired and action not in ('suggest','lock','bank','fifty','ask','chance','swap') then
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
    elsif not expired and action in ('fifty','ask','chance','swap') then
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
        when 'ask' then
          s:=s || jsonb_build_object('remaining',ceil(extract(epoch from (r.expires_at-t)))::int);
          update trivia_private.party_seats set poll_vote=null where room_id=r.id;
          r.phase:='climb_poll'; r.expires_at:=t+interval '12 seconds';
        when 'chance' then s:=s || '{"chance":true}'::jsonb;
        when 'swap' then
          r.cards:=jsonb_set(r.cards,array[(r.qno-1)::text],r.cards->(12+(r.qno-1)/4));
          s:=(s-'missed'-'poll') || '{"swapped":true,"removed":[]}'::jsonb;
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
        r.phase:='climb_reveal'; r.expires_at:=t+interval '5 seconds';
      end if;
    end if;
  end if;
  if clear_votes then
    update trivia_private.party_seats set choice=null,poll_vote=null where room_id=r.id;
  end if;
  r.step:=gen_random_uuid();
  r.climb:=s;
  return r;
end;
$$;

-- Construct the public projection explicitly. No future cards, spare questions,
-- pending answer key or individual Ask the Server ballots leave the database.
create function trivia_private.climb_view(r trivia_private.party_rooms, me bigint, leader bigint, t timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  ladder int[]:=array[10,20,50,100,250,500,1000,2000,5000,10000,50000,100000];
  s jsonb:=r.climb;
  card jsonb:=r.cards->(r.qno-1);
  suggestions jsonb;
  ballots int;
  voted int;
  phase_name text:=case r.phase when 'climb_turn' then 'question' when 'climb_poll' then 'poll'
    when 'climb_reveal' then 'reveal' else 'final' end;
begin
  select coalesce(jsonb_object_agg(seat,choice) filter(where playing and choice is not null),'{}'),
    count(poll_vote) filter(where seat is distinct from r.picker),max(poll_vote) filter(where seat=me)
    into suggestions,ballots,voted from trivia_private.party_seats where room_id=r.id;
  return trivia_private.party_view(r,auth.uid(),leader,t) || jsonb_build_object(
    'mode','climb','phase',phase_name,'picker',r.picker,'category',card->>'category',
    'mine',suggestions->(me::text),
    'question',case when phase_name<>'final' then jsonb_build_object(
      'prompt',card->>'prompt','options',card->'options',
      'answer',case when phase_name='reveal' then card->>'answer' end) end,
    'climb',jsonb_build_object(
      'ladder',ladder,'checkpoints',array[4,8],'target',ladder[r.qno],
      'points',coalesce(ladder[(s->>'won')::int],0),'safe',coalesce(ladder[(s->>'safe')::int],0),
      'used',s->'used','chance',s->'chance','removed',s->'removed','missed',s->'missed',
      'swapped',s->'swapped','suggestions',suggestions,'poll',s->'poll',
      'voted',voted,'ballots',ballots,'result',s->'result','chosen',s->'chosen'));
end;
$$;

create function trivia_private.party_route(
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
begin
  if modern then action:=substr(action,4); end if;
  if action is null or action not in ('join','view','leave','play','watch','start','pick','answer','back',
      'mode','suggest','lock','bank','fifty','ask','chance','swap','poll')
    or (action in ('suggest','lock','poll') and (pick is null or pick not between 0 and 2))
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
  if r.phase in ('climb_turn','climb_poll','climb_reveal','climb_final') then
    if not modern then
      raise exception using errcode='PT410',message='Reopen Trivia Rush to play The Climb';
    end if;
    r:=trivia_private.climb_turn(r,me,leader,action,pick,t);
    if old_step is distinct from r.step or old_picker is distinct from r.picker then
      update trivia_private.party_rooms set phase=r.phase,qno=r.qno,picker=r.picker,
        cards=r.cards,step=r.step,expires_at=r.expires_at,climb=r.climb,touched=t where id=r.id;
    end if;
    if r.phase<>'lobby' then return trivia_private.climb_view(r,me,leader,clock_timestamp()); end if;
    -- A final-screen request can return the whole room to the lobby.
    select seat into leader from trivia_private.party_seats where room_id=r.id and seen>t-interval '16 seconds'
      order by ready desc,joined,seat limit 1;
    base:=trivia_private.party_view(r,auth.uid(),leader,t);
    action:='view';
  end if;
  if r.phase<>'lobby' then return base; end if;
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
      'votes',votes,'vote',my_vote);
  end if;
  if (modern and pick is distinct from selected) or (not modern and selected=1) then
    raise exception using errcode='PT409',message='The selected mode changed';
  end if;

  -- Both modes use the existing host check, atomic 2–16 seat freeze, score
  -- reset and first picker. No Rush questions are dealt until a category pick.
  base:=trivia_private.party_request(guild,instance,client,'start',expected,null);
  if base->>'phase'<>'pick' then return base; end if;
  update trivia_private.party_seats set mode_vote=null,poll_vote=null where room_id=r.id;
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

revoke all on function trivia_private.climb_deck(uuid),
  trivia_private.climb_captain(uuid,bigint,timestamptz),
  trivia_private.climb_turn(trivia_private.party_rooms,bigint,bigint,text,int,timestamptz),
  trivia_private.climb_view(trivia_private.party_rooms,bigint,bigint,timestamptz),
  trivia_private.party_route(text,text,uuid,text,uuid,int),
  trivia_private.party_request(text,text,uuid,text,uuid,int)
  from public,anon,authenticated,service_role;
grant execute on function trivia_private.party_route(text,text,uuid,text,uuid,int) to authenticated;
create or replace function public.party_rush(p_guild text,p_instance text,p_client uuid,
  p_action text default 'view',p_step uuid default null,p_pick int default null)
returns jsonb language sql security invoker set search_path=''
return trivia_private.party_route(p_guild,p_instance,p_client,p_action,p_step,p_pick);
revoke all on function public.party_rush(text,text,uuid,text,uuid,int) from public,anon,authenticated,service_role;
grant execute on function public.party_rush(text,text,uuid,text,uuid,int) to authenticated;
