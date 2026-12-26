import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { race } from "./wallet-concurrency-test.mjs";

// Exercise the frozen server result boundary independently of the question
// timers. The live game and reconnect paths are covered by R5a's fixtures.
export async function testDailyGoals(db) {
  const [a,b] = [randomUUID(),randomUUID()];
  const scalar = async (expr, params=[]) => (await db.query("select " + expr + " as value",params)).rows[0].value;
  const identify = id => scalar("set_config('request.jwt.claim.sub',$1,true)",[id]);
  const totals = board => board.goals.map(goal => goal.current);
  const statuses = board => board.goals.map(goal => goal.status);
  const wallet = () => scalar("public.get_my_wallet()");
  const board = run => scalar("trivia_private.run_goals($1,$2)",[a,run]);
  const replay = run => db.query(`select trivia_private.advance_goals(e.player_id,e.run_id,e.mode,e.day,e.facts)
    from trivia_private.achievement_events e where e.player_id=$1 and e.run_id=$2`,[a,run]);
  const paid = day => scalar(`(select coalesce(sum(coins),0)::int from trivia_private.goal_claims
    where player_id=$1 and day=$2 and receipt_id is not null)`,[a,day]);
  const save = async (day,mode,details={},units={},version=2) => {
    const id = randomUUID();
    await scalar("trivia_private.finish_rewards($1,$2,$3,$4,$5,$6)",[a,mode,id,version,units,day]);
    const facts = {eligible:true,left:false,answered:5,hits:3,medium:0,hard:0,...details};
    await scalar("trivia_private.save_achievement_event($1,$2,$3,$4,$5)",[a,id,mode,day,facts]);
    return id;
  };
  await db.exec("begin");
  try {
    await db.query("insert into auth.users(id) values ($1),($2)",[a,b]);
    await db.query("insert into public.profiles(id,display_name) values ($1,'Goal A'),($2,'Goal B')",[a,b]);
    await identify(a);
    const initial = await scalar("trivia_private.goal_board($1)",[a]);
    assert.equal(initial.payouts,false);
    assert.deepEqual(totals(initial),[0,0,0]);
    assert.deepEqual(initial.goals.map(g=>g.id),["play","knowledge","together"]);
    assert.equal(await scalar("trivia_private.goal_board($1)",[b]),null);
    await db.exec("set local role authenticated");
    assert.deepEqual((await scalar("public.get_my_titles()")).goals,initial);
    await db.exec("reset role");
    const preview = await save("2026-12-26","solo",{hits:1},{},1);
    assert.deepEqual(statuses(await board(preview)),["complete","open","open"]);
    assert.equal((await wallet()).balance,0);
    const grants = await db.query(`select r,p.proname from unnest(array['anon','authenticated','service_role']) r
      cross join pg_proc p where p.pronamespace='trivia_private'::regnamespace
      and (p.proname like '%goal%' or p.proname in ('get_my_wallet','retry_base_wallet_completions'))
      and has_function_privilege(r,p.oid,'execute')`);
    assert.deepEqual(grants.rows,[]);
    for (const table of ["goal_settings","goal_claims"]) {
      for (const role of ["anon","authenticated","service_role"]) {
        assert.equal(await scalar("has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE')",
          [role,"trivia_private."+table]),false);
      }
    }

    // Scheduling starts at the next UTC midnight. Simulate a fixed UTC date
    // inside this rolled-back fixture so all three rotations remain deterministic.
    assert.equal(await scalar("trivia_private.set_earnings_enabled(true)"),2);
    assert.equal(await scalar("trivia_private.set_goal_payouts(true) = (statement_timestamp() at time zone 'UTC')::date+1"),true);
    assert.equal(await scalar("trivia_private.set_goal_payouts(true) = (statement_timestamp() at time zone 'UTC')::date+1"),true);
    await db.exec("update trivia_private.goal_settings set start_day='2026-12-29'");
    await replay(preview);
    assert.equal(await paid("2026-12-26"),0);
    assert.equal(await scalar("trivia_private.current_wallet_version()"),2);

    const day1 = "2026-12-29";
    const first = await save(day1,"party_rush",{}, {rush_finish:1,rush_hit:3});
    const original = await board(first);
    assert.deepEqual(totals(original),[1,3,1]);
    assert.equal(original.payouts,true);
    assert.equal((await wallet()).balance,31);
    const second = await save(day1,"party_rush",{answered:9,hits:7},
      {rush_finish:1,rush_hit:7,rush_win:1,first_win:1});
    assert.deepEqual(statuses(await board(second)),["paid","paid","paid"]);
    assert.deepEqual((await board(second)).goals.map(g=>g.earnedHere),[false,true,true]);
    assert.deepEqual(await board(first),original,"A rematch cannot change the previous progress snapshot");
    await replay(second);
    await save(day1,"party_rush");
    assert.equal(await paid(day1),25);
    assert.equal((await wallet()).balance,31+94);
    const reward = await scalar("trivia_private.reward_fields($1,'participation')->'reward'",[second]);
    assert.equal(reward.total,94);
    assert.equal(reward.items.filter(i=>i.reason.startsWith("goal_")).length,2);
    assert.ok(!JSON.stringify(await board(second)).includes(a));
    await identify(b);
    assert.equal(await board(second),null);
    assert.equal((await wallet()).balance,0);
    await identify(a);

    const day2 = "2026-12-30";
    const daily = await save(day2,"daily",{answered:3,hits:2},{daily_finish:1});
    assert.deepEqual(totals(await board(daily)),[3,2,0]);
    for (const [mode,details] of [["daily",{hits:5}],["party_rush",{left:true}],
      ["party_rush",{eligible:false}],["turn_based",{}],["live_duel",{}]]) {
      assert.equal(await board(await save(day2,mode,details)),null);
    }
    const rush = await save(day2,"party_rush",{hits:2});
    assert.deepEqual(totals(await board(rush)),[5,2,1]);
    const rematch = await save(day2,"party_rush");
    assert.deepEqual(totals(await board(rematch)),[5,3,1]);
    const bank = await save(day2,"climb",{answered:0,hits:0,outcome:"bank"});
    assert.deepEqual(statuses(await board(bank)),["paid","paid","paid"]);
    assert.equal(await paid(day2),25);
    assert.equal((await wallet()).balance,31+94+30+25);

    const day3 = "2026-12-31";
    const solo = await save(day3,"solo_climb",{medium:1,hard:1});
    assert.deepEqual(totals(await board(solo)),[1,2,0]);
    await db.exec(`
      create function pg_temp.stop_goal() returns trigger language plpgsql as $$
      begin
        if new.reason='goal_play' then raise exception 'Simulated goal failure'; end if;
        return new;
      end $$;
      create trigger stop_goal before insert on trivia_private.wallet_entries
        for each row execute function pg_temp.stop_goal();`);
    const interrupted = await save(day3,"climb",{answered:6},{climb_4:1});
    assert.deepEqual(statuses(await board(interrupted)),["pending","paid","paid"]);
    const pending = await scalar("trivia_private.reward_fields($1,'participation')->'reward'",[interrupted]);
    assert.deepEqual(pending,{pending:true,total:0,items:[]});
    assert.equal(await paid(day3),20);
    assert.equal((await wallet()).pending,true);
    assert.equal((await wallet()).balance,31+94+30+25+20+10,"Base ladder still pays");
    await db.exec("drop trigger stop_goal on trivia_private.wallet_entries");
    await scalar("trivia_private.set_goal_payouts(false)");
    await scalar("trivia_private.set_earnings_enabled(false)");
    await replay(interrupted);
    await db.exec("select trivia_private.retry_wallet_completions()");
    assert.equal(await paid(day3),20,"A second finish cannot take a pending slot");
    await db.query("update trivia_private.goal_claims set retry_at=now()-interval '1 minute' where player_id=$1",[a]);
    await db.exec("select trivia_private.retry_wallet_completions(); select trivia_private.retry_wallet_completions()");
    assert.equal(await paid(day3),25);
    assert.equal((await wallet()).pending,false);
    assert.equal((await wallet()).balance,31+94+30+25+25+10);
    assert.deepEqual(statuses(await board(interrupted)),["paid","paid","paid"]);
    assert.equal((await scalar("trivia_private.reward_fields($1,'participation')->'reward'",[interrupted])).total,25);
    await db.exec("update trivia_private.goal_settings set start_day='2027-01-01'");
    const paused = await save("2027-01-01","solo_rush",{hits:6,answered:9},{},3);
    assert.deepEqual(statuses(await board(paused)),["complete","complete","open"]);
    assert.equal(await paid("2027-01-01"),0);
    assert.equal(await scalar("(select count(*)::int from trivia_private.wallet_discrepancies())"),0);
    await db.query("delete from auth.users where id=$1",[a]);
    assert.equal(await scalar("exists(select from trivia_private.goal_claims where player_id=$1)",[a]),false);
    console.log("PASS R5 daily preview, UTC rotation, personal goals, independent bonus slots, retries and day cap");
  } finally {
    await db.exec("rollback");
  }
}

