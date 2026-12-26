-- R5a. An existing game never opts into tracking halfway through.
create table trivia_private.achievement_settings (
  singleton boolean primary key default true check (singleton),
  tracking boolean not null default false
);
insert into trivia_private.achievement_settings default values;

-- One compact record per permanent profile and run. An explicit party exit
-- can arrive before the run finishes (or even when everyone abandons it).
create table trivia_private.achievement_events (
  player_id uuid references public.profiles(id) on delete cascade,
  run_id uuid not null,
  mode text not null check (mode in ('party_rush','solo_rush','climb','solo_climb',
    'solo','live_duel','turn_based','daily')),
  seq bigint generated always as identity,
  day date not null,
  facts jsonb not null check (jsonb_typeof(facts)='object'),
  processed_at timestamptz,
  retry_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 0,
  last_error_code text,
  primary key (player_id,run_id)
);
create index achievement_days on trivia_private.achievement_events(player_id,day,seq);
create index achievement_outstanding on trivia_private.achievement_events(player_id,seq)
  where processed_at is null;
create unique index achievement_first_daily on trivia_private.achievement_events(player_id,day)
  where mode='daily' and (facts->>'first_daily')::boolean;
alter table trivia_private.achievement_settings enable row level security;
alter table trivia_private.achievement_events enable row level security;
revoke all on trivia_private.achievement_events,trivia_private.achievement_settings from public,anon,authenticated,service_role;
revoke all on sequence trivia_private.achievement_events_seq_seq from public,anon,authenticated,service_role;

-- The R1 pin trigger already covers both invitation paths, new Solo runs,
-- daily attempts and the frozen party roster, including rematches.
alter table public.game_runs add column achievement_version smallint;
alter table public.duel_matches add column achievement_version smallint;
alter table trivia_private.daily_server_attempts add column achievement_version smallint;
alter table trivia_private.party_rooms add column achievement_version smallint,
  add column final_answered boolean not null default false;
-- A real answer on the protected last step still counts as an attempt
-- when the captain later banks, swaps or lets the retry time out.
create function trivia_private.note_final_answer() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.phase='pick' and new.game_started_at is distinct from old.game_started_at then
    new.final_answered := false;
  elsif old.phase='climb_turn' and old.qno=12 and (new.climb->>'missed')::int between 0 and 2 then
    new.final_answered := true;
  end if;
  return new;
end;
$$;
create trigger note_final_answer before update of game_started_at,climb on trivia_private.party_rooms
  for each row execute function trivia_private.note_final_answer();
alter table trivia_private.party_seats add column sole_last boolean not null default false;
create index achievement_party_run on trivia_private.party_rooms(wallet_run_id);
create index achievement_daily_run on trivia_private.daily_server_attempts(wallet_run_id);
create or replace function trivia_private.pin_wallet_rules() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  new.wallet_version := trivia_private.current_wallet_version();
  new.achievement_version := case when (select tracking from trivia_private.achievement_settings where singleton)
    then 1 end;
  if tg_table_name in ('daily_server_attempts','party_rooms') then
    new.wallet_run_id := gen_random_uuid();
  end if;
  return new;
end;
$$;

-- rank() after the third card equals the roster size only for a sole last.
-- Clear the marker before the next race even when seats are reused.
create function trivia_private.note_round_one() returns trigger
language plpgsql set search_path='' as $$
begin
  update trivia_private.party_seats
    set sole_last=coalesce(new.phase='reveal' and prev_rank=cardinality(new.pick_order),false)
    where room_id=new.id and playing;
  return null;
end;
$$;
create trigger note_round_one after update of phase on trivia_private.party_rooms
  for each row when (new.achievement_version=1 and (
    (new.phase='pick' and new.game_started_at is distinct from old.game_started_at)
    or (old.phase='question' and new.phase='reveal' and new.qno=3 and cardinality(new.pick_order)>1)
  )) execute function trivia_private.note_round_one();

