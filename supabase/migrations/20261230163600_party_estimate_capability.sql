-- R5e and R6 both use v2. A fully initialised renderer explicitly advertises
-- support with pick -701 on join/view only. Older servers ignore that unused
-- field. A client UUID has no authority over identity, membership or grading.
alter table trivia_private.party_seats add column estimate_client uuid;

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
        case when not exists (
          select from trivia_private.party_seats missing where missing.room_id=room
            and missing.seat=any(b.ready_seats) and missing.estimate_client is distinct from missing.connection
        ) and exists (
          select 1 from trivia_private.estimate_cards where card->>'status'='active' offset 4
        ) then 2 else 1 end) i order by i
    ) counts from ballot b
  )
  select eligible,ready_seats,counts,
    (select i-1 from generate_subscripts(counts,1) i
       order by counts[i] desc nulls last, (i-1=choices[1]) desc nulls last,
         (i=1) desc, array_position(choices,i-1),i limit 1)
  from tally
$function$;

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
  original bigint[];
begin
  -- A waiting host must not unknowingly start with a reduced roster.
  if again then
    select array_agg(s.seat order by s.joined,s.seat) into original
    from trivia_private.party_seats s where s.room_id=r.id and s.playing
      and s.seat=any(r.pick_order) and s.seen>clock_timestamp()-interval '16 seconds';
  else
    select b.ready_seats into original from trivia_private.estimate_ballot(r.id,r.guild_id,clock_timestamp()) b;
  end if;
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
    left join trivia_private.party_access m on m.guild_id=r.guild_id and m.player_id=s.player_id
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
  if original is distinct from voters or coalesce(cardinality(voters),0) not between 1 and 16
         or exists (select from trivia_private.party_seats s where s.room_id=r.id
           and s.seat=any(voters) and s.estimate_client is distinct from s.connection)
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
$function$;

CREATE OR REPLACE FUNCTION trivia_private.estimate_rematch(r trivia_private.party_rooms, me bigint, t timestamp with time zone)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('total',count(*),'ready',count(*) filter(where agreed),
    'mine',coalesce(bool_or(seat=me and agreed),false))
  from (
    select s.seat,s.rematch_step=r.step and m.expires_at>t and s.estimate_client=s.connection as agreed
    from trivia_private.party_seats s
    left join trivia_private.party_access m on m.guild_id=r.guild_id and m.player_id=s.player_id
    where s.room_id=r.id and s.playing and s.seat=any(r.pick_order)
      and s.seen>t-interval '16 seconds'
  ) live
$function$;

-- Retain private room, membership, lock order, grace and stale-step rules.
-- A rejected replacement rolls back the entire admission, including any
-- connection change. Only party_request can establish a seat.
do $upgrade$
declare
  src text := pg_get_functiondef('trivia_private.party_route(text,text,uuid,text,uuid,integer)'::regprocedure);
  anchor text := 'old_step:=r.step; old_picker:=r.picker;';
  reset_anchor text := 'on conflict (room_id,player_id) do update set connection=client,';
begin
  if strpos(src,anchor)=0 or strpos(src,'trivia_private.party_access')=0 then
    raise exception 'Review party_route and private party membership before upgrading';
  end if;
  src := replace(src,anchor,$checks$
  -- Check the authenticated connection before emitting any estimate phase.
  -- A different old tab cannot replace a live, capable connection. Rejoins
  -- after expiry may play Rush or Climb again in a mixed lobby.
  if action in ('join','view') then
    if modern and pick is not distinct from -701 then
      update trivia_private.party_seats set estimate_client=client
      where room_id=r.id and seat=me and player_id=auth.uid() and connection=client
        and estimate_client is distinct from client;
    else
      if action='join' and exists (
        select from trivia_private.party_seats s where s.room_id=r.id and s.seat=me
          and s.estimate_client is not null and s.estimate_client<>client
          and s.joined<(base->>'server_now')::timestamptz) then
        raise exception using errcode='PT410', message='Give or Take requires an updated player';
      end if;
      update trivia_private.party_seats set estimate_client=null,
        mode_vote=case when mode_vote=2 then null else mode_vote end, rematch_step=null
      where room_id=r.id and seat=me and player_id=auth.uid() and connection=client
        and estimate_client is not null;
    end if;
  end if;
  if (r.phase in ('estimate_question','estimate_guesses','estimate_reveal','estimate_final')
      or action='estimate' or (action in ('mode','start') and pick=2))
      and (not modern or not exists (
        select from trivia_private.party_seats s where s.room_id=r.id and s.seat=me
          and s.player_id=auth.uid() and s.connection=client and s.estimate_client=client)) then
    raise exception using errcode='PT410', message='Give or Take requires an updated player';
  end if;
  old_step:=r.step; old_picker:=r.picker;$checks$);
  execute src;

  src := pg_get_functiondef('trivia_private.party_request(text,text,uuid,text,uuid,int)'::regprocedure);
  if strpos(src,reset_anchor)=0 or strpos(src,'advance_final_estimate')=0 then
    raise exception 'Review party_request before upgrading';
  end if;
  execute replace(src,reset_anchor,reset_anchor||$clear$
      mode_vote=case when old.mode_vote is distinct from 2 or
        (old.connection=client and old.seen>cutoff and old.estimate_client=client)
        then old.mode_vote end,$clear$);
end
$upgrade$;
