-- This fixture runs on a disposable native database, with the production cron schedule.
create schema solo_cron_test;
create table solo_cron_test.fixture (
  scenario text primary key,
  player uuid not null,
  run uuid not null,
  score integer not null,
  deadline timestamptz not null
);

do $setup$
declare
  scenario text;
  player uuid;
  started jsonb;
  run_id uuid;
  choice integer;
  earned_points integer;
  host_player uuid := gen_random_uuid();
  guest_player uuid := gen_random_uuid();
  live jsonb;
begin
  foreach scenario in array array['scored', 'empty', 'still playing'] loop
    player := gen_random_uuid();
    insert into auth.users(id, is_anonymous) values (player, true);
    perform set_config('request.jwt.claim.sub', player::text, true);
    set local role authenticated;
    insert into public.profiles(id, display_name) values (player, 'Test ' || scenario);
    started := public.start_solo_game('rush_60', 'science');
    run_id := (started->>'run_id')::uuid;
    reset role;

    earned_points := 0;
    if scenario = 'scored' then
      select ordinality - 1 into strict choice from public.trivia_questions q
      cross join lateral jsonb_array_elements_text(started#>'{question,answers}') with ordinality o(item,ordinality)
      where q.id = (started#>>'{question,question_id}')::bigint and item = q.answers ->> q.correct_index;
      set local role authenticated;
      earned_points := (public.submit_solo_answer(run_id, 1, choice, gen_random_uuid())->>'points_awarded')::int;
      reset role;
      if earned_points is null or earned_points <= 0 then raise exception 'Expected a scored answer'; end if;
    elsif scenario = 'still playing' then
      -- Keep one control round open across both scheduler ticks.
      update public.game_runs set ends_at = now() + interval '10 minutes' where id = run_id;
    end if;
    insert into solo_cron_test.fixture
      select scenario, player, run_id, earned_points, ends_at from public.game_runs where id = run_id;
  end loop;
  -- Disconnect both participants before either can poll the final result.
  insert into auth.users(id) values(host_player),(guest_player);
  insert into public.profiles(id,display_name) values(host_player,'Live host'),(guest_player,'Live guest');
  perform set_config('request.jwt.claim.sub',host_player::text,true);
  live := public.create_duel('science',30);
  perform set_config('request.jwt.claim.sub',guest_player::text,true);
  perform public.join_duel(live->>'room_code');
  insert into solo_cron_test.fixture select 'disconnected duel', host_player, id, 0, ends_at
    from public.duel_matches where id=(live->>'match_id')::uuid;
  -- Use a separate synthetic pending finish to verify the real wallet worker.
  insert into trivia_private.wallet_completions(player_id,run_id,mode,rule_version,units,retry_at)
    values (host_player, host_player, 'solo', 1, '{}', clock_timestamp() - interval '1 minute');
end
$setup$;

-- Disconnect the setup client. The new observer connection only reads.
\connect postgres
do $verify$
declare
  scored solo_cron_test.fixture%rowtype;
  empty_run solo_cron_test.fixture%rowtype;
  job bigint;
  duel_job bigint;
  after_time timestamptz;
  tick_end timestamptz;
  timeout_at timestamptz := clock_timestamp() + interval '4 minutes';
  saved uuid;
  first_session uuid;
  global_xp integer;
  science_xp integer;
  first_global_xp integer;
  first_science_xp integer;
begin
  select * into strict scored from solo_cron_test.fixture where scenario = 'scored';
  select * into strict empty_run from solo_cron_test.fixture where scenario = 'empty';
  select jobid into strict job from cron.job
    where jobname = 'finalise-overdue-solo-runs' and active and schedule = '* * * * *';
  select jobid into strict duel_job from cron.job
    where jobname = 'settle-overdue-live-duels' and active and schedule = '* * * * *';
  after_time := greatest(scored.deadline, empty_run.deadline);

  for tick in 1..2 loop
    loop
      select min(end_time) into tick_end from cron.job_run_details
        where jobid = job and start_time >= after_time and status = 'succeeded';
      exit when tick_end is not null and exists (
        select 1 from cron.job_run_details where jobid=duel_job and start_time>=after_time and status='succeeded'
      );
      if clock_timestamp() > timeout_at then raise exception 'Timed out waiting for scheduled tick %', tick; end if;
      perform pg_sleep(1);
    end loop;
    after_time := tick_end;

    select s.id into strict saved
      from public.game_runs r join public.game_sessions s on s.id = r.completed_session_id
      where r.id = scored.run and r.status = 'completed' and s.player_id = scored.player
        and s.score = scored.score and s.played_at = scored.deadline;
    if tick = 1 then first_session := saved; end if;
    if saved <> first_session or (select count(*) from public.game_sessions where player_id = scored.player) <> 1 then
      raise exception 'Expected one stable score session';
    end if;
    select xp_awarded into strict global_xp from public.global_xp_awards
      where player_id = scored.player and source_id = scored.run and game_session_id = saved;
    select xp_awarded into strict science_xp from public.category_xp_awards
      where player_id = scored.player and source_id = scored.run and category_id = 'science';
    if tick = 1 then
      first_global_xp := global_xp;
      first_science_xp := science_xp;
    end if;
    if least(global_xp, science_xp) <= 0
      or (global_xp, science_xp) is distinct from (first_global_xp, first_science_xp)
      or not exists (select 1 from public.get_leaderboard_v2('all', 'science', 5)
        where display_name = 'Test scored' and high_score = scored.score and games_played = 1)
      or not exists (select 1 from public.player_stats where player_id = scored.player and total_score = scored.score and games_played = 1)
      or not exists (select 1 from public.player_global_progress where player_id = scored.player and total_xp = global_xp and credited_games = 1)
      or not exists (select 1 from public.player_category_progress where player_id = scored.player and category_id = 'science' and xp = science_xp and questions_answered = 1)
      then raise exception 'Score or XP was missing or credited more than once'; end if;

    if not exists (select 1 from public.game_runs where id = empty_run.run and status = 'expired' and completed_session_id is null)
      or exists (select 1 from public.game_sessions where player_id = empty_run.player)
      or exists (select 1 from public.global_xp_awards where player_id = empty_run.player)
      or exists (select 1 from public.category_xp_awards where player_id = empty_run.player)
      then raise exception 'Unanswered round did not expire cleanly'; end if;
    if not exists (select 1 from public.game_runs r join solo_cron_test.fixture f on f.run = r.id
      where f.scenario = 'still playing' and r.status = 'active' and r.completed_session_id is null)
      then raise exception 'Unexpired round was touched'; end if;
    if not exists (select 1 from solo_cron_test.fixture f
      join public.duel_matches m on m.id=f.run where f.scenario='disconnected duel'
      and m.status='completed' and m.completed_at=f.deadline and m.result_reason='draw'
      and (select count(*) from public.game_sessions where duel_match_id=m.id)=2
      and exists (select 1 from cron.job_run_details where jobid=duel_job
        and status='succeeded' and start_time>=f.deadline))
      then raise exception 'Disconnected duel was not settled exactly once'; end if;
    raise notice 'PASS scheduled tick %: one session, % points, % global XP, % Science XP', tick, scored.score, global_xp, science_xp;
  end loop;
  if not exists (
    select from trivia_private.wallet_completions w join solo_cron_test.fixture f
      on f.player=w.player_id and f.scenario='disconnected duel'
    where w.run_id=f.player and w.attempts=1 and w.settled_at is not null and w.retry_at is null
  ) then raise exception 'The scheduled wallet retry did not settle the pending finish once'; end if;
end
$verify$;
