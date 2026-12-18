import assert from "node:assert/strict";

// Work only with the PGlite fixture. Simulate an upgrade from before this batch.
export async function testMythologyBatch(db, sql) {
  const batch = "question_key ~ '^mythology-(10[1-9]|11[0-9]|12[0-5])$'";
  const questions = async () => (await db.query(`
    select question_key, category_id, difficulty, question_text, answers,
           correct_index, source_name, source_url, verified_at, is_active
    from public.trivia_questions where ${batch} order by question_key`)).rows;
  const fingerprint = async () => (await db.query(`
    select md5(string_agg(to_jsonb(q)::text, '' order by id)) as digest
    from public.trivia_questions q where not (${batch})`)).rows[0].digest;
  const reviewed = await questions();
  assert.equal(reviewed.length, 25);
  const before = await fingerprint();

  // An independently edited final card must roll back all earlier inserts.
  await db.exec(`delete from public.trivia_questions where ${batch} and question_key <> 'mythology-125';
    update public.trivia_questions set source_name = 'Separate edit' where question_key = 'mythology-125';`);
  await assert.rejects(db.exec(sql), /mythology-125 differs from the reviewed batch/);
  const unchanged = await questions();
  assert.equal(unchanged.length, 1);
  assert.equal(unchanged[0].source_name, "Separate edit");

  await db.exec("delete from public.trivia_questions where question_key = 'mythology-125'");
  await db.exec(sql);
  assert.deepEqual(await questions(), reviewed);
  await db.exec(sql);
  assert.deepEqual(await questions(), reviewed);
  assert.equal(await fingerprint(), before);

  console.log("PASS Mythology migration matches the seed, rejects conflicts and preserves prior cards");
}

export async function testMythologyDraw(db) {
  const draw = await db.query(`
    select item->>'difficulty' as tier, item->>'category' as category
    from jsonb_array_elements(trivia_private.party_deck(gen_random_uuid(), 'mythology')) as item`);
  assert.deepEqual(draw.rows.map(r => r.tier), ["easy", "medium", "hard"]);
  assert.ok(draw.rows.every(r => r.category === "Mythology"));
  console.log("PASS Mythology deals all three tiers after the upgrade");
}
