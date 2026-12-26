// Focused QA01/QA02 regressions. Run: node --test scripts/party-eligibility-test.mjs
// The database is disposable PGlite; the UI consumes real RPC snapshots.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { JSDOM } from "jsdom";
import { partyFixture } from "./party-mastery-test.mjs";

const db = new PGlite();
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
before(async () => {
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  for (const file of readdirSync(new URL("../supabase/migrations/", import.meta.url)).sort()) {
    if (!file.endsWith(".sql") || file === "20261128202202_finalise_overdue_solo_runs.sql") continue;
    await db.exec(read("supabase/migrations/" + file));
  }
  await db.exec(read("supabase/seed.sql"));
});
after(() => db.close());

function scenario(name, run) {
  test(name, async () => {
    await db.exec("begin");
    try {
      await run(await partyFixture(db));
    } finally {
      await db.exec("rollback");
    }
  });
}

// Feed actual RPC snapshots to the shipped renderers, including presence-only polls.
async function show(initial, check) {
  const { window: w } = new JSDOM(read("index.html"), {
    url: "https://example.test/", runScripts: "outside-only", pretendToBeVisual: true
  });
  const doc = w.document;
  w.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  w.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  w.scrollTo = () => {};
  const find = selector => doc.querySelector("#partyStage " + selector);
  const until = async predicate => {
    for (let i = 0; i < 200; i++) {
      if (predicate()) return;
      await wait(5);
    }
    assert.fail("Party UI did not reach the requested phase");
  };
  let data = initial;
  try {
    for (const name of ["achievement-ui","the-climb","party-social","party-competition","server-membership","party-rush"]) {
      w.eval(read(name + ".js"));
    }
    const game = w.createPartyRush({
      getContext: () => ({ sdk: { guildId: "guild", instanceId: "test", commands: {} }, user: { id: "local" } }),
      request: async () => ({ data: structuredClone(data) }),
      mastery: { renderResult: (slot, snapshot) => w.TriviaRushAchievements.result(slot, snapshot, async () => ({})) }
    });
    game.open();
    await until(() => find(".pr-body"));
    await check({ find, doc, until, respond: next => { data = next; },
      poll: () => doc.dispatchEvent(new w.Event("visibilitychange")) });
  } finally {
    w.close();
  }
}

const expire = p => db.query("update trivia_private.daily_server_members set expires_at=clock_timestamp() where player_id=$1", [p.id]);
const renew = p => db.query(`select public.confirm_daily_server_member(user_id,discord_user_id,'971560030821')
  from public.discord_links where user_id=$1`, [p.id]);
const lapsePresence = seat => db.query("update trivia_private.party_seats set seen=clock_timestamp()-interval '18 seconds' where seat=$1", [seat]);
async function rejected(action, code) {
  await db.exec("savepoint reject_action");
  try { await assert.rejects(action, {code}); }
  finally { await db.exec("rollback to savepoint reject_action; release savepoint reject_action"); }
}
async function returnToLobby({people, start, call, card, tick}, roster) {
  const host = people[0];
  const turn = await start(1, roster);
  const { wrong } = await card(turn);
  await call(host, "suggest", turn, wrong);
  await call(host, "lock", turn, wrong);
  return call(host, "back", await tick());
}

