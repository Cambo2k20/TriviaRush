import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { partyFixture } from "./party-mastery-test.mjs";

// The baseline supplies a local database. Every group starts with clean
// profiles. Only ordinary R2 earnings are exercised. Goals stay in preview.
export async function testR5e(db) {
  const runs = process.env.R5E_SOAK === "1"
    ? [[2,20], [4,20], [4,0], [6,5], [16,5]]
    : [[2,5], [4,0], [6,1], [16,1]];
  for (const [seats, races] of runs) {
    await db.exec("begin");
    try {
      const party = await partyFixture(db, seats + 1);
      const { one, people } = party;
      assert.equal((await one("select start_day from trivia_private.goal_settings")).start_day, null);
      await db.exec("select trivia_private.set_earnings_enabled(true)");
      if (races) await rushSeries(party, races);
      else await climbHandover(db, party);
      const { paid, pending, discrepancies } = await one(`
        select exists (select from trivia_private.goal_claims where player_id=any($1)
                       and (coins<>0 or receipt_id is not null)) paid,
          exists (select from trivia_private.achievement_events where player_id=any($1)
                  and processed_at is null) pending,
          exists (select from trivia_private.wallet_discrepancies() where player_id=any($1)) discrepancies`,
        [people.map(p => p.id)]);
      assert.deepEqual([paid, pending, discrepancies], [false, false, false]);
    } finally {
      await db.exec("rollback");
    }
  }
  console.log("PASS R5e repeated races, 4-player captain handover, 6/16 finishes, private XP, preview goals and rematches");
}

function privateResult(s, coins, xp) {
  assert.equal(s.phase, "final");
  assert.equal(s.reward.pending, false);
  assert.equal(s.reward.total, coins);
  assert.equal(s.category_xp.total_xp_awarded, xp);
  const board = s.achievements.goals;
  assert.equal(board.payouts, false);
  assert.equal(board.goals.length, 3);
  assert.ok(board.goals.every(g => g.status === (g.current === g.target ? "complete" : "open")));
  assert.doesNotMatch(JSON.stringify([s.players, s.session]), /reward|wallet|achievement|goal|category_xp/);
}

function spectator(s) {
  assert.equal(s.players.find(p => p.seat === s.me).playing, false);
  for (const field of ["reward", "category_xp", "achievements", "coin_preview"]) {
    assert.equal(s[field], undefined, field);
  }
}

// Also used by the optional longer, timed run. Force phase deadlines, never
// player scores. One perfect player makes the 2–0 result independent of lag.
export async function rushSeries(party, games) {
  const { call, tick, card, start, one, people, awards } = party;
  const team = people.slice(0, -1);
  const [host, friend] = team;
  const watcher = people.at(-1);
  const seen = new Set();
  let s = await start(0, team);
  spectator(await call(watcher, "join"));
  const winner = s.me;
  const days = new Map();
  for (let game = 1; game <= games; game++) {
    if (game > 1) {
      const final = s;
      const vote = await call(host, "again", final);
      assert.equal((await call(host, "again", final)).rematch.ready, 1);
      assert.equal((await call(host, "withdraw", vote)).rematch.ready, 0);
      for (const p of team) s = await call(p, "again", final);
      assert.equal((await call(friend, "again", final)).step, s.step);
      assert.ok(s.players.every(p => p.score === 0 && p.hits === 0));
    }
    assert.equal(s.phase, "pick");
    assert.equal(s.players.filter(p => p.playing).length, team.length);
    let score = 0;
    for (let n = 1; n <= 6; n++) {
      if (s.phase === "standings") s = await tick();
      if (s.phase === "pick") s = await tick();
      const question = await tick();
      assert.equal(question.phase, "question");
      assert.equal(question.number, n);
      const { id, right, wrong } = await card(question);
      assert.ok(id && !seen.has(id), "Repeated card before the fresh pool ran out");
      seen.add(id);
      const locked = await call(host, "answer", question, right);
      assert.equal(locked.phase, "question");
      assert.equal((await call(host, "answer", question, wrong)).mine, right);
      const watching = await call(watcher);
      spectator(watching);
      assert.equal(watching.question.answer, null);
      assert.equal(watching.mine, null);
      const row = watching.players.find(p => p.seat === winner);
      assert.ok(row.locked);
      for (const field of ["choice", "points", "ms"]) assert.equal(row[field], undefined);
      assert.equal(row.score, score);
      for (const p of team.slice(1)) s = await call(p, "answer", question, wrong);
      assert.equal(s.phase, "reveal");
      const hit = s.players.find(p => p.seat === winner);
      score += 225 - Math.floor(hit.ms / 150) + (n % 3 === 0 ? 50 : 0);
      assert.equal(hit.score, score);
      if (n % 3 === 0) s = await tick();
    }
    const day = s.achievements.goals.day;
    privateResult(s, days.has(day) ? 47 : 72, 100);
    const today = 1 + (days.get(day) ?? 0);
    days.set(day, today);
    // A sweep earns six hits but cannot cover both multiplayer modes in set B.
    const offset = (Date.parse(day) - Date.parse("2026-12-26")) / 86400000;
    const targets = [[1,6,Math.min(2,today)], [5,3,1], [Math.min(2,today),2,6]];
    const goals = s.achievements.goals.goals;
    assert.deepEqual(goals.map(g => g.id), ["play","knowledge","together"]);
    assert.deepEqual(goals.map(g => g.current), targets[(offset % 3 + 3) % 3]);
    assert.equal(s.session.length, team.length);
    assert.deepEqual(s.session[0], { seat: winner, wins: game, games: game, accuracy: 100, best: 6 });
    assert.ok(s.session.slice(1).every(p => p.games === game && !p.wins && !p.accuracy));
    assert.equal(await awards(), 6 * team.length);
    assert.deepEqual((await call(host)).achievements, s.achievements);
    privateResult(await call(friend), 20, 0);
    spectator(await call(watcher));
    const totals = await one(`select balance::int,
        (select count(*)::int from trivia_private.wallet_completions where player_id=$1) finishes,
        (select count(*)::int from trivia_private.achievement_events where player_id=$1) events
      from trivia_private.wallets where player_id=$1`, [host.id]);
    assert.deepEqual(totals, {balance: 47 * game + 25 * days.size, finishes: game, events: game});
    const titles = s.achievements.titles.map(t => t.id);
    assert.equal(titles.includes("ach_perfect"), game === 1);
    assert.equal(titles.includes("ach_roll"), game === 1);
    assert.equal(titles.includes("ach_enemy"), game === 5);
    assert.equal(titles.includes("ach_quick"), game === 5);
  }
  assert.equal(seen.size, games * 6);
}