-- The Daily does not award category XP. Pin its difficulty separately from
-- the actual five cards so that no new field reaches the timed question.
alter table trivia_private.daily_server_challenges add column goal_tiers text[];
create function trivia_private.daily_goal_tiers(cards jsonb) returns text[]
language sql stable set search_path='' as $$
  select array(
    select (select lower(q.difficulty) from public.trivia_questions q
      where q.question_text=card->>'prompt' and q.answers->>q.correct_index=card->>'correct_answer'
      order by q.is_active desc,q.id limit 1)
    from jsonb_array_elements(cards) with ordinality p(card,pos) order by pos
  )
$$;
create function trivia_private.pin_daily_tiers() returns trigger
language plpgsql set search_path='' as $$
begin
  new.goal_tiers := trivia_private.daily_goal_tiers(new.questions);
  return new;
end;
$$;
create trigger pin_daily_tiers before insert on trivia_private.daily_server_challenges
  for each row execute function trivia_private.pin_daily_tiers();

-- Replaced by the optional daily trial. Pin the decision on the original
-- server date so a retry cannot reprice an earlier event.
create function trivia_private.goal_payouts(p_day date)
returns boolean language sql stable set search_path='' as $$ select false $$;

-- R5 is dormant until the final migration wires in the consumers.
create function trivia_private.process_achievement_events(who uuid)
returns void language plpgsql set search_path='' as $$ begin return; end; $$;

create function trivia_private.save_achievement_event(
  who uuid, run uuid, kind text, stamp date, details jsonb
) returns void language plpgsql set search_path='' as $$
begin
  -- Lock before assigning an order or selecting the cross-server Daily.
  perform pg_advisory_xact_lock(hashtextextended('achievements:' || who::text,0));
  if kind='daily' then
    details := details || jsonb_build_object('first_daily',
      (details->>'eligible')::boolean and not exists (
        select from trivia_private.achievement_events e where e.player_id=who and e.day=stamp
          and e.mode='daily' and (e.facts->>'first_daily')::boolean));
  end if;
  insert into trivia_private.achievement_events(player_id,run_id,mode,day,facts)
    values (who,run,kind,stamp,details || jsonb_build_object('goal_payouts',trivia_private.goal_payouts(stamp)))
    on conflict (player_id,run_id) do nothing;
  if found then perform trivia_private.process_achievement_events(who); end if;
end;
$$;

-- Runs in the existing server transaction, after settle_party_mastery has
-- recorded personal first decisions. No client supplied grades or counters.
create function trivia_private.capture_achievement() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  r trivia_private.party_rooms%rowtype;
  s trivia_private.party_seats%rowtype;
  a trivia_private.daily_server_attempts%rowtype;
  packed record;
  played boolean;
  team_win boolean;
  n integer;
  hit integer;
  hard_hits integer;
  medium_hits integer;
  stamp date := (statement_timestamp() at time zone 'UTC')::date;
  details jsonb := '{}';