scenario("QA01 · presence-only changes remove and restore live suggestions, with a matching tie when the captain has no suggestion", async ({people, start, call, card, tick}) => {
  const [a,b,c,d,watcher] = people;
  const turn = await start(1, [a,b,c,d]);
  const { right, wrong } = await card(turn);
  await call(watcher, "join");
  await rejected(() => call(watcher, "suggest", turn, right), "PT409");
  const bState = await call(b, "suggest", turn, right);
  const cState = await call(c, "suggest", turn, right);
  await call(d, "suggest", turn, wrong);
  const before = await call(a);
  await call(b, "leave");
  await lapsePresence(cState.me);
  const dropped = await call(a);
  // Choices are preserved for a returning member, not counted while away.
  assert.deepEqual(dropped.climb.suggestions, before.climb.suggestions);
  const restored = await call(c);
  assert.deepEqual(restored.climb.suggestions, before.climb.suggestions);
  await show(before, async ({find, respond, poll, until, doc}) => {
    const tally = i => find(".pr-option:nth-child(" + (i+1) + ") .cl-tally")?.textContent || "";
    const rowPick = seat => doc.querySelector('#partyPlayers [data-seat="'+seat+'"] b')?.textContent;
    assert.deepEqual([tally(right), tally(wrong)], ["2 picks", "1 pick"]);
    // QA01 + QA04: a presence change redraws the tally without changing the captain's decision.
    find("[data-party=swap]").click();
    const checkConfirmation = () => {
      assert.equal(doc.activeElement, find("[data-party=confirm]"));
      assert.equal(doc.activeElement.disabled, false);
    };
    checkConfirmation();
    respond(dropped); poll();
    await until(() => doc.querySelectorAll("#partyPlayers .away").length === 2);
    assert.deepEqual([tally(right), tally(wrong), rowPick(bState.me), rowPick(cState.me)], ["", "1 pick", "", ""]);
    checkConfirmation();
    respond(await call(a)); poll();
    await until(() => tally(right) === "1 pick");
    assert.deepEqual([tally(right), tally(wrong)], ["1 pick", "1 pick"]);
    checkConfirmation();
    // Explicit leave + join restores the same playing seat and selection.
    b.client = randomUUID();
    await call(b, "join");
    respond(await call(a)); poll();
    await until(() => tally(right) === "2 picks");
    assert.equal(tally(wrong), "1 pick");
    await call(b,"leave");
    respond(await call(a)); poll();
    await until(() => tally(right) === "1 pick");
  });
  const result = await tick();
  assert.equal(result.climb.result, "timeout", "One pick each without a captain choice is a miss");
});

scenario("QA01 · a captain's chosen answer still decides a tied deadline", async ({people, start, call, card, tick}) => {
  const [a,b,c,d] = people;
  const turn = await start(1,[a,b,c,d]);
  const {right,wrong} = await card(turn);
  await call(a,"suggest",turn,right);
  await call(b,"suggest",turn,right);
  await call(c,"suggest",turn,wrong);
  await call(d,"suggest",turn,wrong);
  const result = await tick();
  assert.equal(result.climb.chosen,right);
  assert.equal(result.climb.result,"hit");
});

scenario("QA02 · expired host loses ballot, readiness, host and picker; fresh host settles a tie", async p => {
  const [a,b,c,d] = p.people;
  const lobby = await returnToLobby(p,[a,b,c,d]);
  const {call} = p;
  const aSeat = lobby.me;
  const bSeat = (await call(b,"mode",lobby,1)).me;
  const cSeat = (await call(c,"mode",lobby,0)).me;
  await call(a,"mode",lobby,0);
  await expire(a);
  const live = await call(b);
  assert.equal(live.host,bSeat);
  assert.equal(live.next_picker,bSeat);
  assert.deepEqual(live.votes,[1,1]);
  assert.equal(live.mode,"climb");
  assert.deepEqual(live.players.filter(r=>r.ready).map(r=>r.seat).sort(),[bSeat,cSeat,(await call(d)).me].sort());
  assert.ok(!live.players.some(r=>r.seat===aSeat));
  await rejected(()=>call(a,"start",lobby,0),"PT403");
  await rejected(()=>call(c,"start",live,1),"PT409");
  await rejected(()=>call(b,"start",live,0),"PT409");
  await show(live, async ({doc, find}) => {
    assert.match(doc.querySelector("#partyCount").textContent,/^3 (?:ready|\/ 16)$/);
    assert.match(find("[data-party=start]").textContent,/Start The Climb/);
    assert.ok(!doc.querySelector('#partyPlayers [data-seat="'+aSeat+'"]'));
  });
  const game = await call(b,"start",live,1);
  assert.equal(game.mode,"climb");
  assert.equal(game.host,bSeat);
  assert.equal(game.picker,bSeat);
  assert.equal(game.players.filter(r=>r.playing).length,3);
  assert.ok(!game.players.some(r=>r.seat===aSeat));
});

