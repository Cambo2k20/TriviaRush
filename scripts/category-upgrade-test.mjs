import assert from "node:assert/strict";

// Fixed test fixtures only. Each upgrade is checked against the complete seed.
export function categoryUpgrade({ id, label, sort, icon, colour, tiers }) {
  const size = tiers.reduce((a, b) => a + b);
  const last = id + "-" + size;

  async function cards(db) {
    return (await db.query(`
      select question_key, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active
      from public.trivia_questions where category_id = '${id}' order by question_key`)).rows;
  }

  // Simulate upgrading the previous bank before any other fixtures can deal new cards.
  async function prepare(db) {
    const expected = await cards(db);
    assert.equal(expected.length, size);
    assert.deepEqual(["easy", "medium", "hard"].map(tier =>
      expected.filter(row => row.difficulty === tier).length), tiers);
    assert.equal(new Set(expected.map(row => row.answers[row.correct_index])).size, size);
    await db.exec(`delete from public.trivia_questions where category_id = '${id}';
      delete from public.question_categories where id = '${id}'`);
    return expected;
  }

  async function test(db, sql, expected) {
    const snapshot = async () => (await db.query(`
      select md5(string_agg(to_jsonb(q)::text, '' order by id)) as digest
      from public.trivia_questions q where category_id <> '${id}'`)).rows[0].digest;
    const before = await snapshot();
    await db.exec(`insert into public.question_categories (id,label,sort_order,icon_key,color,is_active)
      values ('${id}','Different topic',${sort},'${icon}','${colour}',true)`);
    await assert.rejects(db.exec(sql), new RegExp(label + " category differs"));
    assert.equal((await cards(db)).length, 0);
    await db.exec(`delete from public.question_categories where id = '${id}'`);

    // A late conflict must also roll back the category and all preceding inserts.
    await db.exec(`insert into public.trivia_questions (question_key,category_id,difficulty,
        question_text,answers,correct_index,source_name,source_url,verified_at,is_active)
      select '${last}',category_id,difficulty,'Has an editor already used this key?',
        answers,correct_index,source_name,source_url,verified_at,true
      from public.trivia_questions where question_key = 'myth_001'`);
    await assert.rejects(db.exec(sql), new RegExp(last + " differs"));
    assert.equal((await cards(db)).length, 0);
    assert.equal((await db.query(`select * from public.question_categories where id='${id}'`)).rows.length, 0);
    await db.exec(`delete from public.trivia_questions where question_key='${last}'`);

    await db.exec(sql);
    const ids = async () => (await db.query(`select id from public.trivia_questions
      where category_id='${id}' order by question_key`)).rows;
    const original = await ids();
    assert.deepEqual(await cards(db), expected);
    await db.exec(sql);
    assert.deepEqual(await ids(), original);
    assert.deepEqual(await cards(db), expected);
    assert.equal(await snapshot(), before);

    const { rows: [category] } = await db.query(`select * from public.get_question_categories()
      where category_id='${id}'`);
    assert.equal(category.label, label);
    assert.equal(category.icon_key, icon);
    assert.equal(Number(category.question_count), size);
    const { rows } = await db.query(`select item->>'difficulty' as tier, item->>'category' as category
      from jsonb_array_elements(trivia_private.party_deck(gen_random_uuid(), '${id}')) as item`);
    assert.deepEqual(rows.map(r => r.tier), ["easy", "medium", "hard"]);
    assert.ok(rows.every(r => r.category === label));
    assert.equal(category.color, colour);
    console.log(`PASS ${label} adds the reviewed category atomically, preserves existing cards and deals all tiers`);
  }

  return { prepare, test };
}
