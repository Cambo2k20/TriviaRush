import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { questionSnapshot } from "./r5e-question-upgrade-test.mjs";

// This is the production row before this correction. Historical migrations
// know its prompt but do not restore its old source when replaying a new seed.
const prior = ["sport-064", "sport", "medium", "How many points normally win a badminton game?",
  ["Fifteen","Twenty-one","Eleven"], 1, "International Olympic Committee",
  "https://olympics.com/ioc/olympic-symbol", "2026-07-17", true];

export async function restoreBadminton(db, target) {
  const [key, , , prompt, , , name, url, date] = prior;
  const current = target.get(key);
  assert.match(current[3], /2026/);
  assert.equal(current[4][current[5]], "Twenty-one");
  await db.query(`update public.trivia_questions set question_text=$2, source_name=$3,
    source_url=$4, verified_at=$5::date where question_key=$1`, [key,prompt,name,url,date]);
  assert.deepEqual((await questionSnapshot(db)).get(key), prior);
  return new Map(target).set(key, prior);
}

export async function testBadminton(db, upgrade, target) {
  const id = async () => (await db.query("select id from public.trivia_questions where question_key='sport-064'")).rows[0].id;
  const original = await id();
  assert.deepEqual((await questionSnapshot(db)).get("sport-064"), prior);
  await db.exec("begin");
  try {
    await db.exec("update public.trivia_questions set question_text='Other edit' where question_key='sport-064'");
    await assert.rejects(db.exec(upgrade), /Unreviewed/);
  } finally {
    await db.exec("rollback");
  }
  await db.exec(upgrade);
  await db.exec(upgrade);
  assert.equal(await id(), original);
  assert.deepEqual(await questionSnapshot(db), target);
  console.log("PASS Sport 064 drift rejection and repeat upgrade match all", target.size, "cards");
}

if (import.meta.filename === resolve(process.argv[1])) {
  const db = await PGlite.create();
  const read = path => readFileSync(path, "utf8");
  try {
    await db.exec(read("scripts/test-supabase-bootstrap.sql"));
    for (const name of readdirSync("supabase/migrations").sort()) {
      if (name.endsWith(".sql") && !name.startsWith("20261128202202")) await db.exec(read("supabase/migrations/"+name));
    }
    await db.exec(read("supabase/seed.sql"));
    const target = await questionSnapshot(db);
    await restoreBadminton(db, target);
    await testBadminton(db, read("supabase/migrations/20261230163700_date_badminton_scoring.sql"), target);
  } finally {
    await db.close();
  }
}
