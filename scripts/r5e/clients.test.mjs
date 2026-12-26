// From the repository root after npm ci, run node --test scripts/r5e/clients.test.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { initialise } from "./database.mjs";
import { playClimb, playRush } from "./scenarios.mjs";

// Each invocation gets a fresh database. PGlite serialises transactions.
// See native.mjs for a repeat with overlapping PostgreSQL transactions.
const native = process.env.R5E_NATIVE === "1";
const db = native
  ? await import("./native.mjs").then(m => m.nativeDatabase())
  : new PGlite();
before(() => initialise(db));
after(() => db.close());

test("Two players recover a lost answer, withdraw, rematch and earn once per race", t => playRush(t, db, 2));
test("Four players rotate picks across a rematch without admitting the watcher", t => playRush(t, db, 4));
test("A four-player Climb survives captain handover, device replacement and a lost bank reply", t => playClimb(t, db));
for (const size of [6, 16]) {
  test(size + " competitors finish a race with a late watcher and retries", t => playRush(t, db, size));
}

if (native) test("Independent transactions overlapped on local PostgreSQL", t => {
  t.diagnostic("Local port " + db.port + " · peak concurrent transactions " + db.peak);
  assert.ok(db.peak > 1);
});
