import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const prior = JSON.parse(readFileSync(new URL("./r5e-prior-questions.json", import.meta.url), "utf8"));
const reviewed = prior.map(row => row[0]);
assert.equal(new Set(reviewed).size, 16);
assert.equal(prior.length, reviewed.length);

export async function questionSnapshot(db) {
  const { rows } = await db.query(`select question_key, jsonb_build_array(question_key,
    category_id, difficulty, question_text, answers, correct_index, source_name, source_url,
    verified_at, is_active) as card from public.trivia_questions order by question_key`);
  return new Map(rows.map(({ question_key, card }) => [question_key, card]));
}

// Restore only the reviewed rows before running the original historical release tests.
export async function restorePriorQuestions(db, expected) {
  for (const card of prior) {
    const [key, category, difficulty, prompt, answers, correct, name, url, verified, active] = card;
    const next = expected.get(key);
    assert.ok(next, key);
    assert.deepEqual([category, difficulty, correct, active], [next[1], next[2], next[5], next[9]], key);
    assert.notDeepEqual(next, card, key);
    const { rows } = await db.query(`update public.trivia_questions set question_text = $2,
      answers = $3::jsonb, source_name = $4, source_url = $5, verified_at = $6::date
      where question_key = $1 returning id`, [key, prompt, JSON.stringify(answers), name, url, verified]);
    assert.equal(rows.length, 1, key);
  }
}

export async function testReviewedCorrections(db, sql, expected) {
  const before = await questionSnapshot(db);
  for (const row of prior) assert.deepEqual(before.get(row[0]), row, row[0]);
  const ids = async () => (await db.query("select id, question_key from public.trivia_questions order by question_key")).rows;
  const original = await ids();
  const last = reviewed.toSorted().at(-1);
  await db.exec("begin");
  try {
    await db.query("update public.trivia_questions set question_text='Unreviewed edit' where question_key=$1", [last]);
    await db.exec("savepoint attempt");
    await assert.rejects(db.exec(sql), /Unreviewed question change/);
    await db.exec("rollback to savepoint attempt");
    const after = await questionSnapshot(db);
    for (const key of reviewed) if (key !== last) assert.deepEqual(after.get(key), before.get(key), key);
  } finally {
    await db.exec("rollback");
  }
  // Existing installations can have these three exact pre-rebalance orders.
  const orders = new Map([
    ["hp_039", [0, 2, 1]], ["mcu_041", [0, 2, 1]], ["mcu_048", [1, 2, 0]]
  ]);
  const ordered = (row, order) => {
    const result = [...row];
    result[4] = order.map(index => row[4][index]);
    result[5] = order.indexOf(row[5]);
    return result;
  };
  await db.exec("begin");
  try {
    for (const [key, order] of orders) {
      const row = ordered(before.get(key), order);
      await db.query("update public.trivia_questions set answers=$2::jsonb, correct_index=$3 where question_key=$1",
        [key, JSON.stringify(row[4]), row[5]]);
    }
    await db.exec("savepoint altered");
    await db.exec("update public.trivia_questions set correct_index=(correct_index+1)%3 where question_key='hp_039'");
    await assert.rejects(db.exec(sql), /Unreviewed question change/);
    await db.exec("rollback to savepoint altered");
    await db.exec(sql);
    await db.exec(sql);
    const upgraded = await questionSnapshot(db);
    assert.deepEqual(await ids(), original);
    for (const [key, card] of expected) {
      assert.deepEqual(upgraded.get(key), orders.has(key) ? ordered(card, orders.get(key)) : card, key);
    }
  } finally {
    await db.exec("rollback");
  }
  for (let pass = 0; pass < 2; pass++) {
    await db.exec(sql);
    const result = await questionSnapshot(db);
    assert.deepEqual(await ids(), original);
    assert.equal(result.size, expected.size);
    for (const [key, card] of expected) assert.deepEqual(result.get(key), card, key);
  }
  console.log("PASS reviewed corrections, historical replay, conflict rollback, retained IDs and seed parity for", expected.size, "cards");
}