// The disposable native suite waits for the second PostgreSQL connection to
// block before releasing the first. Distinct runs share a daily goal budget.
export async function testDailyGoalConcurrency(sql) {
  const player = randomUUID();
  const day = "2026-12-26";
  const finish = (run=randomUUID(), date=day) => `
    select trivia_private.complete_wallet_run('${player}','party_rush','${run}',
      trivia_private.current_wallet_version());
    select trivia_private.save_achievement_event('${player}','${run}','party_rush','${date}',
      '{"eligible":true,"left":false,"answered":6,"hits":3,"medium":1,"hard":1}');`;
  const check = (balance,count) => sql(`
    do $check$ begin
      if (select balance from trivia_private.wallets where player_id='${player}') is distinct from ${balance}
        or (select count(*) from trivia_private.goal_claims where player_id='${player}' and receipt_id is not null) <> ${count}
        or (select count(*) from trivia_private.wallet_entries where player_id='${player}' and reason like 'goal_%') <> ${count}
        or exists (select from trivia_private.wallet_discrepancies() where player_id='${player}')
      then raise exception 'Expected % goal credits, balance %', ${count}, ${balance}; end if;
    end $check$;`);
  await sql(`
    select trivia_private.set_earnings_enabled(true);
    insert into auth.users(id) values ('${player}');
    insert into public.profiles(id,display_name) values ('${player}','Goals test');
    update trivia_private.goal_settings set start_day='${day}';`);
  try {
    const retry = finish();
    await race(sql,retry,retry);
    await check(5,1);
    await race(sql,finish(),finish());
    await check(25,3);
    // The new day's +5 makes the difference between owning Mint and being
    // five coins short. The purchase waits on the existing shared wallet lock.
    await sql(`
      update trivia_private.shop_settings set spending=true;
      select trivia_private.post_wallet_entry('${player}','reward',gen_random_uuid(),'test_credit',170,1);`);
    await race(sql,finish(randomUUID(),"2026-12-29"),`
      select set_config('request.jwt.claim.sub','${player}',true);
      set local role authenticated;
      select public.buy_shop_item('mint',200,'${randomUUID()}');`);
    await check(0,4);
  } finally {
    await sql("update trivia_private.shop_settings set spending=false; select trivia_private.set_goal_payouts(false);");
  }
  console.log("PASS concurrent game replays, capped goal payments and a concurrent purchase");
}
