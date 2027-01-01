import { nextKey } from "../category/model.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import * as XLSX from "@e965/xlsx";
import { recording, bank as voiceBank } from "../voice/pack.mjs";
import { readAssets } from "../voice/assets.mjs";
import { readBank } from "./bank.mjs";
import "./build.mjs";

const readJSON = async (path) =>
  JSON.parse(await readFile(new URL("../../data/" + path, import.meta.url), "utf8"));
const original = await readBank(readJSON);
assert.deepEqual(
  original.qs.map(([category, , question, ...rest]) => ({
    category,
    question,
    id: rest[3],
    choices: rest.slice(0, 3),
  })),
  voiceBank(),
);
const url = new URL("../../artifacts/studio/TriviaRush-Studio.html", import.meta.url);
const documentText = await readFile(url, "utf8");
const embedded = JSON.parse(documentText.match(/<script type="application\/json" id="data">(.*?)<\/script>/s)[1]);
assert.deepEqual(embedded.bank, original);
const [first, second] = original.qs;
const fresh = "b".repeat(40),
  broken = "c".repeat(40);
const update = "Revised question <script>window.leaked=1</script> & $&";
const secret = '=1+1,"private"\nStudio note';
let remote = embedded.revision,
  failAudio = false;
const calls = [],
  sounds = [],
  errors = [];
