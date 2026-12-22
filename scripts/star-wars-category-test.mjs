import assert from "node:assert/strict";

async function cards(db) {
  return (await db.query(`
    select question_key, difficulty, question_text, answers, correct_index,
           source_name, source_url, verified_at, is_active
    from public.trivia_questions where category_id = 'star_wars' order by question_key`)).rows;
}

// Simulate upgrading the previous bank before any other fixtures can deal new cards.
export async function prepareStarWars(db) {
  const expected = await cards(db);
  assert.equal(expected.length, 100);
  assert.deepEqual(["easy", "medium", "hard"].map(tier =>
    expected.filter(row => row.difficulty === tier).length), [35, 45, 20]);
  assert.equal(new Set(expected.map(row => row.answers[row.correct_index])).size, 100);
  await db.exec(`delete from public.trivia_questions where category_id = 'star_wars';
    delete from public.question_categories where id = 'star_wars'`);
  return expected;
}

export async function testStarWars(db, sql, expected) {
  const snapshot = async () => (await db.query(`
    select md5(string_agg(to_jsonb(q)::text, '' order by id)) as digest
    from public.trivia_questions q where category_id <> 'star_wars'`)).rows[0].digest;
  const before = await snapshot();
  await db.exec(`insert into public.question_categories (id,label,sort_order,icon_key,color,is_active)
    values ('star_wars','Different topic',150,'sabres','#FFE25C',true)`);
  await assert.rejects(db.exec(sql), /Star Wars category differs/);
  assert.equal((await cards(db)).length, 0);
  await db.exec("delete from public.question_categories where id = 'star_wars'");

  // A late conflict must also roll back the category and all preceding inserts.
  await db.exec(`insert into public.trivia_questions (question_key,category_id,difficulty,
      question_text,answers,correct_index,source_name,source_url,verified_at,is_active)
    select 'star_wars-100',category_id,difficulty,'Has an editor already used this key?',
      answers,correct_index,source_name,source_url,verified_at,true
    from public.trivia_questions where question_key = 'myth_001'`);
  await assert.rejects(db.exec(sql), /star_wars-100 differs/);
  assert.equal((await cards(db)).length, 0);
  assert.equal((await db.query("select * from public.question_categories where id='star_wars'")).rows.length, 0);
  await db.exec("delete from public.trivia_questions where question_key='star_wars-100'");

  await db.exec(sql);
  const ids = async () => (await db.query(`select id from public.trivia_questions
    where category_id='star_wars' order by question_key`)).rows;
  const original = await ids();
  assert.deepEqual(await cards(db), expected);
  await db.exec(sql);
  assert.deepEqual(await ids(), original);
  assert.deepEqual(await cards(db), expected);
  assert.equal(await snapshot(), before);

  const { rows: [category] } = await db.query(`select * from public.get_question_categories()
    where category_id='star_wars'`);
  assert.equal(category.label, "Star Wars");
  assert.equal(category.icon_key, "sabres");
  assert.equal(Number(category.question_count), 100);
  const { rows } = await db.query(`select item->>'difficulty' as tier, item->>'category' as category
    from jsonb_array_elements(trivia_private.party_deck(gen_random_uuid(), 'star_wars')) as item`);
  assert.deepEqual(rows.map(r => r.tier), ["easy", "medium", "hard"]);
  assert.ok(rows.every(r => r.category === "Star Wars"));
  console.log("PASS Star Wars adds the reviewed category atomically, preserves existing cards and deals all tiers");
}
