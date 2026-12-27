-- Private Give or Take engine. These functions have no direct client grants.
-- The integration owner supplies the shared party_route / ballot hooks.
-- All mutations run under party_request's existing room lock.

create function trivia_private.estimate_ballot(room uuid, guild text, at_time timestamptz)
returns table(eligible bigint[], ready_seats bigint[], votes int[], selected int)
language sql stable set search_path='' as $$
  with ballot as (
    select coalesce(array_agg(s.seat order by e.ready desc,s.joined,s.seat),'{}') as eligible,
      coalesce(array_agg(s.seat order by s.joined,s.seat) filter(where e.ready),'{}') as ready_seats,
      array_agg(s.mode_vote::int order by s.joined,s.seat) filter(where e.ready) as choices
    from trivia_private.party_lobby_seats(room,guild,at_time) e
    join trivia_private.party_seats s on s.seat=e.seat
  ), tally as (
    select b.*, array(
      select coalesce(cardinality(array_positions(b.choices,i)),0) from generate_series(0,
        case when cardinality(b.ready_seats)>=2 and exists (
          select 1 from trivia_private.estimate_cards where card->>'status'='active' offset 4
        ) then 2 else 1 end) i order by i
    ) counts from ballot b
  )
  select eligible,ready_seats,counts,
    (select i-1 from generate_subscripts(counts,1) i
       order by counts[i] desc nulls last, (i-1=choices[1]) desc nulls last,
         (i=1) desc, array_position(choices,i-1),i limit 1)
  from tally
$$;

create function trivia_private.estimate_deal(r trivia_private.party_rooms)
returns void language plpgsql set search_path='' as $$
declare
  run uuid:=gen_random_uuid();
  next_card jsonb;
  facts text[]:=array[]::text[];
  categories text[]:=array[]::text[];
  -- Favour a gentle opener and vary the rest without making repeats mandatory.
  levels text[]:=array['easy','medium','hard','medium','easy'];
begin
  delete from trivia_private.estimate_rounds where room_id=r.id;
  for n in 1..5 loop
    select c.card into next_card
      from trivia_private.estimate_cards c
      left join trivia_private.estimate_seen h on h.guild_id=r.guild_id and h.fact_key=c.fact_key
      where c.card->>'status'='active' and not c.fact_key=any(facts)
        and not exists (
          select from trivia_private.estimate_rounds other
          join trivia_private.party_rooms owner on owner.id=other.room_id
          where owner.guild_id=r.guild_id and owner.id<>r.id
            and owner.phase in ('estimate_question','estimate_guesses','estimate_reveal')
            and owner.touched>clock_timestamp()-interval '2 minutes'
            and other.card->>'fact_key'=c.fact_key
        )
      order by h.shown_at nulls first, c.category_id=any(categories),
        c.card->>'difficulty'<>levels[n], random()
      limit 1;
    if next_card is null then
      raise exception using errcode='PT409',message='Five distinct estimates are unavailable';
    end if;
    facts:=array_append(facts,next_card->>'fact_key');
    categories:=array_append(categories,next_card->>'category_id');
    insert into trivia_private.estimate_rounds(room_id,number,run_id,card,start_tick)
      values (r.id,n,run,next_card,trivia_private.estimate_start_tick(next_card));
  end loop;
end;
$$;

create function trivia_private.estimate_open(r trivia_private.party_rooms)
returns trivia_private.party_rooms language plpgsql set search_path='' as $$
declare
  fact text;
  t timestamptz:=clock_timestamp();
begin
  update trivia_private.estimate_rounds set opened_at=t
    where room_id=r.id and number=r.qno and opened_at is null
    returning card->>'fact_key' into strict fact;
  insert into trivia_private.estimate_seen(guild_id,fact_key,shown_at)
    values(r.guild_id,fact,t)
    on conflict (guild_id,fact_key) do update set shown_at=greatest(estimate_seen.shown_at,excluded.shown_at);
  insert into trivia_private.estimate_entries(room_id,number,seat)
    select r.id,r.qno,seat from trivia_private.party_seats
    where room_id=r.id and playing and seat=any(r.pick_order);
  update trivia_private.party_rooms set phase='estimate_question',step=gen_random_uuid(),
    expires_at=t+interval '20 seconds',touched=t,qno=r.qno,
    game_started_at=r.game_started_at,pick_order=r.pick_order,picker=null,
    candidates=null,cards=null,categories='{}',climb=null,rush_done=false,
    wallet_run_id=null,wallet_version=null,achievement_version=null
    where id=r.id returning * into strict r;
  return r;
end;
$$;

create function trivia_private.estimate_start(r trivia_private.party_rooms, me bigint, again boolean)
returns trivia_private.party_rooms language plpgsql set search_path='' as $$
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
  if coalesce(cardinality(voters),0) not between 2 and 16 then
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
$$;

