-- Keep only the most recent showing per server. No player, answer or result
-- is retained here. A room reset must not erase the evening's question history.
create table trivia_private.party_seen (
  guild_id text not null,
  question_id bigint not null references public.trivia_questions(id) on delete cascade,
  seen_at timestamptz not null,
  primary key (guild_id, question_id)
);
alter table trivia_private.party_seen enable row level security;
revoke all on trivia_private.party_seen from public, anon, authenticated, service_role;

-- Rush deals three cards in one category. The Climb deals four plus one spare
-- in each tier. Keep solo and duel selection independent of server history.
create function trivia_private.party_deck(room uuid, category text)
returns jsonb language sql volatile set search_path='' as $$
  with team as (
    select player_id from trivia_private.party_seats where room_id=room and playing
  ), history as (
    select a.question_id,a.answered_at from public.game_runs g join public.game_run_answers a on a.run_id=g.id
      where g.player_id in (select player_id from team)
    union all
    select a.question_id,a.answered_at from public.duel_answers a where a.player_id in (select player_id from team)
  ), personal as (
    select question_id,max(answered_at) as last_played from history group by question_id
  ), pool as (
    select distinct on (lower(btrim(q.question_text))) q.id,q.question_text,q.answers,q.correct_index,
      c.label, case when category is null then array_position(array['easy','medium','hard'],lower(q.difficulty))
                    else 1 end as tier, s.seen_at, p.last_played
    from public.trivia_questions q join public.question_categories c on c.id=q.category_id
    left join personal p on p.question_id=q.id
    left join trivia_private.party_seen s on s.question_id=q.id and
      s.guild_id=(select guild_id from trivia_private.party_rooms where id=room)
    where q.is_active and c.is_active and
      (case when category is null then lower(q.difficulty) in ('easy','medium','hard')
            else q.category_id=category end)
    order by lower(btrim(q.question_text)),q.id
  ), ranked as (
    select *,row_number() over (partition by tier order by
      seen_at nulls first,last_played nulls first,random()) as num from pool
  )
  select jsonb_agg(jsonb_build_object('id',id,'category',label,'prompt',question_text,
    'options',(select jsonb_agg(item order by random()) from jsonb_array_elements(answers) e(item)),
    'answer',answers->>correct_index) order by num=5,tier,num)
  from ranked where num<=case when category is null then 5 else 3 end;
$$;
revoke all on function trivia_private.party_deck(uuid,text) from public,anon,authenticated,service_role;

create or replace function trivia_private.climb_deck(room uuid)
returns jsonb language sql volatile set search_path='' as $$
  select trivia_private.party_deck(room,null);
$$;

-- Private deck IDs never enter party_view or climb_view. An active deck
-- from before this release has a prompt but no ID. Resolve it without
-- rewriting the deal, changing the step or touching its timer.
create function trivia_private.record_party_card(room trivia_private.party_rooms)
returns void language plpgsql set search_path='' as $$
declare
  card jsonb:=room.cards->(case when room.phase='question' then (room.qno-1)%3 else room.qno-1 end);
  card_id bigint:=(card->>'id')::bigint;
begin
  if card_id is null then
    select min(id) into card_id from public.trivia_questions where question_text=card->>'prompt';
  end if;
  insert into trivia_private.party_seen(guild_id,question_id,seen_at)
    select room.guild_id,q.id,clock_timestamp() from public.trivia_questions q where q.id=card_id
    on conflict (guild_id,question_id) do update
      set seen_at=greatest(trivia_private.party_seen.seen_at,excluded.seen_at);
end;
$$;

create function trivia_private.track_party_card() returns trigger
language plpgsql set search_path='' as $$
begin
  perform trivia_private.record_party_card(new);
  return null;
end;
$$;
revoke all on function trivia_private.track_party_card(),trivia_private.record_party_card(trivia_private.party_rooms)
  from public,anon,authenticated,service_role;

