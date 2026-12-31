import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { chromium } from "playwright-core";
import { startDraft, nextKey, tierTotals, validateDraft, cardProblems } from "./model.mjs";
import { root, readBase, inspect, hash } from "./bank.mjs";
import { categoryDeck, deal, plan } from "../voice/pack.mjs";
import { startPreview } from "../voice/serve.mjs";
import { compileBank, LOCAL_REFERENCE_SEED } from "../build-question-seed-core.mjs";
import { prepare, migration } from "./release.mjs";
import { capValue, inventory } from "./voice.mjs";
import { draftHome } from "./storage.mjs";
import { fingerprint } from "../voice/bank.mjs";
import { readAssets, supplementAssets } from "../voice/assets.mjs";
import { quiz } from "./preview.mjs";

const base = readBase();
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), "trivia-category-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const sample = (id, i) => ({
  id: id + "-" + String(i).padStart(3,"0"), difficulty:"easy",
  question: "Which fictional device belongs to planet Zorblax" + i + "?",
  answer: "Contraption" + i, distractors: ["Replica", "Invention"],
  fact: "Synthetic fact " + i, subtopic:"Devices", evidence:"Private test detail",
  source:{ name:"Test's page", url:"https://example.org/cards/" + i, verified_at:"2026-07-15" }
});
const batch = () => ({
  ...startDraft("example_world", "Example's World", { easy:80, medium:0, hard:0 }),
  scope:"Testing", plan:"Devices", masteryTitles:["Tester", "Tester’s Mate", "Captain's Mate", "Chief Tester", "Test Leader"],
  cards: Array.from({length:80}, (_, i) => sample("example_world",i + 1))
});
test("portable drafts validate IDs, dates, distinct options, existing and reversed facts", () => {
  for (const id of ["../data", "Bad", "a__b", "nul", "c:\\secret"]) assert.throws(() => startDraft(id,"Bad"));
  assert.throws(() => validateDraft(startDraft("alien","Family Guy"),base.bank.categories), /already/);
  assert.throws(() => validateDraft(startDraft("science","Science"),base.bank.categories), /already/);
  assert.equal(nextKey("science",["science-141","science-002"]), "science-142");
  const input = batch();
  const [a, b] = input.cards;
  assert.ok(cardProblems({ ...a, distractors:[a.answer.toLowerCase(),"Other"] },input.id).length);
  assert.ok(cardProblems({ ...a, answer:"x".repeat(121) },input.id).length);
  assert.ok(cardProblems({ ...a, source:{ ...a.source, name:"n".repeat(121) } },input.id).length);
  assert.ok(cardProblems({ ...a, source:{ ...a.source, verified_at:"2026-02-31" } },input.id).length);
  assert.ok(cardProblems({ ...a, source:{ ...a.source, url:"javascript:alert(1)" } },input.id).length);
  input.cards = [a,b];
  b.question = base.pages.get("star_wars")[0][2];
  assert.match(inspect(base,input).report.errors.join(), /repeats question/);
  b.question = "Which label goes on Contraption1?";
  a.question = "Which label goes on Contraption2?";
  assert.match(inspect(base,input).report.errors.join(), /Inverse fact/);
  assert.equal(capValue("0.40"),400000);
  for (const cap of ["0","4.01", "", "-1", "0.401", undefined]) assert.throws(() => capValue(cap));
});

test("published seeds are unchanged and an expansion appends without moving older cards", () => {
  const before = compileBank(base.bank, id => base.pages.get(id));
  const expected = file => readFileSync(join(root, "supabase", file),"utf8").replaceAll("\r\n", "\n");
  assert.ok(expected("sql/phase-5-question-seed.sql") === before.sql);
  assert.ok(expected("sql/phase-5-category-verification.sql") === before.verificationSql);
  assert.ok(expected("seed.sql") === LOCAL_REFERENCE_SEED + before.sql);
  const c = base.bank.categories.find(c => c.id === "science");
  const d = startDraft(c.id, c.label, { easy:1, medium:0, hard:0 }, c);
  d.cards.push(sample(c.id, 9632));
  const result = inspect(base,d);
  assert.deepEqual(result.report.errors,[]);
  assert.equal(result.newRows.length,1);
  assert.doesNotMatch(migration(result), /mastery_titles|insert into public.question_categories/);
  assert.deepEqual(result.compiled.prepared.slice(0,-1), before.prepared);
  assert.equal(result.compiled.prepared.at(-1).key,"science-9632");
});