begin
  if new.mode='daily' then
    select * into a from trivia_private.daily_server_attempts
      where wallet_run_id=new.run_id and player_id=new.player_id and achievement_version=1;
    if not found then return null; end if;
    select questions,coalesce(goal_tiers,trivia_private.daily_goal_tiers(questions)) tiers
      into packed from trivia_private.daily_server_challenges
      where guild_id=a.guild_id and challenge_day=a.challenge_day;
    select count(*),count(*) filter (where packed.tiers[i]='medium'
      and packed.questions->(i-1)->'options'->>a.choices[i]=packed.questions->(i-1)->>'correct_answer'),
      count(*) filter (where packed.tiers[i]='hard'
      and packed.questions->(i-1)->'options'->>a.choices[i]=packed.questions->(i-1)->>'correct_answer')
      into n,medium_hits,hard_hits from generate_subscripts(a.choices,1) i where a.choices[i] between 0 and 2;
    stamp := a.challenge_day;
    played := n>=3;
    hit := a.score;
  else
    if new.mode='solo' then
      if not exists (select from public.game_runs where id=new.run_id and player_id=new.player_id
          and achievement_version=1 and game_mode='rush_60') then return null; end if;
      select count(selected_index) into n from public.game_run_answers where run_id=new.run_id;
      played := n>=3;
    elsif new.mode in ('live_duel','turn_based') then
      if not exists (select from public.duel_matches where id=new.run_id and achievement_version=1
          and result_reason='score') then return null; end if;
      select count(selected_index) into n from public.duel_answers
        where match_id=new.run_id and player_id=new.player_id;
      played := n>0;
    else
      select * into r from trivia_private.party_rooms where wallet_run_id=new.run_id and achievement_version=1;
      if not found then return null; end if;
      select * into s from trivia_private.party_seats where room_id=r.id and player_id=new.player_id
        and playing and seat=any(r.pick_order);
      if not found or s.wallet_left then return null; end if;
      select count(*) into n from jsonb_each(s.mastery_grades) g where g.value <> 'null'::jsonb;
      if new.mode in ('climb','solo_climb') then
        played := s.wallet_inputs>0;
        details := jsonb_build_object(
          'outcome',r.climb->>'result',
          'played_final',r.qno=12 and (r.final_answered or r.climb->>'result' in ('summit','miss')),
          'cleared',case when r.climb->>'result'='summit' then 12 else r.qno-1 end,
          'used',jsonb_array_length(r.climb->'used'));
      else
        played := 2*s.wallet_inputs>=r.qno;
        team_win := coalesce(s.prev_rank=1 and s.score>0,false);
        details := jsonb_build_object(
          'win',team_win,'sole_last',s.sole_last,'best_streak',s.best,
          'outright',team_win and not exists (
            select from trivia_private.party_seats t where t.room_id=r.id and t.playing
              and t.seat<>s.seat and t.prev_rank=1),
          'quick_draw',s.quickest is not null and s.quickest=(
            select min(t.quickest) from trivia_private.party_seats t where t.room_id=r.id and t.playing),
          'perfect_round',exists (
            select from jsonb_each(s.mastery_grades) g where (g.value->>'hit')::boolean
            group by (g.key::int-1)/3 having count(*)=3));
      end if;
    end if;
    select count(*),count(*) filter (where difficulty='medium'),count(*) filter (where difficulty='hard')
      into hit,medium_hits,hard_hits from public.category_xp_awards
      where player_id=new.player_id and source_kind=new.mode and source_id=new.run_id and is_correct;
  end if;
  perform trivia_private.save_achievement_event(new.player_id,new.run_id,new.mode,stamp,
    details || jsonb_build_object('eligible',played,'left',false,'answered',n,
      'hits',hit,'medium',medium_hits,'hard',hard_hits));
  return null;
end;
$$;
create trigger track_achievement after insert on trivia_private.wallet_completions
  for each row execute function trivia_private.capture_achievement();

-- A deliberate exit breaks the matching streak immediately. A heartbeat
-- timeout never sets wallet_left, and a later rejoin cannot replace this row.
create function trivia_private.note_achievement_exit() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  r trivia_private.party_rooms%rowtype;
  kind text;
begin
  select * into r from trivia_private.party_rooms where id=new.room_id and achievement_version=1
    and phase not in ('lobby','final','climb_final') and new.seat=any(pick_order);
  if not found or not exists (select from auth.users where id=new.player_id and not is_anonymous and deleted_at is null)
    then return null; end if;
  kind := case when r.phase in ('climb_turn','climb_reveal') then
      case when cardinality(r.pick_order)=1 then 'solo_climb' else 'climb' end
    else case when cardinality(r.pick_order)=1 then 'solo_rush' else 'party_rush' end end;
  perform trivia_private.save_achievement_event(new.player_id,r.wallet_run_id,kind,
    (statement_timestamp() at time zone 'UTC')::date,'{"eligible":false,"left":true}');
  return null;
end;
$$;
create trigger note_achievement_exit after update of seen on trivia_private.party_seats
  for each row when (new.playing and new.wallet_left and not old.wallet_left)
  execute function trivia_private.note_achievement_exit();

revoke all on function trivia_private.note_final_answer(),trivia_private.note_round_one(),trivia_private.daily_goal_tiers(jsonb),
  trivia_private.pin_daily_tiers(),trivia_private.goal_payouts(date),
  trivia_private.save_achievement_event(uuid,uuid,text,date,jsonb),
  trivia_private.process_achievement_events(uuid),trivia_private.capture_achievement(),
  trivia_private.note_achievement_exit()
  from public,anon,authenticated,service_role;
