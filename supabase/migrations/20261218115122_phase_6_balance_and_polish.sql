-- Phase 6. Private seats only expose a best round through an eligible finish.
-- Older results have no reconstructable per-round score. Do not backfill them.
alter table trivia_private.party_seats add column best_round integer check (best_round >= 0);
alter table trivia_private.party_results add column best_round integer check (best_round >= 0);

-- Choose one card per difficulty for Rush. Preserve Climb's four cards and
-- spare per tier, and prefer unseen, then oldest, within each tier.
create or replace function trivia_private.party_deck(room uuid, category text)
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
      c.label, lower(q.difficulty) as difficulty, array_position(array['easy','medium','hard'],lower(q.difficulty)) as tier, s.seen_at, p.last_played
    from public.trivia_questions q join public.question_categories c on c.id=q.category_id
    left join personal p on p.question_id=q.id
    left join trivia_private.party_seen s on s.question_id=q.id and
      s.guild_id=(select guild_id from trivia_private.party_rooms where id=room)
    where q.is_active and c.is_active and
      lower(q.difficulty) in ('easy','medium','hard') and (category is null or q.category_id=category)
    order by lower(btrim(q.question_text)),q.id
  ), ranked as (
    select *,row_number() over (partition by tier order by
      seen_at nulls first,last_played nulls first,random()) as num from pool
  )
  select jsonb_agg(jsonb_build_object('id',id,'category',label,'prompt',question_text,
    'options',(select jsonb_agg(item order by random()) from jsonb_array_elements(answers) e(item)),
    'answer',answers->>correct_index) || case when category is null then '{}'::jsonb
        else jsonb_build_object('difficulty',difficulty) end order by num=5,tier,num)
  from ranked where num<=case when category is null then 5 else 1 end;
$$;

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
      and (select count(distinct lower(q.difficulty)) from public.trivia_questions q
        where q.category_id=c.id and q.is_active and lower(q.difficulty) in ('easy','medium','hard'))=3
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

-- Read the difficulty from the actual dealt card, including across a reload.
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
       jsonb_build_object('prompt',card->'prompt','options',card->'options','difficulty',card->>'difficulty',
        'answer',case when shown then card->>'answer' end) end,
    'mine',case when r.phase='question' then self.choice end
  );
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
      update trivia_private.party_seats s set won_round=x.won,rounds_won=s.rounds_won+x.won::int,
        -- The first completed round replaces the prior game's high water mark.
        best_round=case when r.qno=3 then s.round_score
          when s.best_round is not null then greatest(s.best_round,s.round_score) end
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
    (game_id,position,player_id,place,score,hits,best_streak,rounds_won,best_round,awards)
  select game,ordinal,player_id,
    case when not coop then pos end,
    case when not coop then score end,
    case when not coop then hits end,
    case when not coop then best end,
    case when not coop and new.pick_order is not null then rounds_won end,
    case when not coop and new.pick_order is not null then best_round end,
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