test("private prepared files contain only public fields. Migration replays safely and detects drift", async t => {
  const draft = batch(), result = inspect(base,draft);
  assert.deepEqual(result.report.errors,[]);
  const folder = temporary(t);
  const dir = join(folder, await prepare(folder, result, new Map(), new Date("2099-01-01")));
  const out = JSON.parse(readFileSync(join(dir,"data/questions.json")));
  assert.deepEqual(out,result.bank);
  const cards = JSON.parse(readFileSync(join(dir,"data/categories/example_world.json")));
  assert.equal(cards.length,80);
  assert.ok(cards.every(c => c.length === 7));
  assert.ok(!JSON.stringify([out,cards]).includes("Private test detail"));
  await assert.rejects(prepare(folder, result, new Map(), new Date("2026-01-01")), /must follow/);
  const sql = migration(result);
  assert.throws(() => migration({ ...result, masteryTitles: undefined }), /five distinct/);
  assert.throws(() => migration({ ...result, masteryTitles: ["A","B","C","a","E"] }), /five distinct/);
  const db = new PGlite();
  t.after(() => db.close());
  const load = path => readFileSync(join(root, path), "utf8");
  await db.exec(load("scripts/test-supabase-bootstrap.sql"));
  for (const name of readdirSync(join(root, "supabase/migrations")).sort()) {
    // The native cron worker has its own CI job.
    if (name.endsWith(".sql") && !name.endsWith("_finalise_overdue_solo_runs.sql"))
      await db.exec(load("supabase/migrations/" + name));
  }
  const count = async () => (await db.query("select count(*)::int n from public.trivia_questions")).rows[0].n;
  const titles = async () => (await db.query("select * from trivia_private.mastery_titles where category_id='example_world' order by level")).rows;
  const original = [...base.pages.values()].flat().length;
  await db.exec("begin");
  await db.exec(sql);
  assert.equal(await count(), 0);
  // Keep the seed inside this fixture’s transaction so the next case starts with empty tables.
  const seed = readFileSync(join(dir, "supabase/seed.sql"), "utf8");
  await db.exec(seed.replace(/^begin;$/m, "").replace(/^commit;$/m, ""));
  const fresh = await titles();
  assert.equal(await count(), original + 80);
  assert.deepEqual(fresh.map(t => t.id), [2,3,5,7,10].map(level => "example_world_" + level));
  assert.deepEqual(fresh.map(t => t.name), draft.masteryTitles);
  await db.exec("rollback");
  await db.exec(load("supabase/seed.sql"));
  for (const name of ["Professor","The Banker"]) {
    await assert.rejects(db.exec(migration({ ...result, masteryTitles:[...draft.masteryTitles.slice(0,4), name] })), /already used/);
    assert.deepEqual(await titles(), []);
  }
  const player = (await db.query("select gen_random_uuid() id")).rows[0].id;
  await db.query("insert into auth.users(id,is_anonymous) values ($1,false)", [player]);
  await db.query("insert into public.profiles(id,display_name) values ($1,'Tester')", [player]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [player]);
  const read = async () => (await db.query("select public.get_my_titles() as data")).rows[0].data;
  await db.query("insert into public.player_category_progress(player_id,category_id,level,xp) " +
    "select $1,id,5,1000 from public.question_categories where id <> 'science'", [player]);
  await db.exec("select public.equip_title('history_3')");
  const before = await read();
  await db.exec(sql);
  await db.exec(sql);
  assert.equal(await count(),original + 80);
  assert.deepEqual(await titles(), fresh);
  await db.query("insert into public.player_category_progress(player_id,category_id,level,xp) values ($1,'example_world',10,4500)", [player]);
  const after = await read();
  assert.deepEqual(after.titles.filter(t => t.categoryId !== "example_world"), before.titles);
  assert.deepEqual(after.titles.filter(t => t.categoryId === "example_world" && t.unlocked).map(t => t.name), draft.masteryTitles);
  assert.equal(after.equippedId,"history_3");
  assert.deepEqual(after.achievements, before.achievements);
  assert.deepEqual(after.achievements.filter(t => ["ach_jack","ach_wiki"].includes(t.id)).map(t => t.current), [15,15]);
  assert.deepEqual(after.goals, before.goals);
  assert.equal(after.goals.goals.length, 3);
  assert.equal(after.goals.payouts, false);
  await db.exec("update trivia_private.mastery_titles set name='Changed' where id='example_world_2'");
  await assert.rejects(db.exec(sql), /differs from the reviewed definition/);
  await db.exec("update trivia_private.mastery_titles set name='Tester' where id='example_world_2'");
  await db.exec("update trivia_questions set question_text='Changed question' where question_key='example_world-001'");
  await assert.rejects(db.exec(sql), /differs from the reviewed batch/);
  assert.throws(() => migration({ ...result,newRows:["$batch$"] }), /delimiter/);
});