-- Record only the visible card, including a same-tier Swap. Teammate
-- suggestions, lifelines that keep the question, and polls do not count.
create trigger party_card_shown after update of phase,qno,cards on trivia_private.party_rooms
  for each row when (new.phase in ('question','climb_turn') and
    (old.phase<>new.phase or old.qno<>new.qno or old.cards is distinct from new.cards))
  execute function trivia_private.track_party_card();
select trivia_private.record_party_card(r) from trivia_private.party_rooms r where r.phase in ('question','climb_turn');

-- A brief, fixed allowance for existing games only. Never slide or renew
-- the actual grant without fresh proof of membership from Discord.
alter table trivia_private.party_rooms add column game_started_at timestamptz;
update trivia_private.party_rooms set game_started_at=touched where phase<>'lobby';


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
      rank() over (partition by s.playing order by s.score desc) as place
    from trivia_private.party_seats s
    where s.room_id=r.id and (s.playing or s.seen>t-interval '16 seconds')
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'seat',s.seat,'name',p.display_name,'level',coalesce(g.level,1),
    'handle',case when l.share_handle_since is not null then l.discord_handle end,
    'avatar_key',case when l.share_handle_since is not null or s.player_id=who then
      encode(sha256(convert_to(r.instance_id||':'||l.discord_user_id,'UTF8')),'hex') end,
    'online',s.online,'left',s.seen='-infinity','ready',s.ready,'playing',s.playing,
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
    'membership_expires_at',(select m.expires_at from trivia_private.daily_server_members m
      where m.player_id=who and m.guild_id=r.guild_id),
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
      delete from trivia_private.party_seats s where s.room_id=r.id and
        (s.seen<=cutoff or not exists (select 1 from trivia_private.daily_server_members m
          where m.guild_id=guild and m.player_id=s.player_id and m.expires_at>t));
      r.game_started_at:=t;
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
      game_started_at=r.game_started_at,
      qno=r.qno,picker=r.picker,candidates=r.candidates,categories=r.categories,cards=r.cards where id=r.id;
  elsif r.touched<t-interval '10 seconds' then
    update trivia_private.party_rooms set touched=t where id=r.id;
  end if;
  return trivia_private.party_view(r,who,leader,clock_timestamp());
end;
$$;

