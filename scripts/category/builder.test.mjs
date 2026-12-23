import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { chromium } from "playwright-core";
import { startDraft, nextKey, tierTotals, validateDraft, cardProblems } from "./model.mjs";
import { root, readBase, inspect, hash } from "./bank.mjs";
import { categoryDeck, deal, plan } from "../voice/pack.mjs";
import { startPreview } from "../voice/serve.mjs";
import { compileBank, LOCAL_REFERENCE_SEED } from "../build-question-seed-core.mjs";
import { prepare, migration } from "./release.mjs";
import { capValue } from "./voice.mjs";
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
  scope:"Testing", plan:"Devices", cards: Array.from({length:80}, (_, i) => sample("example_world",i + 1))
});
test("portable drafts validate IDs, dates, distinct options, existing and reversed facts", () => {
  for (const id of ["../data", "Bad", "a__b", "nul", "c:\\secret"]) assert.throws(() => startDraft(id,"Bad"));
  assert.throws(() => validateDraft(startDraft("alien","Family Guy"),base.bank.categories), /already/);
  assert.throws(() => validateDraft(startDraft("science","Science"),base.bank.categories), /already/);
  assert.equal(nextKey("science",["science-141","science-002"]), "science-142");
  const input = batch();
  const [a, b] = input.cards;
  assert.ok(cardProblems({ ...a, distractors:[a.answer.toLowerCase(),"Other"] },input.id).length);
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
  assert.deepEqual(result.compiled.prepared.slice(0,-1), before.prepared);
  assert.equal(result.compiled.prepared.at(-1).key,"science-9632");
});

test("private prepared files contain only public fields. Migration replays safely and detects drift", async t => {
  const draft = batch(), result = inspect(base,draft);
  assert.deepEqual(result.report.errors,[]);
  const folder = temporary(t);
  const dir = join(folder, await prepare(folder, result, new Map()));
  const out = JSON.parse(readFileSync(join(dir,"data/questions.json")));
  assert.deepEqual(out,result.bank);
  const cards = JSON.parse(readFileSync(join(dir,"data/categories/example_world.json")));
  assert.equal(cards.length,80);
  assert.ok(cards.every(c => c.length === 7));
  assert.ok(!JSON.stringify([out,cards]).includes("Private test detail"));
  const sql = migration(result);
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec("create table question_categories (id text primary key,label text,sort_order int,icon_key text,color text,is_active boolean);" +
    "create table trivia_questions (question_key text primary key,category_id text,difficulty text,question_text text,answers jsonb," +
    "correct_index int,source_name text,source_url text,verified_at date,is_active boolean);");
  await db.exec(sql);
  const count = async () => (await db.query("select count(*)::int n from trivia_questions")).rows[0].n;
  assert.equal(await count(),0);
  await db.exec("insert into question_categories(id) values ('existing')");
  await db.exec(sql);
  await db.exec(sql);
  assert.equal(await count(),80);
  await db.exec("update trivia_questions set question_text='Changed' where question_key='example_world-001'");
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
  assert.equal(status.revision,hash(draft));
  draft.cards.push(sample(id,1));
  const path = join(dir,"edited.json");
  writeFileSync(path,JSON.stringify(draft));
  assert.throws(() => cli("init",id,"--label=Example"),/already/);
  assert.throws(() => cli("import",id,"--file=" + path), /already/);
  const next = cli("import",id,"--file=" + path,"--replace=" + status.revision);
  assert.equal(next.complete,false);
  assert.equal(cli("status",id).nextId,"example_world-002");
  assert.equal(cli("status").drafts.length,1);
  assert.ok(readdirSync(join(dir,id)).some(p => p.startsWith("backup-")));
  assert.throws(() => cli("voice",id),/Complete/);
  assert.throws(() => cli("prepare",id),/Complete/);
  assert.throws(() => cli("status","../outside"),/snake_case/);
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
  const { server,url,missing } = await startPreview({ category:"family_guy",set:12,port:0 });
  t.after(() => server.close());
  const final = deal(categoryDeck("family_guy"))[11];
  assert.equal(missing,0);
  assert.match(await (await fetch(url)).text(),/data-sets="12"/);
  assert.equal((await fetch(url + "/clips/" + plan(final)[0].file)).status,200);
  assert.equal((await fetch(url + "/clips/" + plan(categoryDeck("science"))[0].file)).status,404);
});

test("offline quiz hides answers until reveal, scores once, flags and observes the 15 second deadline", async t => {
  const file = join(temporary(t),"quiz.html");
  const card = categoryDeck("family_guy")[0];
  const html = quiz("Escape </script>", [card]);
  assert.ok(!html.includes('"correct":'));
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