test("private checkpoints survive restarts. Stale imports and unintended recording are refused", t => {
  const dir = temporary(t);
  const cli = (...args) => JSON.parse(execFileSync(process.execPath,[join(root, "scripts/category/cli.mjs"), ...args],
    { env:{...process.env,TRIVIA_RUSH_DRAFTS:dir},stdio:"pipe",encoding:"utf8" }));
  const id = "example_world";
  const status = cli("init",id,"--label=Example");
  const file = join(dir, id, id + ".trivia-draft.json");
  const { draft } = JSON.parse(readFileSync(file));
  const checkpoint = readFileSync(file);
  assert.equal(status.revision,hash(draft));
  draft.cards.push(sample(id,1));
  const path = join(dir,"edited.json");
  writeFileSync(path,JSON.stringify(draft));
  assert.throws(() => cli("init",id,"--label=Example"),/already/);
  assert.throws(() => cli("import",id,"--file=" + path), /already/);
  const bad = join(dir,"broken.json");
  writeFileSync(bad, JSON.stringify({ ...draft, cards:[null] }));
  assert.throws(() => cli("import",id,"--file=" + bad,"--replace=" + status.revision), /Invalid/);
  assert.equal(cli("status",id).revision, status.revision);
  assert.deepEqual(readFileSync(file), checkpoint);
  const next = cli("import",id,"--file=" + path,"--replace=" + status.revision);
  assert.equal(next.complete,false);
  assert.equal(cli("status",id).nextId,"example_world-002");
  assert.equal(cli("status").drafts.length,1);
  const backups = readdirSync(join(dir,id)).filter(p => p.startsWith("backup-"));
  assert.equal(backups.length,2);
  assert.deepEqual(readFileSync(join(dir,id,backups.find(p => p.endsWith(".trivia-draft.json")))), checkpoint);
  assert.throws(() => cli("import",id,"--file=" + path,"--replace=" + status.revision), /already/);
  assert.throws(() => cli("voice",id),/Complete/);
  assert.throws(() => cli("prepare",id),/Complete/);
  assert.throws(() => cli("status","../outside"),/snake_case/);
  assert.throws(() => draftHome(join(root, "data")), /outside Git/);
  assert.throws(() => draftHome("relative"), /absolute/);
  const lock = join(dir, id, "builder.lock");
  writeFileSync(lock, "another writer");
  assert.throws(() => cli("check",id), /EEXIST/);
  assert.equal(readFileSync(lock, "utf8"), "another writer");
});

test("offline inventory reuses matching audio without copying or resetting a spending ledger", async t => {
  const dir = temporary(t);
  const cards = [{ question:"Fictional object 55?", choices:["Model 55", "Model 56", "Model 57"] }];
  const clips = plan(cards);
  const first = clips[0];
  const old = join(dir, "voice", fingerprint([first]));
  mkdirSync(old, { recursive:true });
  const audio = Buffer.from("ID3" + "x".repeat(300));
  const amount = Buffer.byteLength(first.request.input.text) * 30;
  const ledger = [first.file, amount, amount].join("\t") + "\n";
  writeFileSync(join(old, "attempts.tsv"), ledger);
  writeFileSync(join(old, first.file), audio);
  const next = await inventory(dir, cards);
  assert.equal(next.summary.local,1);
  assert.equal(next.summary.missing,3);
  assert.deepEqual(next.audio.get(first.file), audio);
  assert.equal(next.summary.characters, clips.slice(1).reduce((n,c) => n + c.request.input.text.length,0));
  assert.equal(readFileSync(join(old, "attempts.tsv"),"utf8"),ledger);
  assert.equal(existsSync(join(dir,"voice",next.summary.fingerprint)),false);
  const batch = join(dir,"voice",next.summary.fingerprint);
  mkdirSync(batch);
  writeFileSync(join(batch, first.file),audio);
  await assert.rejects(inventory(dir, cards, {}), /Missing spending record/);
  assert.deepEqual(readFileSync(join(batch, first.file)),audio);
});

