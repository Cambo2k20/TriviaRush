import assert from "node:assert/strict";
import { partyFixture } from "./party-mastery-test.mjs";

// Play through the real state machine. Only the test owner sees the local
// answer key. Private replies must not carry the event or another player's data.
export async function testAchievementEvents(db) {
  await db.exec("begin");
  try {
    const party = await partyFixture(db);
    const { one, people: [host, guest, third], start, call, tick, card } = party;
    const events = async player => (await db.query(
      "select * from trivia_private.achievement_events where player_id=$1 order by seq", [player.id])).rows;
    const duel = [host, guest];
    const rush = async (s, players, answers) => {
      for (let i=0; i<40 && s.phase!=="final"; i++) {
        assert.equal(s.achievements, undefined);
        if (s.phase !== "question") {
          s = await tick();
          continue;
        }
        const { right, wrong } = await card(s);
        const question = s;
        for (const p of players) {
          s = await call(p,"answer",question,answers(p,question.number) ? right : wrong);
          assert.equal(s.achievements, undefined);
        }
      }
      assert.equal(s.phase,"final");
      assert.doesNotMatch(JSON.stringify([s.players,s.session]), /achievements|goal_|sole_last|achievement_version/);
      return s;
    };
    const ids = s => s.achievements.titles.map(t => t.id);
    const { exposed } = await one(`select exists (
      select 1 from unnest(array['anon','authenticated','service_role']) rol
      where has_table_privilege(rol,'trivia_private.achievement_events','SELECT,INSERT,UPDATE,DELETE')
         or has_table_privilege(rol,'trivia_private.achievement_settings','SELECT,INSERT,UPDATE,DELETE')
         or has_function_privilege(rol,'trivia_private.save_achievement_event(uuid,uuid,text,date,jsonb)','execute')
         or has_function_privilege(rol,'trivia_private.process_achievement_events(uuid)','execute')
    ) exposed`);
    assert.equal(exposed,false);
    await db.exec("update trivia_private.achievement_settings set tracking=false");
    const old = await start(0,duel);
    await db.exec("update trivia_private.achievement_settings set tracking=true");
    assert.equal((await rush(old,duel,p=>p===host)).achievements,undefined);
    assert.deepEqual(await events(host),[]);

    // With R2 paused a legitimate result still grants titles and progress.
    const comeback = await rush(await start(0,duel),duel,(p,n)=> (p===host)===(n>3));
    assert.equal(comeback.reward,undefined);
    assert.deepEqual(ids(comeback),["ach_comeback","ach_perfect","ach_roll"]);
    assert.deepEqual(ids(await call(guest)),["ach_perfect"]);
    assert.deepEqual((await call(host)).achievements,comeback.achievements);
    const [win] = await events(host);
    assert.equal(win.facts.sole_last,true);
    assert.equal(win.facts.hard,2);
    assert.equal(win.facts.hits,6);
    assert.equal(win.facts.answered,9);
    assert.equal(win.facts.outright,true);
    assert.equal(win.attempts,1);
    assert.doesNotMatch(JSON.stringify(win.facts),/prompt|choice|correct_answer|player_id/);

    const trio = [host,guest,third];
    const tied = await rush(await start(0,trio),trio,(p,n)=>n<=3?p===guest:p===third);
    assert.equal(tied.number,9);
    assert(!ids(await call(third)).includes("ach_comeback"));
    assert.equal((await events(third))[0].facts.sole_last,false);

    // Force a transient fault after the game has been graded. Results still
    // open, ordinary coins settle and a later replay applies the unlock once.
    await db.exec(`select trivia_private.set_earnings_enabled(true);
      create function pg_temp.interrupt_event() returns trigger language plpgsql as $$
      begin raise exception 'Simulated interruption'; end $$;
      create trigger interrupt_event before insert on trivia_private.achievement_counters
        for each row execute function pg_temp.interrupt_event();`);
    const race = await rush(await start(0,duel),duel,p=>p===guest);
    assert.equal(race.reward.total,20);
    assert.equal(race.achievements,undefined);
    const stuck = (await events(guest)).at(-1);
    assert.equal(stuck.last_error_code,"P0001");
    await db.exec(`drop trigger interrupt_event on trivia_private.achievement_counters;
      update trivia_private.achievement_events set retry_at=clock_timestamp() where processed_at is null;
      select trivia_private.retry_wallet_completions();
      select trivia_private.retry_wallet_completions();`);
    assert.equal((await events(guest)).at(-1).attempts,2);
    const repaired = await call(guest);
    assert(ids(repaired).includes("ach_roll"));
    assert.equal(repaired.reward.total,72);
    assert.equal((await one("select count(*)::int n from trivia_private.achievement_events where processed_at is null")).n,0);

    const active = await start(1,[host]);
    await call(host,"leave",active);
    const exit = (await events(host)).at(-1);
    assert.equal(exit.mode,"solo_climb");
    assert.equal(exit.facts.left,true);
    assert.equal(exit.facts.eligible,false);
    await db.query("delete from auth.users where id=$1",[host.id]);
    assert.deepEqual(await events(host),[]);
    console.log("PASS R5 real RPCs, first-round ranks, privacy, version pinning, retries, solo exit and deletion");
  } finally {
    await db.exec("rollback");
  }
}
