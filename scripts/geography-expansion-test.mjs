import assert from "node:assert/strict";

// These were the published cards before this upgrade. Their IDs, difficulty
// and correct slots stay put. The fixture runs only in the isolated test DB.
const originals = [
  ["entertainment-065", "On which fictional continent is King's Landing located?", ["Westeros", "Essos", "Númenor"], "British Film Institute", "https://www.bfi.org.uk/"],
  ["geography-087", "The lowest exposed land point is found beside which body of water?", ["Caspian Sea", "Dead Sea", "Lake Assal"], "United Nations Data", "https://data.un.org/"],
  ["hp_041", "Which creature's feather is the core of both Harry and Voldemort's wands?", ["Buckbeak the hippogriff", "Fawkes the phoenix", "Hedwig the owl"], "Wizarding World", "https://www.wizardingworld.com"],
  ["hp_042", "Which member of the Order of the Phoenix is Harry Potter’s godfather?", ["Remus Lupin", "Alastor Moody", "Sirius Black"], "Wizarding World", "https://www.wizardingworld.com"],
  ["science-078", "Which is Earth's largest ocean?", ["Atlantic Ocean", "Indian Ocean", "Pacific Ocean"], "NOAA Ocean Service", "https://oceanservice.noaa.gov/facts/"]
];
const replacements = originals.map(([key]) => key);
const additions = Array.from({length:25}, (_, i) => "geography-" + (101 + i));
const changed = [...replacements, ...additions];

async function readBatch(db) {
  return (await db.query(`select question_key, category_id, difficulty, question_text, answers,
    correct_index, source_name, source_url, verified_at, is_active
    from public.trivia_questions where question_key = any($1) order by question_key`, [changed])).rows;
}

export async function prepareQuestionRefresh(db) {
  const reviewed = await readBatch(db);
  assert.equal(reviewed.length, 30);
  await db.query("delete from public.trivia_questions where question_key = any($1)", [additions]);
  for (const [key, prompt, options, credit, url] of originals) {
    await db.query(`update public.trivia_questions set question_text=$2, answers=$3::jsonb,
      source_name=$4, source_url=$5, verified_at='2026-07-17' where question_key=$1`,
      [key, prompt, JSON.stringify(options), credit, url]);
  }
  return reviewed;
}

export async function testQuestionRefresh(db, sql, reviewed) {
  const digest = async (except = []) => (await db.query(`
    select md5(string_agg(to_jsonb(q)::text, '' order by id)) as digest
    from public.trivia_questions q where not (question_key = any($1))`, [except])).rows[0].digest;
  const others = await digest(changed);
  const previous = await readBatch(db);
  assert.equal(previous.length, 5);

  // Reject an independently edited original, then a conflicting final insert.
  await db.query("update public.trivia_questions set source_name='Separate edit' where question_key='hp_042'");
  await assert.rejects(db.exec(sql), /hp_042 differs/);
  await db.query("update public.trivia_questions set source_name='Wizarding World' where question_key='hp_042'");
  assert.deepEqual(await readBatch(db), previous);
  await db.exec(`insert into public.trivia_questions (question_key,category_id,difficulty,question_text,
    answers,correct_index,source_name,source_url,verified_at,is_active)
    select 'geography-125','geography','hard','Which question was independently edited?',
      answers,2,source_name,source_url,verified_at,true from public.trivia_questions where question_key='geography-087'`);
  const conflict = await digest();
  await assert.rejects(db.exec(sql), /geography-125 (differs|has a conflicting)/);
  assert.equal(await digest(), conflict);
  await db.exec("delete from public.trivia_questions where question_key='geography-125'");

  // Check both old decks that rely on the bank and newer, already shuffled cards.
  await db.exec("begin");
  try {
    const {rows:[a,b]} = await db.query(`
      with users as (insert into auth.users(id) values (gen_random_uuid()),(gen_random_uuid()) returning id)
      insert into public.profiles(id,display_name) select id,'Deck'||row_number() over () from users returning id`);
    const run = (await db.query(`insert into public.game_runs(player_id,game_mode,category_id,started_at,ends_at)
      values ($1,'rush_60','mixed',now(),now()+interval '1 minute') returning id`,[a.id])).rows[0].id;
    const duel = (await db.query(`insert into public.duel_matches(room_code,host_id,guest_id,game_mode,category_id)
      values ('OLDDECKS',$1,$2,'rush_60','mixed') returning id`,[a.id,b.id])).rows[0].id;
    const decks = [["game_run_questions","run_id",run],["duel_match_questions","match_id",duel]];
    for (const [table, field, id] of decks) {
      await db.query(`insert into public.${table}(${field},position,question_id,card)
        select $1, row_number() over (order by question_key), id,
          case when question_key='hp_041' then jsonb_build_object('prompt',question_text,
            'options',jsonb_build_array(answers->1,answers->2,answers->0),'answer',answers->>correct_index) end
        from public.trivia_questions where question_key = any($2)`,[id,replacements]);
    }
    const cards = async () => Promise.all(decks.map(async ([table,field,id]) =>
      (await db.query(`select q.id,q.question_key,coalesce(d.card,jsonb_build_object(
        'prompt',q.question_text,'options',q.answers,'answer',q.answers->>q.correct_index)) as card
        from public.${table} d join public.trivia_questions q on q.id=d.question_id
        where d.${field}=$1 order by d.position`,[id])).rows));
    const dealt = await cards();
    assert.deepEqual(dealt.map(rows => rows.length), [5,5]);
    await db.exec(sql);
    assert.deepEqual(await cards(), dealt);
    assert.deepEqual(await readBatch(db), reviewed);
  } finally {
    await db.exec("rollback");
  }

  await db.exec(sql);
  const upgraded = await digest();
  await db.exec(sql);
  assert.equal(await digest(), upgraded);
  assert.equal(await digest(changed), others);
  assert.deepEqual(await readBatch(db), reviewed);
  const tiers = await db.query(`select card->>'difficulty' as tier
    from jsonb_array_elements(trivia_private.party_deck(gen_random_uuid(), 'geography')) as card`);
  assert.deepEqual(tiers.rows.map(r => r.tier), ["easy","medium","hard"]);
  console.log("PASS Five replacements and 25 new cards match the seed, protect both decks, reject conflicts and replay safely");
}