-- A point of round difference for a win, minus one for a loss. Drawn
-- rounds awarded no win and contribute zero for everyone. Keep detached
-- opponents in the round count, but exclude their identities from rankings.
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

  with finishes as (
    select r.player_id,r.score,r.best_streak,r.best_round,(r.awards->>'quick')::int as quick,
      coalesce(g.questions,15) as questions,
      2*coalesce(r.rounds_won,0) - sum(coalesce(r.rounds_won,0)) over(partition by g.id) as round_diff,
      r.place=1 and r.score>0 as won,
      g.finished_at>=week_start and g.finished_at<week_end as this_week
    from trivia_private.party_games g join trivia_private.party_results r on r.game_id=g.id
    where g.guild_id=guild and g.mode='rush' and g.counts_for_server
  ), totals as (
    select player_id,count(*) filter(where this_week) as games,
      count(*) filter(where this_week and won) as wins,
      max(score) filter(where this_week) as weekly_best,
      sum(round_diff) filter(where this_week) as diff,
      round((sum(score) filter(where this_week))::numeric /
        nullif(sum(questions) filter(where this_week),0),2) as average,
      max(best_round) as round_record,
      max(score) as high_score,max(best_streak) as streak,min(quick) as fastest
    from finishes where player_id is not null group by player_id
  ), ranked as (
    select *,rank() over(order by wins desc,diff desc,average desc) as place,
      row_number() over(order by wins desc,diff desc,average desc,player_id) as row_num
    from totals where games>0
  ), marks as (
    select player_id,k.kind,k.value,
      rank() over(partition by k.kind order by k.sort_value) as pos
    from totals cross join lateral (values
      ('round',round_record,-round_record), ('score',high_score,-high_score), ('streak',streak,-streak), ('fastest',fastest,fastest)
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
      'rank',place,'games',games,'wins',wins,'diff',diff,'average',average,'best',weekly_best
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

-- One filtered population supplies the lifetime figures and every page.
-- Scope to the signed-in player before applying filters. A missing opponent
-- stays in history under the same anonymised identity as the previous RPC.
create function trivia_private.duel_history_page(
  opponent bigint, format_filter text, before_time timestamptz, before_id uuid
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  who uuid := trivia_private.require_permanent_player();
  result jsonb;
begin
  if format_filter is null or format_filter not in ('all','live','turn_based')
     or (before_time is null) <> (before_id is null) then
    raise exception using errcode='22023',message='Invalid history filter or cursor';
  end if;

  with mine as (
    select m.id, coalesce(m.completed_at,m.created_at) as played_at, me.outcome
    from public.duel_players me
    join public.duel_matches m on m.id=me.match_id
    where me.player_id=who and m.status='completed'
      and (format_filter='all' or m.match_format=format_filter)
      and (opponent is null or exists (
        select 1 from public.duel_players other join public.profiles p on p.id=other.player_id
        where other.match_id=m.id and other.player_id<>who and p.account_number=opponent
      ))
  ), batch as (
    select * from mine where before_time is null or (played_at,id)<(before_time,before_id)
    order by played_at desc,id desc limit 6
  ), selected as (
    select * from batch order by played_at desc,id desc limit 5
  ), details as (
    select b.id as match_id,b.played_at,m.match_format,coalesce(p.display_name,'Deleted player') as opponent_display_name,
      p.account_number as opponent_account_number,m.category_id,g.duration_seconds,
      me.score as player_score,coalesce(other.score,s.score) as opponent_score,b.outcome,m.result_reason
    from selected b join public.duel_matches m on m.id=b.id
    join public.game_modes g on g.mode=m.game_mode
    join public.duel_players me on me.match_id=m.id and me.player_id=who
    left join public.duel_players other on other.match_id=m.id and other.player_id<>who
    left join public.profiles p on p.id=other.player_id
    left join trivia_private.departed_scores s on s.match_id=m.id
  )
  select jsonb_build_object(
    'total',count(*),'wins',count(*) filter(where outcome='win'),
    'losses',count(*) filter(where outcome in ('loss','forfeit')),
    'draws',count(*) filter(where outcome='draw'),
    'more',(select count(*)>5 from batch),
    'matches',coalesce((select jsonb_agg(d order by played_at desc,match_id desc) from details d),'[]'::jsonb)
  ) into result from mine;
  return result;
end;
$$;
revoke all on function trivia_private.duel_history_page(bigint,text,timestamptz,uuid)
  from public,anon,authenticated,service_role;
grant execute on function trivia_private.duel_history_page(bigint,text,timestamptz,uuid) to authenticated;

create function public.get_duel_history_page(
  p_opponent_account_number bigint default null, p_match_format text default 'all',
  p_before_time timestamptz default null, p_before_id uuid default null
) returns jsonb language sql stable security invoker set search_path=''
return trivia_private.duel_history_page(p_opponent_account_number,p_match_format,p_before_time,p_before_id);
revoke all on function public.get_duel_history_page(bigint,text,timestamptz,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.get_duel_history_page(bigint,text,timestamptz,uuid) to authenticated;