// Read compressed packs once. Keep the test independent of the grouping scheme.
const fixtureFiles = new Set(original.qs[0].slice(2, 6).map(text => recording(text).file));
const fixtures = await readAssets(fixtureFiles);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
  page.setDefaultTimeout(9000);
  page.on("pageerror", (e) => errors.push(e.message));
  // Serve GitHub revisions and the game's real MP3s without making external requests.
  await page.route(/^https:/, async (route) => {
    const request = route.request(),
      target = request.url();
    calls.push(target);
    assert.equal(request.method(), "GET");
    assert(!target.includes("private"));
    const headers = { "access-control-allow-origin": "*" };
    if (target === "https://api.github.com/repos/Cambo2k20/TriviaRush/git/ref/heads/main") {
      if (!remote) return route.abort();
      return route.fulfill({ headers, json: { object: { sha: remote } } });
    }
    const raw = target.match(
      /^https:\/\/raw\.githubusercontent\.com\/Cambo2k20\/TriviaRush\/([0-9a-f]{40})\/data\/(questions\.json|categories\/[a-z0-9_]+\.json)$/,
    );
    if (raw) {
      const [, sha, path] = raw;
      const json = await readJSON(path);
      if (path.startsWith("categories/") && json.some((row) => row[0] === first[6])) {
        if (sha === broken) json.pop();
        else json.find((row) => row[0] === first[6])[2] = update;
      }
      return route.fulfill({ headers, json });
    }
    if (target.startsWith("https://triviarush.cameron-brown00.workers.dev/audio/leda/")) {
      const file = target.split("/").at(-1);
      sounds.push(file);
      if (failAudio) return route.fulfill({ status: 404, body: "" });
      const body = fixtures.get(file) ?? (await readAssets(new Set([file]))).get(file);
      return route.fulfill({ contentType: "audio/mpeg", body });
    }
    errors.push(target);
    return route.abort();
  });
  const txt = (selector) => page.locator(selector).textContent();
  const count = async (n) => assert.equal(await txt("#total"), n.toLocaleString("en-GB"));
  const click = (selector) => page.click(selector);
  const waitForSync = () => page.waitForFunction(() => !document.querySelector("#refresh").disabled);
  const download = async (kind, privateData = false) => {
    await click("#export");
    assert(!(await page.isChecked("#withNotes")));
    if (privateData) await page.check("#withNotes");
    const [file] = await Promise.all([page.waitForEvent("download"), click("#" + kind)]);
    if (kind !== "html") return file.path();
    const saved = fileURLToPath(new URL(privateData ? "test-frozen.html" : "test-updated.html", url));
    await file.saveAs(saved);
    return saved;
  };
  await page.goto(url.href);
  await waitForSync();
  await count(original.qs.length);
  assert.equal(await txt("#prompt"), first[2]);
  assert.equal(await txt(".correct .word"), first[3]);
  await page.selectOption("#edition", "new");
  await count(original.newids.length);
  await click("#reset");
  await click("#stats");
  assert.equal(await page.locator("#counts tr").count(), original.cats.length);
  await page.locator("#counts button").filter({ hasText: "Family Guy" }).click();
  await count(original.qs.filter(row => row[0] === "Family Guy").length);
  assert.equal(await txt("#qid"), "family_guy-001");
  const symbol = page.locator("#symbol img");
  assert.equal(await symbol.getAttribute("src"), embedded.icons.retro_tv);
  await symbol.evaluate(image => image.decode());
  await click("#reset");
  await click("#stats");
  await page.locator("#counts button").first().click();
  await count(original.qs.filter((q) => q[0] === first[0]).length);
  await page.selectOption("#difficulty", "easy");
  await count(original.qs.filter((q) => q[0] === first[0] && q[1] === "easy").length);
  await click("#reset");
  await click("#later");
  assert.equal(await txt("#qid"), original.qs[40][6]);
  await click("#earlier");
  await click("#mode");
  assert.equal(await page.locator(".correct").count(), 0);
  assert(!(await page.isVisible("#source")));
  await click("#options button:first-child");
  assert.equal(await txt(".correct .word"), first[3]);
  await click("#mode");
  assert.deepEqual(sounds, []);
  const queue = [first[2], ...(await page.locator("#options .word").allTextContents())];
  await click("#listen");
  await page.waitForFunction(() => document.querySelector("#listen").textContent.includes("Play Leda"), null, {
    timeout: 26000,
  });
  assert.equal(await txt("#sound"), "");
  assert.deepEqual(
    sounds,
    queue.map((t) => recording(t).file),
  );
  await click("#listen");
  await click("#next");
  assert.equal(await txt("#qid"), second[6]);
  assert.equal(await txt("#sound"), "");
  assert.match(await txt("#listen"), /Play Leda/);
  failAudio = true;
  await click("#listen");
  await page.waitForFunction(() => document.querySelector("#sound").textContent.includes("unavailable"));
  await click("#prev");
  await click("#review");
  await page.check("[value=duplicate][type=checkbox]");
  await page.check("[value=incorrect][type=checkbox]");
  await page.fill("#note", secret);
  await click("#save");
  await page.reload();
  await waitForSync();
  await page.selectOption("#reviews", "duplicate");
  await count(1);
  await page.selectOption("#reviews", "incorrect");
  await count(1);
  await page.selectOption("#reviews", "difficulty");
  await count(0);
  assert(await page.isDisabled("#export"));
  await page.selectOption("#reviews", "flagged");
  await count(1);
  await click("#review");
  assert.equal(await page.inputValue("#note"), secret);
  await page.keyboard.press("Escape");
  const csv = await readFile(await download("csv"), "utf8");
  assert(!csv.includes("private"));
  const reviewCSV = await readFile(await download("csv", true), "utf8");
  assert(reviewCSV.includes('"\'=1+1,""private""'));
  const wb = XLSX.read(await readFile(await download("xlsx", true)));
  const sheet = wb.Sheets.Questions;
  assert.equal(sheet.M2.v, secret);
  assert.equal(sheet.M2.t, "s");
  assert(!sheet.M2.f);
  assert.equal(sheet.A2.v, first[6]);
  assert.equal(sheet.E2.v, first[3]);
  assert.equal(sheet.L2.v, "Possible duplicate, Incorrect answer");
  const frozen = await download("html", true);
  const copy = await readFile(frozen, "utf8");
  assert(!copy.includes("Studio note"));
  assert(!copy.includes(second[2]));
  await click("#reset");
  const all = XLSX.read(await readFile(await download("xlsx"))).Sheets.Questions;
  const table = XLSX.utils.sheet_to_json(all, { header: 1 });
  assert.equal(table.length, original.qs.length + 1);
  assert.equal(table[0].length, 11);
  assert.deepEqual(
    table.slice(1).map((r) => [r[0], ...r.slice(3, 7)]),
    original.qs.map((q) => [q[6], ...q.slice(2, 6)]),
  );
  await page.fill("#search", second[6]);
  await count(1);
  await click("#reset");
  if (embedded.mode === "github") {
    remote = fresh;
    await click("#refresh");
    await waitForSync();
    assert.match(await txt("#sync"), /bbbbbbb/);
    assert.equal(await txt("#prompt"), update);
    assert.equal(await page.evaluate(() => window.leaked), undefined);
    await page.selectOption("#reviews", "flagged");
    await count(1);
    remote = broken;
    await click("#refresh");
    await waitForSync();
    assert.match(await txt("#sync"), /Update failed.*bbbbbbb/);
    assert.equal(await txt("#prompt"), update);
    remote = null;
    await page.reload();
    await waitForSync();
    assert.match(await txt("#sync"), /Update failed.*bbbbbbb/);
    assert.equal(await txt("#prompt"), update);
    const updatedCopy = await download("html");
    await page.goto(pathToFileURL(updatedCopy).href);
    assert.equal(await txt("#prompt"), update);
    assert.equal(await page.evaluate(() => window.leaked), undefined);
    await page.goto(url.href);
    await waitForSync();
  }
  await page.selectOption("#reviews", "flagged");
  await click("#review");
  await click("#clear");
  await click("#save");
  await count(0);
  await click("#reset");
  await page.evaluate(
    () =>
      (Storage.prototype.setItem = () => {
        throw Error("Quota exceeded");
      }),
  );
  await click("#review");
  await page.fill("#note", "Session only");
  await click("#save");
  assert.match(await txt("#reviewError"), /session only/);
  await page.keyboard.press("Escape");
  await page.selectOption("#reviews", "notes");
  await count(1);
  await click("#reset");
  const fits = async () =>
    assert.deepEqual(
      await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            ".app,.controls,.panel,.choice,#detail,.list-end,.row,.tag,.source,.meta,dialog",
          ),
        ]
          .filter((e) => e.clientWidth > 0 && e.scrollWidth - e.clientWidth > 1)
          .map((e) => e.className || e.id),
      ),
      [],
    );
  for (const width of [1024, 801, 390, 320]) {
    await page.setViewportSize({ width, height: 736 });
    await fits();
    if (width <= 800) {
      await page.locator(".result").first().click();
      await fits();
      await click("#review");
      await fits();
      await page.keyboard.press("Escape");
      await click("#back");
    }
    await click("#stats");
    await fits();
    await page.keyboard.press("Escape");
  }
  // Restore the normal Storage prototype after the quota-failure scenario.
  await page.reload();
  await waitForSync();
  await click("#builder");
  await page.fill("#draftName", "Astronomy");
  await click("#createDraft");
  await click("#newCard");
  await page.fill("#cardQuestion", "PRIVATE-DRAFT-TEST");
  await page.fill("#cardTopic", "Planets");
  await click("#masteryPlan summary");
  for (const level of [2,3,5,7,10]) await page.getByLabel("Level " + level, { exact:true }).fill("Example " + level);
  assert.match(await txt("#masteryCheck"), /ready/);
  assert.match(await txt("#buildState"), /1 of 120 cards/);
  assert.match(await txt("#cardList"), /astronomy-001/);
  for (const width of [320, 390, 801, 1200]) {
    await page.setViewportSize({ width, height: 736 });
    assert(await page.locator("#workshop").evaluate(e => e.scrollWidth <= e.clientWidth));
  }
  const [draftFile] = await Promise.all([page.waitForEvent("download"), click("#saveDraft")]);
  const exported = JSON.parse(await readFile(await draftFile.path(), "utf8"));
  assert.equal(exported.cards[0].question, "PRIVATE-DRAFT-TEST");
  assert.equal(exported.cards[0].subtopic, "Planets");
  assert.deepEqual(exported.masteryTitles, [2,3,5,7,10].map(n => "Example " + n));
  await page.keyboard.press("Escape");
  await page.reload();
  await waitForSync();
  await click("#builder");
  assert.equal(await page.inputValue("#cardQuestion"), "PRIVATE-DRAFT-TEST");
  const imported = { ...exported, label: "Clouds", id: "clouds", cards: [] };
  await page.setInputFiles("#draftFile", { name: "clouds.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ draft: imported, progress: { id:"clouds", cards:0, voice:{ unique:100, missing:5 } } })) });
  await page.waitForFunction(() => document.querySelector("#buildState").textContent.includes("5 missing"));
  await click("#newDraft");
  await page.selectOption("#draftType", "science");
  await click("#createDraft");
  assert.equal(await page.isVisible("#masteryPlan"), false);
  await click("#newCard");
  assert.ok((await txt("#cardList")).includes(nextKey("science", original.qs.map(row => row[6]))));
  assert.match(await txt("#buildState"), /1 of 20 cards/);
  const draftKey = "triviarush.category.drafts.v1";
  const stored = await page.evaluate(k => localStorage.getItem(k), draftKey);
  const saved = JSON.parse(stored);
  assert.equal(saved.at(-1).draft.expand, true);
  // A stale window or a retired draft in an older cache must not destroy other work.
  saved.unshift({ draft:{ version:-1 } });
  const newer = JSON.stringify(saved);
  await page.evaluate(([k,v]) => localStorage.setItem(k,v), [draftKey,newer]);
  await page.fill("#cardQuestion","Other window test");
  assert.match(await txt("#draftStorage"), /another window/);
  assert.equal(await page.evaluate(k => localStorage.getItem(k), draftKey), newer);
  await page.reload();
  await waitForSync();
  await click("#builder");
  assert.equal(await page.inputValue("#cardQuestion"), "PRIVATE-DRAFT-TEST");
  await page.fill("#cardTopic", "Session only");
  assert.match(await txt("#draftStorage"), /memory only/);
  assert.equal(await page.evaluate(k => localStorage.getItem(k), draftKey), newer);
  await page.keyboard.press("Escape");
  assert(!(await page.evaluate(() => snapshot(qs))).includes("PRIVATE-DRAFT-TEST"));
  const previous = calls.length;
  await page.goto(pathToFileURL(frozen).href);
  await count(1);
  await page.locator(".result").first().click();
  assert(!(await page.isVisible("#review")));
  assert(!(await page.isVisible("#listen")));
  assert(!(await page.isVisible("#builder")));
  assert(!(await page.isVisible("#refresh")));
  assert.equal(await txt("#prompt"), first[2]);
  assert.equal(calls.length, previous);
  assert.deepEqual(errors, []);
  console.log(
    "PASS Studio bank, filters, playback, reviews, export round trips, revision fallback and desktop/mobile layouts",
  );
} finally {
  await browser.close();
}