create or replace function trivia_private.daily_server_state(p_guild_id text, p_day date, p_player uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  attempt trivia_private.daily_server_attempts%rowtype;
  pack trivia_private.daily_server_challenges%rowtype;
  question jsonb;
  board jsonb;
  completed_count integer;
  base jsonb := jsonb_build_object('day', p_day, 'server_now', statement_timestamp(),
    'membership_expires_at', (select m.expires_at from trivia_private.daily_server_members m
      where m.guild_id=p_guild_id and m.player_id=p_player),
    'resets_at', (p_day + 1)::timestamp at time zone 'UTC');
begin
  select * into pack from trivia_private.daily_server_challenges
    where guild_id = p_guild_id and challenge_day = p_day;
  base := base || jsonb_build_object('timed', coalesce(pack.timed, true));
  select * into attempt from trivia_private.daily_server_attempts
    where guild_id = p_guild_id and challenge_day = p_day and player_id = p_player;
  completed_count := coalesce(cardinality(attempt.choices), 0);

  -- Only return the caller's locked choices, never a future answer.
  if completed_count > 0 then
    base := base || jsonb_build_object('review', (
      select jsonb_agg(jsonb_build_object(
        'position', n, 'prompt', item->>'prompt', 'choice', item->'options'->>attempt.choices[n],
        'correct_answer', item->>'correct_answer', 'bonus', coalesce(attempt.bonuses[n], 0),
        'is_correct', coalesce(item->'options'->>attempt.choices[n] = item->>'correct_answer',false)
      ) order by n) from jsonb_array_elements(pack.questions) with ordinality as q(item,n)
      where n <= completed_count));
  end if;

  if attempt.player_id is not null and attempt.finished_at is null then
    if pack.timed and attempt.opened_at is null then
      return base || jsonb_build_object('status', 'reveal', 'position', completed_count);
    end if;
    question := pack.questions -> completed_count;
    return base || jsonb_build_object('status', 'playing',
      'deadline', attempt.opened_at + interval '15 seconds',
      'question', jsonb_build_object('position', completed_count + 1,
        'prompt', question->'prompt', 'category', question->'category', 'options', question->'options'));
  end if;

  with ranked as (
    select rank() over (order by a.score desc, a.points desc, a.elapsed_ms) as place,
      row_number() over (order by a.score desc, a.points desc, a.elapsed_ms, p.account_number) as list_position,
      p.display_name, n.discord_identity, a.score, a.points, a.elapsed_ms, a.player_id = p_player as is_you
    from trivia_private.daily_server_attempts a join public.profiles p on p.id = a.player_id
    left join trivia_private.discord_player_names n on n.user_id = a.player_id
    where a.guild_id = p_guild_id and a.challenge_day = p_day and a.finished_at is not null
  )
  select coalesce(jsonb_agg(to_jsonb(r) - 'list_position' order by r.list_position), '[]'::jsonb) into board
  from ranked r where r.list_position <= 25 or r.is_you;

  return base || jsonb_build_object(
    'status', case when attempt.finished_at is null then 'ready' else 'complete' end,
    'score', attempt.score, 'points', attempt.points, 'elapsed_ms', attempt.elapsed_ms, 'board', board,
    'recap', case when attempt.finished_at is not null then trivia_private.daily_server_recap(p_guild_id, p_day) end,
    'yesterday', trivia_private.daily_server_recap(p_guild_id, p_day - 1));
end;
$$;

create or replace function public.daily_server_challenge(p_guild_id text, p_action text default 'view',
  p_day date default null, p_position integer default null, p_choice integer default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  now_at timestamptz := statement_timestamp();
  today date := (now_at at time zone 'UTC')::date;
  attempt trivia_private.daily_server_attempts%rowtype;
  pack trivia_private.daily_server_challenges%rowtype;
  n integer;
  item jsonb;
  pick integer;
  hit boolean;
  duration_ms integer := 0;
  bonus integer := 0;
begin
  if player is null or not exists (
    select 1 from trivia_private.daily_server_members m
    where m.guild_id = p_guild_id and m.player_id = player and (
      m.expires_at > now_at or (
        m.expires_at > now_at - interval '3 minutes' and p_action in ('view','answer','next')
        and exists (select 1 from trivia_private.daily_server_attempts a
          where a.guild_id=m.guild_id and a.player_id=player and a.challenge_day=today and a.finished_at is null)
      )
    )
  ) then
    raise exception using errcode = 'PT403', message = 'Verify Discord server membership';
  end if;
  if p_action is null or p_action not in ('view','start','answer','next') then
    raise exception using errcode = '22023', message = 'Unknown daily challenge action';
  end if;
  if p_action <> 'view' and p_day is null then
    raise exception using errcode = '22023', message = 'Challenge day required';
  end if;
  if p_action <> 'view' and p_day <> today then
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;
  if p_action in ('answer','next') and (p_position is null or p_position not between 1 and 5) then
    raise exception using errcode = '22023', message = 'Invalid daily position';
  end if;
  if p_action = 'answer' and (p_choice is null or p_choice not between 0 and 2) then
    raise exception using errcode = '22023', message = 'Invalid daily answer';
  end if;
  if p_action = 'start' and not exists (
    select 1 from trivia_private.daily_server_challenges where guild_id = p_guild_id and challenge_day = today
  ) then
    insert into trivia_private.daily_server_challenges(guild_id, challenge_day, questions)
    values (p_guild_id, today, trivia_private.daily_question_pack(p_guild_id, today))
    on conflict do nothing;
  end if;
  select * into pack from trivia_private.daily_server_challenges
    where guild_id = p_guild_id and challenge_day = today;
  if p_action = 'start' then
    insert into trivia_private.daily_server_attempts(guild_id, challenge_day, player_id, opened_at)
    values (p_guild_id, today, player, case when pack.timed then now_at end)
    on conflict do nothing;
  end if;
  -- A second device, a retry and the expiry handler all lock the same attempt.
  select * into attempt from trivia_private.daily_server_attempts
    where guild_id = p_guild_id and challenge_day = today and player_id = player for update;
  if not found then
    if p_action <> 'view' then
      raise exception using errcode = 'PT409', message = 'Refresh your daily challenge';
    end if;
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;
  n := cardinality(attempt.choices);
  if n = 5 then
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;

  -- No next prompt is sent until the reveal is dismissed. A stale Next cannot
  -- restart the current clock or skip a question on another device.
  if pack.timed and attempt.opened_at is null then
    if p_action = 'next' and p_position = n then
      update trivia_private.daily_server_attempts set opened_at = now_at
      where guild_id = p_guild_id and challenge_day = today and player_id = player;
    elsif p_action = 'answer' and p_position > n then
      raise exception using errcode = 'PT409', message = 'Open the next question first';
    end if;
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;
  if pack.timed and now_at >= attempt.opened_at + interval '15 seconds' then
    pick := 3;
  elsif p_action = 'answer' and p_position = n + 1 then
    pick := p_choice;
  elsif p_action = 'answer' and p_position > n + 1 then
    raise exception using errcode = 'PT409', message = 'Refresh your daily challenge';
  else
    return trivia_private.daily_server_state(p_guild_id, today, player);
  end if;
  item := pack.questions -> n;
  hit := pick < 3 and item->'options'->>pick = item->>'correct_answer';
  if pack.timed then
    duration_ms := least(15000, greatest(0, floor(extract(epoch from (now_at - attempt.opened_at)) * 1000)))::int;
    -- Accuracy always wins. Give the first half-second full credit.
    if hit then bonus := greatest(0, 20 - ceil(greatest(0, duration_ms - 500) / 725.0)::int); end if;
  end if;
  update trivia_private.daily_server_attempts set
    choices = array_append(choices, pick),
    score = score + hit::int,
    bonuses = array_append(bonuses, bonus),
    elapsed_ms = elapsed_ms + duration_ms,
    points = points + case when pack.timed and hit then 100 + bonus else 0 end,
    opened_at = null,
    finished_at = case when n = 4 then now_at end
  where guild_id = p_guild_id and challenge_day = today and player_id = player;
  return trivia_private.daily_server_state(p_guild_id, today, player);
end;
$$;

-- A failed first sign-in can leave Auth committed before the profile/link.
-- A matching address alone, including an address submitted by a browser,
-- is insufficient. Only the admin API writes the account-bound marker in
-- app metadata. No Auth rows, tokens or writable user metadata are returned.
create function public.pending_discord_registration(p_discord_id text)
returns uuid language sql stable security definer set search_path='' as $$
  select u.id from auth.users u
  where p_discord_id ~ '^[0-9]{1,20}$'
    and u.email='discord-'||p_discord_id||'@triviarush.internal'
    and u.email_confirmed_at is not null and not u.is_anonymous
    and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())
    and u.raw_app_meta_data->>'trivia_signup'=encode(sha256(convert_to(u.email,'UTF8')),'hex')
    and not exists (select 1 from public.discord_links l where
      (l.user_id=u.id or l.discord_user_id=p_discord_id) and
      (l.user_id<>u.id or l.discord_user_id<>p_discord_id));
$$;
revoke all on function public.pending_discord_registration(text) from public,anon,authenticated;
grant execute on function public.pending_discord_registration(text) to service_role;

-- Hourly cleanup can coincide with a live question. Keep expired proof
-- through the maximum grace period. The RPCs still check their own limits.
create or replace function trivia_private.privacy_maintenance()
returns void language plpgsql security invoker set search_path = '' as $$
declare cutoff timestamptz := now()-interval '90 days';
begin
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
