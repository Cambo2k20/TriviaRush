import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = name => JSON.parse(readFileSync(new URL("../data/" + name + ".json", import.meta.url)));
const { categories, sources } = read("questions");
const keys = categories.flatMap(({ id }) => read("categories/" + id)
  .filter(row => sources[row[6]].added_on === "2026-12-22" && sources[row[6]].batch_order === 1)
  .map(row => row[0]));

async function additions(db) {
  return (await db.query(`select question_key, category_id, difficulty, question_text, answers,
      correct_index, source_name, source_url, verified_at, is_active
    from public.trivia_questions where question_key = any($1) order by question_key`, [keys])).rows;
}

// Remove just this release from the local seed before replaying earlier upgrades.
export async function prepareHardQuestions(db) {
  const expected = await additions(db);
  assert.equal(expected.length, 280);
  assert.ok(expected.every(card => card.difficulty === "hard" && card.is_active));
  await db.query("delete from public.trivia_questions where question_key = any($1)", [keys]);
  return expected;
}

export async function testHardQuestions(db, sql, expected) {
  const snapshot = async () => (await db.query(`
    select count(*)::int as total, md5(string_agg(to_jsonb(q)::text, '' order by id)) as digest
    from public.trivia_questions q where question_key <> all($1)`, [keys])).rows[0];
  const before = await snapshot();
  assert.equal(before.total, 1600);

  // Reject a conflicting last card without leaving the other 279 behind.
  await db.exec(`insert into public.trivia_questions (question_key, category_id, difficulty,
    question_text, answers, correct_index, source_name, source_url, verified_at, is_active)
    select 'star_wars-120', category_id, difficulty, 'Has another editor reserved this question?',
      answers, correct_index, source_name, source_url, verified_at, true
    from public.trivia_questions where question_key = 'star_wars-100'`);
  await assert.rejects(db.exec(sql), /star_wars-120 differs from the reviewed batch/);
  const conflict = await additions(db);
  assert.equal(conflict.length, 1);
  assert.equal(conflict[0].question_text, "Has another editor reserved this question?");
  await db.exec("delete from public.trivia_questions where question_key = 'star_wars-120'");

  await db.exec(sql);
  assert.deepEqual(await additions(db), expected);
  const ids = async () => (await db.query(`select id from public.trivia_questions
    where question_key = any($1) order by question_key`, [keys])).rows.map(row => row.id);
  const first = await ids();
  await db.exec(sql);
  assert.deepEqual(await ids(), first);
  assert.deepEqual(await additions(db), expected);
  assert.deepEqual(await snapshot(), before);
  const { rows } = await db.query(`select category_id, count(*)::int as hard
    from public.trivia_questions where is_active and difficulty = 'hard' group by category_id`);
  assert.equal(rows.length, 15);
  assert.ok(rows.every(r => r.hard === 40));

  // A server that has seen the original bank should immediately draw the new hard cards.
  await db.exec("begin");
  try {
    const guild = "923456789012345670";
    const { rows: [room] } = await db.query(`insert into trivia_private.party_rooms (guild_id, instance_id)
      values ($1, 'hard-expansion') returning id`, [guild]);
    await db.query(`insert into trivia_private.party_seen (guild_id, question_id, seen_at)
      select $1, id, now() - interval '1 day' from public.trivia_questions
      where difficulty = 'hard' and question_key <> all($2)`, [guild, keys]);
    const fresh = new Set(first.map(String));
    for (const { category_id } of rows) {
      const { rows: [{ deck }] } = await db.query(
        "select trivia_private.party_deck($1, $2) as deck", [room.id, category_id]);
      assert.deepEqual(deck.map(c => c.difficulty), ["easy", "medium", "hard"]);
      assert.ok(fresh.has(String(deck[2].id)), category_id);
    }
    const { rows: [{ ladder }] } = await db.query(
      "select trivia_private.climb_deck($1) as ladder", [room.id]);
    // The Climb uses position for difficulty. Steps 9–12 and the last swap are hard.
    assert.equal(ladder.length, 15);
    const hard = [...ladder.slice(8, 12), ladder[14]];
    assert.equal(new Set(hard.map(c => c.id)).size, 5);
    assert.ok(hard.every(c => fresh.has(String(c.id))));
  } finally {
    await db.exec("rollback");
  }
  console.log("PASS 280 new cards, 40 hard per category, atomic upgrade and fresh draws in both party modes");
}
