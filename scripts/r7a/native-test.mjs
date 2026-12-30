import { race } from "../wallet-concurrency-test.mjs";

// The scheduled run is committed before the Solo cron fixture waits for two
// real minutes. No client calls the game again before verification.
export const unattended = `
  create table r7_test.runs as
    select 'silent' as room,r7_test.play('silent',4,4) as run;
  alter table r7_test.runs add column due timestamptz;
  update r7_test.runs set due=(select expires_at from trivia_private.party_rooms where instance_id='silent');
`;

export async function testEstimateConcurrency(sql) {
  await sql(`
    do $verify$
    declare f r7_test.runs%rowtype; lag interval;
    begin
      select * into strict f from r7_test.runs where room='silent';
      perform r7_test.check_run(f.run,4,4);
      select completed_at-f.due into strict lag from trivia_private.estimate_games where run_id=f.run;
      if lag<interval '0' or lag>interval '15 seconds' then raise exception 'Settlement lag %',lag; end if;
      if (select count(*) from cron.job_run_details d join cron.job j using(jobid)
          where j.jobname='settle-final-estimates' and d.status='succeeded' and d.start_time>=f.due)<2 then
        raise exception 'Two unattended job executions required';
      end if;
      raise notice 'Unattended settlement lag %',lag;
    end $verify$;
  `);
  await testTransactionRaces(sql);
  await sql("select r7_test.check_run(run,4,4) from r7_test.runs where room='silent'");
  console.log("PASS unattended estimate settlement and two scheduler ticks");
}

export async function testTransactionRaces(sql) {
  await sql("insert into r7_test.runs(room,run) values('busy',r7_test.play('busy',2,2))");
  const rooms="trivia_private.party_rooms where guild_id='99127000000' and instance_id='busy'";
  // The background reader must skip the locked row. The explicit lock at
  // the end of the second transaction proves both transactions overlap.
  await race(sql, `select id from ${rooms} for update;`,
    `select trivia_private.settle_final_estimates();
     select trivia_private.clear_idle_parties();
     select id from ${rooms} for update;`);
  await race(sql, `
     update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second'
       where instance_id='busy' and phase='estimate_guesses';
     select r7_test.act('busy',1,'view');`, `select r7_test.act('busy',2,'join');`);
  await sql(`
    select trivia_private.settle_final_estimates();
    select r7_test.check_run(run,2,2) from r7_test.runs where room='busy';
  `);
  console.log("PASS concurrent cleanup, poll and rejoin");
  await sql(`
    select r7_test.act('roster',i,'join') from generate_series(1,3) i;
    select r7_test.act('roster',1,'mode',2);
  `);
  // Three eligible seats become two while the host is waiting on a deck.
  // A simple multiplayer-versus-solo check would miss this change.
  await race(sql,`
    select pg_advisory_xact_lock(hashtextextended('give_or_take:99127000000',0));
    delete from trivia_private.daily_server_members where guild_id='99127000000'
      and player_id=(select player from r7_test.players where n=3);`,`
    do $verify$ begin
      perform r7_test.act('roster',1,'start',2);
      raise exception 'Started with reduced roster';
    exception when sqlstate 'PT409' then null;
    end $verify$;`);
  await sql(`do $verify$ begin
    if (select phase from trivia_private.party_rooms where instance_id='roster') is distinct from 'lobby'
       or exists(select from trivia_private.estimate_rounds q join trivia_private.party_rooms r on r.id=q.room_id
                 where r.instance_id='roster') then raise exception 'Deck or roster changed'; end if;
    perform r7_test.act('roster',1,'start',2);
  end $verify$;`);
  console.log("PASS membership change during deal rejected, fresh two-player start accepted");

  const account="select set_config('request.jwt.claim.sub',player::text,false) from r7_test.players where n=17;";
  await sql(`${account}
    create table r7_test.solo as select (public.start_solo_game('rush_60','science')->>'run_id')::uuid as id,
      gen_random_uuid() as request;`);
  const pass="public.submit_solo_answer(s.id,1,null,s.request)";
  await race(sql, `${account} select ${pass} from r7_test.solo s;`,`
    ${account}
    do $verify$ begin
      if (select (${pass}->>'idempotent_replay')::boolean from r7_test.solo s) is not true then
        raise exception 'Lost Pass reply caused a new grade';
      end if;
      begin
        perform public.submit_solo_answer(s.id,1,0,gen_random_uuid()) from r7_test.solo s;
        raise exception 'Conflicting tab accepted';
      exception when raise_exception then
        if sqlerrm<>'Answer does not match the current question' then raise; end if;
      end;
    end $verify$;`);
  await sql(`do $verify$ begin
    if (select count(*) from public.game_run_answers a join r7_test.solo s on a.run_id=s.id)<>1
       or exists(select from public.game_run_answers a join r7_test.solo s on a.run_id=s.id
                  where a.selected_index is not null or a.request_id<>s.request)
       then raise exception 'Incorrect Solo grade'; end if;
  end $verify$;`);
  console.log("PASS competing timed Solo requests, one authoritative Pass");
}