-- Settle once at the fifth answer even if nobody opens the final view.
create function trivia_private.estimate_archive(r trivia_private.party_rooms, run uuid)
returns void language plpgsql set search_path='' as $$
begin
  insert into trivia_private.estimate_games(run_id,room_id,guild_id,completed_at,
    player_count,winner_count,score_version,revisions)
    select run,r.id,r.guild_id,clock_timestamp(),cardinality(r.pick_order),
      (select count(*) from trivia_private.party_seats s where s.room_id=r.id and playing and s.score>0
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
      s.score>0 and s.score=max(s.score) over(),bool_or(e.left_early),
      jsonb_agg(jsonb_build_object('submitted',e.tick is not null,'points',e.grade->'points',
        'closest',e.grade->'closest','exact',e.grade->'exact','bullseye',e.grade->'bullseye')
        order by e.number)
    from trivia_private.party_seats s join trivia_private.estimate_entries e on e.seat=s.seat
    where s.room_id=r.id and s.playing group by s.seat,s.player_id,s.score;
end;
$$;

create function trivia_private.estimate_release(r trivia_private.party_rooms)
returns void language plpgsql set search_path='' as $$
declare
  q trivia_private.estimate_rounds%rowtype;
begin
  update trivia_private.estimate_rounds set released_at=clock_timestamp()
    where room_id=r.id and number=r.qno and released_at is null returning * into strict q;

  with marks as materialized (
    select e.seat,g.*,count(e.tick) over() as attempts
    from trivia_private.estimate_entries e
    cross join lateral trivia_private.estimate_grade(q.card,e.tick) g
    where e.room_id=r.id and e.number=r.qno
  )
  update trivia_private.estimate_entries e set grade=jsonb_build_object(
    'seat',m.seat,'estimate',m.estimate,'delta',m.delta,'distance',m.distance,
    'points',m.points,'exact',m.exact,'bullseye',m.bullseye,
    'closest',m.num is not null and m.attempts>=2 and not exists (
      select from marks b where b.num*m.den<m.num*b.den
    ))
  from marks m where e.room_id=r.id and e.number=r.qno and e.seat=m.seat;

  with totals as (
    select s.seat,s.score+(e.grade->>'points')::int as total,
      rank() over(order by s.score desc) as prior
    from trivia_private.party_seats s join trivia_private.estimate_entries e on e.seat=s.seat
    where e.room_id=r.id and e.number=r.qno and s.playing
  ), places as (
    select *,prior-rank() over(order by total desc) as movement from totals
  )
  update trivia_private.party_seats s set score=p.total,movement=p.movement
    from places p where s.seat=p.seat;
  if r.qno=5 then perform trivia_private.estimate_archive(r,q.run_id); end if;
end;
$$;

create function trivia_private.estimate_rematch(r trivia_private.party_rooms, me bigint, t timestamptz)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('total',count(*),'ready',count(*) filter(where agreed),
    'mine',coalesce(bool_or(seat=me and agreed),false))
  from (
    select s.seat,s.rematch_step=r.step and m.expires_at>t as agreed
    from trivia_private.party_seats s
    left join trivia_private.daily_server_members m on m.guild_id=r.guild_id and m.player_id=s.player_id
    where s.room_id=r.id and s.playing and s.seat=any(r.pick_order)
      and s.seen>t-interval '16 seconds'
  ) live
$$;

create function trivia_private.estimate_lobby(r trivia_private.party_rooms, t timestamptz)
returns trivia_private.party_rooms language plpgsql set search_path='' as $$
begin
  delete from trivia_private.estimate_rounds where room_id=r.id;
  delete from trivia_private.party_seats where room_id=r.id and seen<=t-interval '16 seconds';
  update trivia_private.party_seats set playing=false,score=0,movement=null,rematch_step=null
    where room_id=r.id;
  update trivia_private.party_rooms set phase='lobby',step=gen_random_uuid(),touched=t,
    game_started_at=null,expires_at=null,qno=0,pick_order=null
    where id=r.id returning * into strict r;
  return r;
end;
$$;
-- Called after authentication, presence refresh and stale-step filtering.
-- Never backdate a newly released phase when a deadline poll arrives late.
create function trivia_private.estimate_turn(r trivia_private.party_rooms, me bigint, leader bigint,
  action text, pick int, t timestamptz)
returns trivia_private.party_rooms language plpgsql set search_path='' as $$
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
    if (consent->>'mine')::boolean and (consent->>'total')::int>=2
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
$$;

-- An explicit leave is already validated by party_request. A superseded
-- connection's leave must not mark the replacement player's entry.
create function trivia_private.estimate_leave(guild text, instance text, client uuid)
returns void language plpgsql set search_path='' as $$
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
    if r.phase='estimate_question' then
      perform trivia_private.estimate_turn(r,who,null,'view',null,clock_timestamp());
    end if;
  end if;
end;
$$;

-- Use allowlists for every projection. In particular, never subtract a list
-- of known private properties from an editorial record and send the rest.
create function trivia_private.estimate_prompt(q trivia_private.estimate_rounds)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_strip_nulls(jsonb_build_object('prompt',q.card->'prompt',
    'category_id',q.card->'category_id','unit',q.card->'unit','count_label',q.card->'count_label',
    'scale',q.card->'scale','precision',q.card->'precision','min',q.card->'min',
    'max',q.card->'max','step',q.card->'step','start_tick',q.start_tick))
$$;

create function trivia_private.estimate_source(c jsonb)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_build_object('title',c->'source'->'title','url',c->'source'->'url')
$$;

create function trivia_private.estimate_final_fields(r trivia_private.party_rooms, run uuid, me bigint,
  t timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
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
      where g.room_id=r.id and g.guild_id=r.guild_id and m.expires_at>t
        and (s.playing or s.seen>t-interval '16 seconds')
      group by s.seat
    ) summary;
  end if;
  return jsonb_build_object('winners',coalesce(winners,'[]'),'awards',coalesce(awards,'[]'),
    'review',coalesce(review,'[]'),'session',coalesce(session_stats,'[]'));
end;
$$;

create function trivia_private.estimate_view(r trivia_private.party_rooms, me bigint, leader bigint, t timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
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
    || jsonb_build_object('mode','give_or_take','players',players);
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
$$;

revoke all on function trivia_private.estimate_ballot(uuid,text,timestamptz),
  trivia_private.estimate_deal(trivia_private.party_rooms),
  trivia_private.estimate_open(trivia_private.party_rooms),
  trivia_private.estimate_start(trivia_private.party_rooms,bigint,boolean),
  trivia_private.estimate_archive(trivia_private.party_rooms,uuid),
  trivia_private.estimate_release(trivia_private.party_rooms),
  trivia_private.estimate_rematch(trivia_private.party_rooms,bigint,timestamptz),
  trivia_private.estimate_lobby(trivia_private.party_rooms,timestamptz),
  trivia_private.estimate_leave(text,text,uuid),
  trivia_private.estimate_turn(trivia_private.party_rooms,bigint,bigint,text,int,timestamptz),
  trivia_private.estimate_prompt(trivia_private.estimate_rounds),
  trivia_private.estimate_source(jsonb),
  trivia_private.estimate_final_fields(trivia_private.party_rooms,uuid,bigint,timestamptz),
  trivia_private.estimate_view(trivia_private.party_rooms,bigint,bigint,timestamptz)
  from public,anon,authenticated,service_role;

-- Personal history only. The cursor must be a game the caller played on
-- this server. The integration owner can call this from a verified stats RPC.
create function trivia_private.estimate_history(guild text, before_run uuid default null)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  who uuid:=auth.uid();
  cutoff timestamptz;
  totals jsonb;
  page jsonb;
begin
  if who is null or not exists (
    select from trivia_private.daily_server_members m join public.discord_links l on l.user_id=m.player_id
      where m.guild_id=guild and m.player_id=who and m.expires_at>statement_timestamp()
  ) then raise exception using errcode='PT403',message='Verify Discord server membership'; end if;
  if before_run is not null then
    select g.completed_at into cutoff from trivia_private.estimate_games g
      join trivia_private.estimate_results z using(run_id)
      where g.guild_id=guild and g.run_id=before_run and z.player_id=who;
    if not found then raise exception using errcode='PT409',message='Refresh Give or Take history'; end if;
  end if;

  select jsonb_build_object('games',count(*),'wins',count(*) filter(where z.won),
    'shared_wins',count(*) filter(where z.won and g.winner_count>1),
    'best_score',coalesce(max(z.total_points),0),'average_score',coalesce(round(avg(z.total_points),2),0),
    'submitted',coalesce(sum(z.submitted_count),0),'bullseyes',coalesce(sum(z.bullseye_count),0),
    'exact',coalesce(sum(z.exact_count),0),'closest',coalesce(sum(z.closest_count),0))
  into totals from trivia_private.estimate_results z join trivia_private.estimate_games g using(run_id)
    where g.guild_id=guild and z.player_id=who;

  select coalesce(jsonb_agg(to_jsonb(game) order by completed_at desc,run_id desc),'[]') into page
    from (
      select g.run_id,g.completed_at,g.player_count,g.winner_count,z.won,z.total_points,z.rank,
             z.submitted_count,z.exact_count,z.bullseye_count,z.closest_count,z.left_early
      from trivia_private.estimate_results z join trivia_private.estimate_games g using(run_id)
      where g.guild_id=guild and z.player_id=who
        and (before_run is null or (g.completed_at,g.run_id)<(cutoff,before_run))
      order by g.completed_at desc,g.run_id desc limit 6
    ) game;
  return jsonb_build_object('mode','give_or_take','totals',totals,'games',page-5,
    'next',case when jsonb_array_length(page)>5 then page->4->'run_id' end);
end;
$$;

revoke all on function trivia_private.estimate_history(text,uuid) from public,anon,authenticated,service_role;
