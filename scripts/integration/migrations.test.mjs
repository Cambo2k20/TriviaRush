import assert from "node:assert/strict";
import test from "node:test";
import { checkMigrations } from "./migrations.mjs";

const shop = "20261225074614_coin_shop.sql";
const base = new Map([[shop, "a"], ["20261225061534_wallet_storage.sql", "b"]]);

test("accepts unchanged history and forward migrations in any listing order", () => {
  const current = new Map([...base, ["20261226143000_new_item.sql", "c"], ["20261226000000_r5_titles.sql", "d"]]);
  assert.deepEqual(checkMigrations(base, base), []);
  assert.deepEqual(checkMigrations(base, current), []);
  assert.deepEqual(checkMigrations(new Map(), current), []);
});

test("reports both a changed migration and a removed migration", () => {
  const errors = checkMigrations(base, new Map([[shop, "changed"]]));
  assert.equal(errors.length, 2);
  assert.match(errors[0], /coin_shop.*modified/);
  assert.match(errors[1], /wallet_storage.*removed/);
});

test("rejects a reused base version and a collision between two features", () => {
  const current = new Map([...base,
    ["20261225074614_shop_replacement.sql", "c"],
    ["20261226010000_titles.sql", "d"],
    ["20261226010000_goals.sql", "e"]
  ]);
  const errors = checkMigrations(base, current);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /Duplicate.*coin_shop.*shop_replacement/);
  assert.match(errors[1], /Duplicate.*titles.*goals/);
  assert.equal(checkMigrations(new Map(), current).length, 2);
});

test("uses the greatest published version even if the last entry is older", () => {
  const current = new Map([...base, ["20261225063000_late_merge.sql", "c"]]);
  assert.match(checkMigrations(base, current)[0], /late_merge.*20261225074614/);
});

test("rejects nested, misnamed and invalidly dated additions", () => {
  for (const name of [
    "sub/20270101000000_setup.sql", "20270101000000_.sql", "20270101000000_x.sql.bak",
    "20270229000000_missing_day.sql", "20270101240000_bad_hour.sql", "1234_short.sql"
  ]) {
    assert.match(checkMigrations(base, new Map([...base, [name, "c"]]))[0], /Invalid migration/, name);
  }
});