async function climbHandover(db, { call, tick, card, start, people, awards }) {
  const [a,b,c,d,watcher] = people;
  const team = [a,b,c,d];
  let s = await start(1, team);
  spectator(await call(watcher, "join"));
  const original = s;
  await call(d, "suggest", s, 1);
  s = await call(a, "swap", s);
  assert.deepEqual(s.climb.suggestions, {});
  assert.equal((await call(a, "swap", original)).step, s.step);
  assert.ok(Date.parse(s.deadline) >= Date.parse(original.server_now) + 45000);
  const right = (await card(s)).right;
  await call(a, "suggest", s, right);
  await db.query("update trivia_private.party_seats set seen=clock_timestamp()-interval '18 seconds' where seat=$1", [s.me]);
  s = await call(b);
  assert.equal(s.host, s.me);
  assert.equal(s.picker, s.me);
  assert.equal(s.question.answer, null);
  a.client = randomUUID();
  const returned = await call(a, "join");
  assert.equal(returned.mine, right);
  assert.equal(returned.picker, s.me);
  s = await call(b, "fifty", s);
  assert.equal(s.climb.removed.length, 1);
  assert.ok(!s.climb.removed.includes(right));
  assert.equal(s.deadline, returned.deadline);

  for (const captain of [b,c,d,a]) {
    const turn = await call(captain);
    assert.equal(turn.me, turn.picker);
    const q = await card(turn);
    s = turn;
    if (captain === c) {
      s = await call(c, "chance", turn);
      await call(a, "suggest", s, q.right);
      await call(c, "suggest", s, q.wrong);
      const retry = await call(c, "lock", s, q.wrong);
      assert.equal(retry.phase, "question");
      assert.equal(retry.question.answer, null);
      assert.deepEqual(retry.climb.removed, [q.wrong]);
      assert.deepEqual(retry.climb.suggestions, {});
      assert.equal((await call(c, "lock", s, q.wrong)).step, retry.step);
      assert.equal(await awards(), 0);
      s = retry;
    }
    await call(captain, "suggest", s, q.right);
    const result = await call(captain, "lock", s, q.right);
    assert.equal(result.climb.result, "hit");
    s = await tick();
  }
  assert.equal(s.climb.safe, 100);
  assert.deepEqual(s.climb.used, ["swap","fifty","chance"]);
  const final = await call(b, "bank", s);
  assert.equal(final.climb.points, 100);
  assert.deepEqual((await call(b, "bank", s)).reward, final.reward);
  for (const [i,p] of team.entries()) {
    const result = await call(p);
    privateResult(result, 10, [30,10,0,10][i]);
    assert.deepEqual(result.achievements.titles.map(t => t.id), ["ach_rookie"]);
  }
  spectator(await call(watcher));
  assert.equal(await awards(), 6);
}