scenario("QA02 · renewal restores eligibility and the host ballot; an uncast host vote defaults to Rush", async p => {
  const [a,b,c,d] = p.people;
  const lobby = await returnToLobby(p,[a,b,c,d]);
  const {call} = p;
  await call(b,"mode",lobby,1);
  await call(c,"mode",lobby,0);
  const tied = await call(a);
  assert.deepEqual(tied.votes,[1,1]);
  assert.equal(tied.mode,"rush");
  await call(a,"mode",lobby,1);
  await expire(a);
  const without = await call(b);
  assert.equal(without.mode,"climb");
  assert.equal(without.players.filter(r=>r.ready).length,3);
  const dVote = await call(d,"mode",without,0);
  assert.equal(dVote.mode,"rush");
  await renew(a);
  const restored = await call(a);
  assert.equal(restored.host,lobby.me);
  assert.equal(restored.next_picker,lobby.me);
  assert.deepEqual(restored.votes,[2,2]);
  assert.equal(restored.mode,"climb");
  assert.equal(restored.vote,1);
  assert.equal(restored.players.filter(r=>r.ready).length,4);
  await rejected(()=>call(a,"start",dVote,0),"PT409");
  const game = await call(a,"start",restored,1);
  assert.equal(game.players.filter(r=>r.playing).length,4);
});

scenario("QA01/QA02 · active-game grace preserves a connected suggestion but not the next lobby", async ({people, start, call, card, tick}) => {
  const [a,b,c] = people;
  const turn = await start(1,[a,b,c]);
  const {right,wrong} = await card(turn);
  await expire(b);
  const bView = await call(b,"suggest",turn,wrong);
  assert.equal(bView.players.find(r=>r.seat===bView.me).online,true);
  await call(c,"suggest",turn,right);
  await show(await call(a), async ({find}) => {
    assert.equal(find(".pr-option:nth-child("+(wrong+1)+") .cl-tally").textContent,"1 pick");
    assert.equal(find(".pr-option:nth-child("+(right+1)+") .cl-tally").textContent,"1 pick");
  });
  assert.equal((await tick()).climb.result,"timeout");
  const final = await tick();
  const lobby = await call(a,"back",final);
  assert.equal(lobby.players.filter(r=>r.ready).length,2);
  assert.ok(!lobby.players.some(r=>r.seat===bView.me));
  await rejected(()=>call(b,"view"),"PT403");
  await renew(b);
  assert.equal((await call(b)).players.filter(r=>r.ready).length,3);
});

scenario("QA02 · private helpers are not executable from client roles", async ({one}) => {
  for (const role of ["anon","authenticated","service_role"]) {
    const r = await one(`select has_function_privilege($1,'trivia_private.party_lobby_seats(uuid,text,timestamptz)','execute') seats,
      has_function_privilege($1,'trivia_private.party_lobby_ballot(uuid,text,timestamptz)','execute') ballot`,[role]);
    assert.deepEqual(r,{seats:false,ballot:false});
  }
});

scenario("QA02 · a lapsed ballot cannot change Rush selection or the actual Rush start", async p => {
  const [a,b,c] = p.people;
  const lobby = await returnToLobby(p,[a,b,c]);
  const {call} = p;
  await call(c,"mode",lobby,1);
  await expire(c);
  const live = await call(a);
  assert.deepEqual(live.votes,[0,0]);
  assert.equal(live.mode,"rush");
  const game = await call(a,"start",live,0);
  assert.equal(game.mode,"rush");
  assert.equal(game.phase,"pick");
  assert.equal(game.players.filter(r=>r.playing).length,2);
  assert.equal((await call(b)).mode,"rush");
});
