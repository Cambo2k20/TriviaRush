// Standalone reproductions for docs/qa-r5e.md. Run with
// node --test scripts/r5e-diagnostics.mjs
// These assert the intended behaviour and fail on the affected build.
import assert from "node:assert/strict";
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

// Feed actual RPC snapshots to the shipped renderers. Poll explicitly so a
// teammate's change can be delivered between focusing and pressing a button.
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

scenario("QA01 · Climb tallies match the connected suggestions at timeout", async ({people, start, call, card, tick}) => {
  const [a,b,c,d] = people;
  const turn = await start(1, [a,b,c,d]);
  const { right, wrong } = await card(turn);
  await call(b, "suggest", turn, right);
  const lost = await call(c, "suggest", turn, right);
  await call(d, "suggest", turn, wrong);
  const before = await call(a);
  await call(b, "leave");
  await db.query("update trivia_private.party_seats set seen=clock_timestamp()-interval '18 seconds' where seat=$1", [lost.me]);
  const afterDrop = await call(a);
  const result = await tick();
  assert.equal(result.climb.chosen, wrong, "Only one connected teammate voted");
  await show(before, async ({find, respond, poll, until, doc}) => {
    const tally = i => find(".pr-option:nth-child(" + (i+1) + ") .cl-tally")?.textContent || "";
    assert.equal(tally(right), "2 picks");
    respond(afterDrop);
    poll();
    await until(() => doc.querySelectorAll("#partyPlayers .away").length === 2);
    assert.deepEqual([tally(right), tally(wrong)], ["", "1 pick"]);
  });
});

scenario("QA02 · A lapsed membership cannot decide the starting mode", async ({people, start, call, tick, card}) => {
  const [a,b,c] = people;
  const turn = await start(1, [a,b,c]);
  const { wrong } = await card(turn);
  await call(a, "suggest", turn, wrong);
  await call(a, "lock", turn, wrong);
  const lobby = await call(a, "back", await tick());
  await call(c, "mode", lobby, 1);
  await db.query("update trivia_private.daily_server_members set expires_at=clock_timestamp()-interval '1 second' where player_id=$1", [c.id]);
  const current = await call(a);
  const game = await call(a, "start", current, Number(current.mode === "climb"));
  assert.equal(game.players.filter(p => p.playing).length, 2);
  assert.deepEqual([current.votes, current.mode, game.mode], [[0,0], "rush", "rush"]);
});

scenario("QA03 · Equip title remains usable after my rematch vote and withdrawal", async ({people, start, call, tick, card}) => {
  const [a,b] = people;
  let s = await start(1, [a,b]);
  for (const captain of [a,b,a,b]) {
    const { right } = await card(s);
    await call(captain, "suggest", s, right);
    await call(captain, "lock", s, right);
    s = await tick();
  }
  const final = await call(a, "bank", s);
  const voted = await call(a, "again", final);
  const withdrawn = await call(a, "withdraw", final);
  await show(final, async ({find, respond, until}) => {
    const disabled = () => find(".new-award button").disabled;
    assert.equal(disabled(), false);
    respond(voted);
    find("[data-party=again]").click();
    await until(() => find("[data-party=withdraw]"));
    const afterVote = disabled();
    respond(withdrawn);
    find("[data-party=withdraw]").click();
    await until(() => find("[data-party=again]"));
    assert.deepEqual([afterVote, disabled()], [false, false]);
  });
});

scenario("QA04 · A teammate suggestion preserves focus on a captain confirmation", async ({people, start, call, card}) => {
  const [a,b] = people;
  const turn = await start(1, [a,b]);
  await call(b, "suggest", turn, (await card(turn)).right);
  const next = await call(a);
  await show(turn, async ({find, doc, until, respond, poll}) => {
    find("[data-party=swap]").click();
    assert.equal(doc.activeElement.dataset.party, "confirm");
    respond(next);
    poll();
    await until(() => find(".cl-tally"));
    assert.equal(doc.activeElement.dataset.party, "confirm");
  });
});