test("a supplemental pack cannot replace an earlier recording or duplicate a shipped request", async t => {
  const dir = temporary(t);
  const empty = gzipSync("{}");
  for (let i = 0; i < 64; i++)
    writeFileSync(join(dir, i.toString(16).padStart(2,"0") + ".json.gz"), empty);
  const file = "a".repeat(64) + ".mp3";
  const clips = new Map([[file, Buffer.from("ID3" + "x".repeat(300))]]);
  const keys = new Set(clips.keys());
  await assert.rejects(supplementAssets(dir,"test-one",new Map([["other",Buffer.alloc(300)]])), /recording key/);
  await supplementAssets(dir,"test-one",clips);
  await assert.rejects(supplementAssets(dir,"test-one",clips), /EEXIST/);
  assert.deepEqual(await readAssets(keys,dir),clips);
  await supplementAssets(dir,"test-two",clips);
  await assert.rejects(readAssets(keys,dir), /Duplicate voice asset/);
});

test("full categories deal every ID once and preserve the approved mix", async t => {
  for (const id of base.pages.keys()) {
    const deck = categoryDeck(id);
    const sets = deal(deck);
    assert.deepEqual(sets.flat().map(c => c.id).sort(),deck.map(c => c.id).sort());
    if (JSON.stringify(tierTotals(deck)) === '{"easy":35,"medium":45,"hard":40}') {
      assert.equal(sets.length,12);
      sets.forEach((set,i) => {
        assert.deepEqual(Object.values(tierTotals(set)), i===11 ? [2,4,4] : i%3===2 ? [3,3,4] : [3,4,3]);
        assert.equal(set[0].difficulty,"easy");
        assert.equal(set.at(-1).difficulty,"hard");
      });
    }
  }
  assert.deepEqual(deal(categoryDeck("science").slice(0,13)).map(s => s.length),[10,3]);
  await assert.rejects(startPreview({ category:"family_guy",set:99,port:0 }),/Choose/);
  const family = deal(categoryDeck("family_guy"));
  const { server,url,missing } = await startPreview({ category:"family_guy",set:family.length,port:0 });
  t.after(() => server.close());
  const final = family.at(-1);
  assert.equal(final.length,6);
  assert.equal(missing,0);
  assert.match(await (await fetch(url)).text(),new RegExp('data-sets="' + family.length + '"'));
  assert.equal((await fetch(url + "/clips/" + plan(final)[0].file)).status,200);
  assert.equal((await fetch(url + "/clips/" + plan(categoryDeck("science"))[0].file)).status,404);
});

test("offline quiz hides answers until reveal, scores once, flags and observes the 15 second deadline", async t => {
  const file = join(temporary(t),"quiz.html");
  const card = categoryDeck("family_guy")[0];
  const html = quiz("Escape </script>", [card]);
  assert.ok(!html.includes('"correct":'));
  assert.match(quiz("Science", categoryDeck("science")), /creativecommons.org\/licenses\/by-nc\/4.0/);
  writeFileSync(file,html);
  const browser = await chromium.launch({ channel:"chrome",headless:true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  await page.clock.install();
  await page.goto(pathToFileURL(file).href);
  for (const width of [320,1280]) {
    await page.setViewportSize({width,height:720});
    await page.click("#sets button");
    assert.equal(await page.locator("#feedback").textContent(),"");
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await page.click("#flag");
    await page.locator("#choices button").filter({hasText:card.correct}).click();
    await page.waitForSelector(".ok");
    assert.equal(await page.textContent("#score"),"Score 1");
    assert.equal(await page.locator("#choices button:disabled").count(),3);
    await page.click("#next");
    await page.click("#replay");
    await page.clock.fastForward(15100);
    await page.waitForSelector(".ok");
    assert.match(await page.textContent("#feedback"),/Time’s up/);
    assert.equal(await page.textContent("#score"),"Score 0");
    await page.click("#quit");
  }
});
