alter table trivia_private.party_rooms drop constraint party_rooms_phase_check,
      add constraint party_rooms_phase_check check(phase in ('lobby','pick','ready','question','reveal','standings',
        'final','climb_turn','climb_reveal','climb_final','estimate_question','estimate_guesses','estimate_reveal','estimate_final'));
    alter table trivia_private.party_seats drop constraint party_seats_mode_vote_check,
      add constraint party_seats_mode_vote_check check(mode_vote in (0,1,2));
    alter table trivia_private.estimate_games drop constraint estimate_games_player_count_check,
 add check(player_count between 1 and 16),add check(player_count>1 or winner_count=0);
CREATE OR REPLACE FUNCTION trivia_private.estimate_ballot(room uuid, guild text, at_time timestamp with time zone)
 RETURNS TABLE(eligible bigint[], ready_seats bigint[], votes integer[], selected integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with ballot as (
    select coalesce(array_agg(s.seat order by e.ready desc,s.joined,s.seat),'{}') as eligible,
      coalesce(array_agg(s.seat order by s.joined,s.seat) filter(where e.ready),'{}') as ready_seats,
      array_agg(s.mode_vote::int order by s.joined,s.seat) filter(where e.ready) as choices
    from trivia_private.party_lobby_seats(room,guild,at_time) e
    join trivia_private.party_seats s on s.seat=e.seat
  ), tally as (
    select b.*, array(
      select coalesce(cardinality(array_positions(b.choices,i)),0) from generate_series(0,
        case when exists (
          select 1 from trivia_private.estimate_cards where card->>'status'='active' offset 4
        ) then 2 else 1 end) i order by i
    ) counts from ballot b
  )
  select eligible,ready_seats,counts,
    (select i-1 from generate_subscripts(counts,1) i
       order by counts[i] desc nulls last, (i-1=choices[1]) desc nulls last,
         (i=1) desc, array_position(choices,i-1),i limit 1)
  from tally
$function$
;
CREATE OR REPLACE FUNCTION trivia_private.estimate_start(r trivia_private.party_rooms, me bigint, again boolean)
 RETURNS trivia_private.party_rooms
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  t timestamptz;
  voters bigint[];
  present bigint[];
  choice int;
  consent boolean;
begin
  -- Lock order is always this room then the guild's short reservation lock.
  -- No other room is locked. Refresh membership after any wait and deck draw.
  perform pg_advisory_xact_lock(hashtextextended('give_or_take:'||r.guild_id,0));
  perform trivia_private.estimate_deal(r);
  t:=clock_timestamp();
  if again then
    select array_agg(s.seat order by s.joined,s.seat),
      bool_and(s.rematch_step is not distinct from r.step and coalesce(m.expires_at>t,false))
      into voters,consent
    from trivia_private.party_seats s
    left join trivia_private.daily_server_members m on m.guild_id=r.guild_id and m.player_id=s.player_id
    where s.room_id=r.id and s.playing and s.seat=any(r.pick_order) and s.seen>t-interval '16 seconds';
    if r.phase<>'estimate_final' or t>=r.expires_at or consent is not true or not me=any(voters) then
      raise exception using errcode='PT409',message='Rematch unavailable';
    end if;
    select array_agg(e.seat) into present from trivia_private.party_lobby_seats(r.id,r.guild_id,t) e;
  else
    select b.eligible,b.ready_seats,b.selected into present,voters,choice
      from trivia_private.estimate_ballot(r.id,r.guild_id,t) b;
    if r.phase<>'lobby' or me is distinct from voters[1] or choice is distinct from 2 then
      raise exception using errcode='PT409',message='Host or selected mode changed';
    end if;
  end if;
  if coalesce(cardinality(voters),0) not between 1 and 16
         or (again and (cardinality(r.pick_order)=1) is distinct from (cardinality(voters)=1)) then
    raise exception using errcode='PT409',message='The number of ready players changed';
  end if;
  delete from trivia_private.party_seats where room_id=r.id and not seat=any(present);
  update trivia_private.party_seats set playing=seat=any(voters),ready=seat=any(voters),
    rematch_step=null,mode_vote=null,round_score=0,rounds_won=0,won_round=false,
    score=0,hits=0,streak=0,choice=null,gain=0,first_hit=false,response_ms=null,
    prev_rank=null,movement=0
    where room_id=r.id;
  r.game_started_at:=t; r.pick_order:=voters; r.qno:=1;
  return trivia_private.estimate_open(r);
end;
$function$
;
CREATE OR REPLACE FUNCTION trivia_private.estimate_turn(r trivia_private.party_rooms, me bigint, leader bigint, action text, pick integer, t timestamp with time zone)
 RETURNS trivia_private.party_rooms
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  consent jsonb;
  all_locked boolean;
  next_phase text;
  duration interval;
  n int;
begin
  if r.phase='estimate_question' then
    if action='estimate' and t<r.expires_at then
      select trivia_private.estimate_ticks(q.card) into strict n
        from trivia_private.estimate_rounds q where q.room_id=r.id and q.number=r.qno;
      if pick is null or pick not between 0 and n then
        raise exception using errcode='22023',message='Invalid estimate';
      end if;
      if not me=any(r.pick_order) then
        raise exception using errcode='PT409',message='Spectators join next game';
      end if;
      update trivia_private.estimate_entries set tick=pick,accepted_at=t
        where room_id=r.id and number=r.qno and seat=me and tick is null;
    end if;
    select bool_and(e.tick is not null) into all_locked
      from trivia_private.party_seats s join trivia_private.estimate_entries e on e.seat=s.seat
      where e.room_id=r.id and e.number=r.qno and s.playing and s.seen>t-interval '16 seconds';
    if t>=r.expires_at or all_locked then
      next_phase:='estimate_guesses'; duration:=interval '2 seconds';
    end if;
  elsif r.phase='estimate_guesses' and t>=r.expires_at then
    perform trivia_private.estimate_release(r);
    next_phase:='estimate_reveal'; duration:=interval '6 seconds';
  elsif r.phase='estimate_reveal' and t>=r.expires_at then
    if r.qno=5 then
      next_phase:='estimate_final'; duration:=interval '30 seconds';
    elsif not exists (select from trivia_private.party_seats where room_id=r.id
        and playing and seen>t-interval '16 seconds') then
      -- Spectators cannot consume the rest of an abandoned deck.
      return trivia_private.estimate_lobby(r,t);
    else
      r.qno:=r.qno+1;
      return trivia_private.estimate_open(r);
    end if;
  elsif r.phase='estimate_final' then
    if t>=r.expires_at or (action='back' and me=leader) then
      return trivia_private.estimate_lobby(r,t);
    end if;
    if action in ('again','withdraw') then
      if action='again' and not exists (
        select from trivia_private.daily_server_members m where m.guild_id=r.guild_id
          and m.player_id=auth.uid() and m.expires_at>t
      ) then raise exception using errcode='PT403',message='Verify Discord server membership'; end if;
      update trivia_private.party_seats set rematch_step=case when action='again' then r.step end
        where room_id=r.id and seat=me and playing;
      if not found then
        raise exception using errcode='PT409',message='Spectators cannot request a rematch';
      end if;
    end if;
    consent:=trivia_private.estimate_rematch(r,me,t);
    if (consent->>'mine')::boolean and (consent->>'total')::int >= (case when cardinality(r.pick_order)=1 then 1 else 2 end)
      and consent->'ready'=consent->'total' then
      return trivia_private.estimate_start(r,me,true);
    end if;
  end if;
  if next_phase is not null then
    t:=clock_timestamp();
    update trivia_private.party_rooms set phase=next_phase,step=gen_random_uuid(),
      expires_at=t+duration,touched=t where id=r.id returning * into strict r;
  end if;
  return r;
end;
$function$
;
CREATE OR REPLACE FUNCTION trivia_private.estimate_leave(guild text, instance text, client uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  r trivia_private.party_rooms%rowtype;
  who bigint;
begin
  select p.* into r from trivia_private.party_rooms p where p.guild_id=guild
    and p.instance_id=instance and p.phase in ('estimate_question','estimate_guesses','estimate_reveal');
  if not found then return; end if;
  select s.seat into who from trivia_private.party_seats s where s.room_id=r.id
    and s.player_id=auth.uid() and s.connection=client and s.playing and s.seen='-infinity';
  if found then
    update trivia_private.estimate_entries set left_early=true
      where room_id=r.id and number=r.qno and seat=who and (r.qno<5 or grade is null);
    if cardinality(r.pick_order)=1 then
         perform trivia_private.estimate_lobby(r,clock_timestamp());
         return;
       end if;
       if r.phase='estimate_question' then
      perform trivia_private.estimate_turn(r,who,null,'view',null,clock_timestamp());
    end if;
  end if;
end;
$function$
;
CREATE OR REPLACE FUNCTION trivia_private.estimate_archive(r trivia_private.party_rooms, run uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  insert into trivia_private.estimate_games(run_id,room_id,guild_id,completed_at,
    player_count,winner_count,score_version,revisions)
    select run,r.id,r.guild_id,clock_timestamp(),cardinality(r.pick_order),
      (select count(*) from trivia_private.party_seats s where s.room_id=r.id and playing and cardinality(r.pick_order)>1 and s.score>0
        and s.score=(select max(score) from trivia_private.party_seats where room_id=r.id and playing)),
      1,jsonb_agg(jsonb_build_object('id',card->'id','revision',card->'revision',
        'category_id',card->'category_id','difficulty',card->'difficulty') order by number)
    from trivia_private.estimate_rounds where room_id=r.id;
  insert into trivia_private.estimate_results(run_id,position,player_id,submitted_count,
    exact_count,bullseye_count,closest_count,total_points,rank,won,left_early,grades)
    select run,row_number() over(order by s.seat),s.player_id,count(e.tick),
      count(*) filter(where (e.grade->>'exact')::boolean),
      count(*) filter(where (e.grade->>'bullseye')::boolean),
      count(*) filter(where (e.grade->>'closest')::boolean),
      s.score,rank() over(order by s.score desc),
      cardinality(r.pick_order)>1 and s.score>0 and s.score=max(s.score) over(),bool_or(e.left_early),
      jsonb_agg(jsonb_build_object('submitted',e.tick is not null,'points',e.grade->'points',
        'closest',e.grade->'closest','exact',e.grade->'exact','bullseye',e.grade->'bullseye')
        order by e.number)
    from trivia_private.party_seats s join trivia_private.estimate_entries e on e.seat=s.seat
    where s.room_id=r.id and s.playing group by s.seat,s.player_id,s.score;
end;
$function$
;
CREATE OR REPLACE FUNCTION trivia_private.estimate_final_fields(r trivia_private.party_rooms, run uuid, me bigint, t timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  winners jsonb;
  awards jsonb;
  review jsonb;
  session_stats jsonb;
begin
  select jsonb_agg(s.seat order by s.seat) into winners
    from trivia_private.estimate_results z join trivia_private.party_seats s on s.player_id=z.player_id
    where z.run_id=run and z.won and s.room_id=r.id and s.playing;
  with scores as (
    select s.seat,a.id,a.amount,max(a.amount) over(partition by a.id) as highest
    from trivia_private.estimate_results z join trivia_private.party_seats s on s.player_id=z.player_id
    cross join lateral (values ('closest_calls',z.closest_count),('bullseyes',z.bullseye_count)) a(id,amount)
    where z.run_id=run and s.room_id=r.id and s.playing
  ), best as (
    select id,amount,jsonb_agg(seat order by seat) as seats from scores
    where amount=highest and highest>0 group by id,amount
  )
  select jsonb_agg(jsonb_build_object('id',id,'seats',seats,'count',amount) order by id)
    into awards from best;

  select jsonb_agg(jsonb_build_object('number',q.number,'prompt',q.card->'prompt',
    'unit',q.card->'unit','answer',q.card->'answer','estimate',e.grade->'estimate',
    'points',e.grade->'points','source',trivia_private.estimate_source(q.card))
    || case when q.card ? 'count_label' then jsonb_build_object('count_label',q.card->'count_label')
            else '{}'::jsonb end order by q.number)
    into review
    from trivia_private.estimate_rounds q join trivia_private.estimate_entries e using(room_id,number)
    where q.room_id=r.id and e.seat=me;

  -- Grace lets a player finish. A fresh membership is required for session history.
  if exists (select from trivia_private.daily_server_members where guild_id=r.guild_id
        and player_id=auth.uid() and expires_at>t) then
    select jsonb_agg(to_jsonb(summary) order by summary.seat) into session_stats from (
      select s.seat,count(*) as games,count(*) filter(where z.won) as wins,
        round(avg(z.total_points),2) as average_score
      from trivia_private.estimate_games g join trivia_private.estimate_results z using(run_id)
      join trivia_private.party_seats s on s.player_id=z.player_id and s.room_id=g.room_id
      join trivia_private.daily_server_members m on m.guild_id=g.guild_id and m.player_id=s.player_id
      where g.player_count>1 and g.room_id=r.id and g.guild_id=r.guild_id and m.expires_at>t
        and (s.playing or s.seen>t-interval '16 seconds')
      group by s.seat
    ) summary;
  end if;
  return jsonb_build_object('winners',coalesce(winners,'[]'),'awards',coalesce(awards,'[]'),
    'review',coalesce(review,'[]'),'session',coalesce(session_stats,'[]'));
end;
$function$
;
CREATE OR REPLACE FUNCTION trivia_private.estimate_view(r trivia_private.party_rooms, me bigint, leader bigint, t timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  q trivia_private.estimate_rounds%rowtype;
  base jsonb;
  players jsonb;
  standings jsonb;
  payload jsonb;
  items jsonb;
  mine int;
  began timestamptz;
begin
  select * into strict q from trivia_private.estimate_rounds where room_id=r.id and number=r.qno;
  base:=trivia_private.party_view(r,auth.uid(),leader,t);
  if me is distinct from (base->>'me')::bigint or me is null then
    raise exception using errcode='PT410',message='Rejoin this party';
  end if;
  -- Keep the existing alias, avatar and membership policy. Remove MCQ fields.
  select jsonb_agg((p.item-array['round_score','rounds_won','won_round','hits','streak','fastest'])
      || jsonb_build_object('locked',r.phase='estimate_question' and e.tick is not null) order by p.ord)
    into players
    from jsonb_array_elements(base->'players') with ordinality p(item,ord)
    left join trivia_private.estimate_entries e on e.room_id=r.id and e.number=r.qno
      and e.seat=(p.item->>'seat')::bigint;
  select jsonb_agg(to_jsonb(board) order by board.rank,board.seat) into standings from (
    select s.seat,s.score,rank() over(order by s.score desc) as rank,
      case when r.phase in ('estimate_reveal','estimate_final') then s.movement else 0 end as movement
    from trivia_private.party_seats s where s.room_id=r.id and playing
  ) board;
  base:=(base-array['question','mine','category','categories','picker','best_of_three','invite'])
    || jsonb_build_object('mode','give_or_take','players',players,'solo',cardinality(r.pick_order)=1);
  began:=r.expires_at-case r.phase
    when 'estimate_question' then interval '20 seconds'
    when 'estimate_guesses' then interval '2 seconds'
    when 'estimate_reveal' then interval '6 seconds'
    when 'estimate_final' then interval '30 seconds' end;
  payload:=jsonb_build_object('run_id',q.run_id,'round_token',q.token,
    'phase_started_at',began,'standings',standings);
  if r.phase<>'estimate_final' then
    payload:=payload||jsonb_build_object('question',trivia_private.estimate_prompt(q));
  end if;

  case r.phase
  when 'estimate_question' then
    select e.tick into mine from trivia_private.estimate_entries e
      where e.room_id=r.id and e.number=r.qno and e.seat=me;
    payload:=payload||jsonb_build_object('mine',trivia_private.estimate_value(q.card,mine),
      'can_lock',found and mine is null and t<r.expires_at);
  when 'estimate_guesses' then
    select jsonb_agg(jsonb_build_object('seat',e.seat,'estimate',trivia_private.estimate_value(q.card,e.tick))
      order by e.seat) into items from trivia_private.estimate_entries e
      where e.room_id=r.id and e.number=r.qno;
    payload:=payload||jsonb_build_object('guesses',items);
  when 'estimate_reveal' then
    select jsonb_agg(e.grade order by e.seat) into items from trivia_private.estimate_entries e
      where e.room_id=r.id and e.number=r.qno;
    payload:=payload||jsonb_build_object('answer',q.card->'answer','grades',items,
      'source',trivia_private.estimate_source(q.card),'explanation',q.card->'explanation');
  when 'estimate_final' then
    payload:=payload||trivia_private.estimate_final_fields(r,q.run_id,me,t);
    base:=base||jsonb_build_object('rematch',trivia_private.estimate_rematch(r,me,t));
  end case;
  return base||jsonb_build_object('estimation',payload);
end;
$function$
;
CREATE OR REPLACE FUNCTION trivia_private.party_lobby_ballot(room uuid, guild text, at_time timestamp with time zone)
 RETURNS TABLE(eligible bigint[], ready_seats bigint[], votes integer[], selected integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
      select * from trivia_private.estimate_ballot(room,guild,at_time)
    $function$
;
CREATE OR REPLACE FUNCTION trivia_private.party_route(guild text, instance text, client uuid, action text, expected uuid, pick integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      'mode','suggest','lock','bank','fifty','chance','swap','again','withdraw','estimate')
    or (not modern and (action in ('again','withdraw','estimate') or (action='mode' and pick=2)))
    or (action in ('suggest','lock') and (pick is null or pick not between 0 and 2))
    or (action='mode' and (pick is null or pick not in (0,1,2))) then
    raise exception using errcode='22023',message='Invalid party action';
  end if;
  -- The existing authenticated path verifies membership, blocks, seat and
  -- connection. It also takes the room lock before we count the ballots.
  base:=trivia_private.party_request(guild,instance,client,
    case when action in ('join','leave','play','watch','pick','answer','back') then action else 'view' end,
    expected,pick);
  if action='leave' then
    perform trivia_private.estimate_leave(guild,instance,client);
    return base;
  end if;
  select * into strict r from trivia_private.party_rooms where guild_id=guild and instance_id=instance;
  t:=clock_timestamp();
  me:=(base->>'me')::bigint;
  leader:=(base->>'host')::bigint;
  old_step:=r.step; old_picker:=r.picker;
  if expected is distinct from r.step then action:='view'; end if;
  if r.phase in ('estimate_question','estimate_guesses','estimate_reveal','estimate_final') then
    if not modern then
      raise exception using errcode='PT410',message='Reopen Trivia Rush to play Give or Take';
    end if;
    -- A stale view may advance a due deadline, never consent to a fresh game.
    if expected is distinct from r.step and r.phase='estimate_final' and t<r.expires_at then
      return trivia_private.estimate_view(r,me,leader,t);
    end if;
    r:=trivia_private.estimate_turn(r,me,leader,action,pick,t);
    if r.phase<>'lobby' then
      return trivia_private.estimate_view(r,me,leader,clock_timestamp());
    end if;
    action:='view';
  end if;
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
      if pick=2 and not exists (select from trivia_private.estimate_ballot(r.id,guild,t) b
          where cardinality(b.votes)=3) then
        raise exception using errcode='PT409',message='Give or Take unavailable';
      end if;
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
        || jsonb_build_object('mode',case selected when 2 then 'give_or_take' when 1 then 'climb' else 'rush' end,
        'votes',votes,'vote',case when my_vote<cardinality(votes) then my_vote end,
        -- The last poll of a game can cross into the lobby during membership
        -- grace. That response must not include other players' session stats.
        'session',case when (base->>'membership_expires_at')::timestamptz>t
          then trivia_private.party_session(r.id,t) else '[]'::jsonb end,
        'next_picker',(select seat from trivia_private.party_seats
          where room_id=r.id and seat=any(ready_seats)
          order by last_category_at nulls first,joined,seat limit 1));
    end if;
    if (modern and pick is distinct from selected) or (not modern and selected<>0) then
      raise exception using errcode='PT409',message='The selected mode changed';
    end if;
  else
    return base;
  end if;

  if selected=2 then
    if initiating not in ('solo','start') then raise exception using errcode='PT409',message='Return to the lobby'; end if;
    r:=trivia_private.estimate_start(r,me,false);
       if (initiating='solo') is distinct from (cardinality(r.pick_order)=1) then
         raise exception using errcode='PT409',message='Party changed. Check who is ready.';
       end if;
    return trivia_private.estimate_view(r,me,leader,clock_timestamp());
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
$function$
;
