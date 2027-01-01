import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { JSDOM } from "jsdom";

const html = readFileSync("index.html", "utf8");
const categories = JSON.parse(readFileSync("data/questions.json")).categories;
const names = {
  star_wars: ["Youngling", "Padawan", "Jedi Knight", "Jedi Master", "Grand Master"],
  game_of_thrones: ["Commoner", "Squire", "Knight", "Hand of the King", "Protector of the Realm"],
  marvel_cinematic_universe: ["Civilian", "S.H.I.E.L.D. Agent", "Avenger", "Earth’s Mightiest", "Multiverse Guardian"]
};
const all = categories.flatMap(({ id, label }) => [2, 3, 5, 7, 10].map((level, i) => ({
  id: id + "_" + level, categoryId: id, categoryName: label, level,
  name: names[id]?.[i] ?? label + " " + level, unlocked: id === "star_wars" && level <= 7,
  requiredXp: [100, 300, 1000, 2100, 4500][i], currentLevel: id === "star_wars" ? 7 : 1,
  currentXp: id === "star_wars" ? 2100 : 0
})));
const ok = data => ({ data, error: null });
const collection = (equippedId = null, titles = all) => ok({ equippedId, titles });
const player = id => ({ id, email: id + "@example.test", is_anonymous: false });

async function until(test) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (test()) return;
    await wait(5);
  }
  assert.fail("Timed out waiting for the title panel");
}

async function integration() {
  const { window: w } = new JSDOM(html, {
    url: "https://example.test/", runScripts: "outside-only", pretendToBeVisual: true
  });
  const get = id => w.document.getElementById(id);
  const panel = get("accountMastery");
  const requests = [];
  let authChanged;
  w.scrollTo = () => {};
  w.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  w.HTMLDialogElement.prototype.close ??= function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  w.TRIVIA_RUSH_CONFIG = { supabaseUrl: "https://example.test", supabasePublishableKey: "test" };
  w.supabase = { createClient: () => ({
    auth: {
      getSession: async () => ok({ session: { user: player("first") } }),
      onAuthStateChange(fn) { authChanged = fn; return ok({ subscription: {} }); }
    },
    from: () => ({
      select() { return this; },
      eq(field, id) { this.id = id; return this; },
      async maybeSingle() { return ok({ id: this.id, display_name: this.id, account_number: 1234 }); }
    }),
    async rpc(name, params) {
      if (name === "get_my_mastery_titles" || name === "equip_mastery_title") {
        return new Promise(resolve => requests.push({ name, params, resolve }));
      }
      if (name === "get_question_categories") return ok([{ category_id: "science", label: "Science", question_count: 100 }]);
      if (name === "get_game_recovery") return ok({});
      return ok([]);
    }
  }) };

  try {
    for (const script of ["wallet-ui.js", "mastery-ui.js", "app.js"]) w.eval(readFileSync(script, "utf8"));
    const editor = get("masteryEditor");
    const action = get("masteryAction");
    const retry = get("masteryRetry");
    const status = get("masteryStatus");
    const select = get("masteryCategory");
    const rows = get("masteryOptions").elements;
    const show = async () => {
      const count = requests.length;
      panel.open = true;
      await until(() => requests.length > count);
      const request = requests.at(-1);
      assert.equal(request.name, "get_my_mastery_titles");
      assert.equal(request.params, undefined);
      return request;
    };
    const save = async id => {
      const count = requests.length;
      action.click();
      action.click();
      await until(() => requests.length > count);
      const request = requests.at(-1);
      assert.equal(request.name, "equip_mastery_title");
      assert.deepEqual(Object.keys(request.params), ["p_title_id"]);
      assert.equal(request.params.p_title_id, id);
      assert.equal(requests.length, count + 1);
      assert.ok(select.disabled);
      return request;
    };
    await until(() => !panel.hidden);
    get("accountButton").click();
    assert.equal(requests.length, 0);
    (await show()).resolve(collection());
    await until(() => !editor.hidden);
    assert.equal(get("masteryCount").textContent, "4 / 80");
    assert.equal(select.options.length, 16);
    assert.equal(select.value, "star_wars");
    assert.match(get("masteryProgress").textContent, /2,400 XP to LV 10/);
    assert.equal(rows.length, 5);
    assert.equal(get("masteryAlias").textContent, "first");
    assert.equal(get("masteryName").textContent, "Jedi Master");
    assert.equal(get("masteryBadge").firstElementChild.dataset.masteryTier, "7");
    rows[4].click();
    assert.equal(get("masteryName").textContent, "Grand Master");
    assert.equal(get("masteryBadge").firstElementChild.dataset.masteryTier, "10");
    assert.ok(action.disabled);
    action.click();
    assert.equal(requests.length, 1, "Locked preview cannot equip");
    // A close and reopen within one rendering frame can coalesce the
    // native toggle events. Old controls must disappear before the next paint.
    panel.open = false;
    panel.open = true;
    await Promise.resolve();
    assert.ok(editor.hidden && !rows.length, "A rapid reopen clears the previous preview before paint");
    assert.equal(panel.querySelector("[data-mastery-tier]"), null);
    assert.equal(requests.length, 2);
    requests.at(-1).resolve(collection());
    await until(() => !editor.hidden);
    assert.equal(get("masteryName").textContent, "Jedi Master");
    rows[1].click();
    const equip = await save("star_wars_3");
    assert.equal(get("masteryCaption").textContent, "Preview");
    equip.resolve(collection("star_wars_3"));
    await until(() => action.textContent === "Remove");
    assert.equal(get("masteryName").textContent, "Padawan");
    assert.equal(get("masteryBadge").firstElementChild.dataset.masteryTier, "3");
    assert.match(status.textContent, /Padawan equipped/);
    select.value = "science";
    select.dispatchEvent(new w.Event("change"));
    assert.match(get("masteryPrivacy").textContent, /Padawan/);
    assert.ok(action.disabled);
    select.value = "star_wars";
    select.dispatchEvent(new w.Event("change"));
    assert.equal(get("masteryName").textContent, "Padawan");
    (await save(null)).resolve(collection());
    await until(() => action.textContent === "Equip");
    assert.match(status.textContent, /removed/);
    (await save("star_wars_3")).resolve({ error: { code: "PT401", message: "secret" } });
    await until(() => !retry.hidden);
    assert.match(status.textContent, /Sign in again/);
    assert.ok(editor.hidden);
    assert.doesNotMatch(panel.textContent, /Padawan|secret/);

    retry.click();
    requests.at(-1).resolve(collection("star_wars_10"));
    await until(() => !retry.hidden);
    assert.ok(editor.hidden, "Reject malformed server response with a locked selection");
    retry.click();
    requests.at(-1).resolve(collection());
    await until(() => !editor.hidden);
    (await save("star_wars_7")).resolve({ error: { code: "PT403", message: "Choose one of your unlocked titles" } });
    await until(() => !retry.hidden);
    assert.match(status.textContent, /unlocked titles/);
    retry.click();
    requests.at(-1).resolve(collection());
    await until(() => !editor.hidden);
    (await save("star_wars_7")).resolve({ error: { message: "secret" } });
    await until(() => !retry.hidden);
    assert.equal(retry.textContent, "Check titles");
    retry.click();
    requests.at(-1).resolve(collection("star_wars_7"));
    await until(() => !editor.hidden);
    assert.equal(action.textContent, "Remove", "Recheck uncertain save against the server");

    const late = await save(null);
    authChanged("SIGNED_IN", { user: player("second") });
    assert.ok(panel.hidden && !panel.open && editor.hidden);
    assert.equal(panel.querySelector("[data-mastery-tier]"), null, "No badge survives an account switch");
    assert.doesNotMatch(panel.textContent, /first|Jedi Master|2,100/);
    await until(() => !panel.hidden);
    const newTitles = all.map(t => ({ ...t, unlocked: true, currentLevel: 10, currentXp: 4500 }));
    (await show()).resolve(collection("game_of_thrones_10", newTitles));
    await until(() => !editor.hidden);
    late.resolve(collection());
    await wait(0);
    assert.equal(get("masteryCount").textContent, "80 / 80");
    assert.equal(get("masteryAlias").textContent, "second");
    assert.equal(get("masteryName").textContent, "Protector of the Realm");
    assert.match(get("masteryProgress").textContent, /All titles earned/);
    const pending = await save(null);
    panel.open = false;
    await until(() => editor.hidden);
    const count = requests.length;
    panel.open = true;
    await until(() => select.disabled);
    assert.equal(requests.length, count, "Wait for outstanding save on a quick reopen");
    pending.resolve(collection(null, newTitles));
    await until(() => requests.length > count);
    requests.at(-1).resolve(collection(null, [{ ...all[0], name: "<img src=x>", unlocked: false }]));
    await until(() => !editor.hidden);
    assert.equal(get("masteryName").textContent, "<img src=x>");
    assert.equal(panel.querySelector("img"), null);
    get("closeAccountDialogButton").click();
    await until(() => !panel.open);
    assert.ok(editor.hidden && !rows.length);
    get("accountButton").click();
    const staleRead = await show();
    authChanged("SIGNED_OUT", null);
    staleRead.resolve(collection("star_wars_7"));
    await wait(0);
    assert.ok(panel.hidden && !panel.open && editor.hidden);
    assert.doesNotMatch(panel.textContent, /Jedi|2,100|second/);
    authChanged("SIGNED_IN", { user: { id: "guest", is_anonymous: true } });
    await until(() => get("accountPlayerName").textContent === "guest");
    assert.ok(panel.hidden);
    console.log("Mastery titles passed with simulated Account reads, previews, writes, retry and session changes.");
  } finally {
    w.close();
  }
}

if (process.argv.includes("--browser")) await browserCheck();
else await integration();

async function browserCheck() {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ locale: "en-GB", reducedMotion: "reduce" });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
      if (/^\/(?:[\w-]+\.css|vendor\/fonts\/[\w-]+\.woff2|icons\/(?:categories|mastery)\/[\w-]+\.svg|(?:mastery-ui|wallet-ui|home-redesign)\.js)$/.test(pathname)) {
        return route.fulfill({ path: pathname.slice(1) });
      }
      return route.fulfill({ contentType: "application/javascript", body: "" });
    });
    await page.goto("https://example.test/");
    await page.evaluate(async ({ all, categories }) => {
      const get = id => document.getElementById(id);
      get("categorySelect").replaceChildren(...categories.map(c => {
        const option = new Option(c.label, c.id);
        option.dataset.color = c.color;
        option.dataset.iconKey = c.icon_key;
        return option;
      }));
      const data = { equippedId: "star_wars_7", titles: all };
      const mastery = window.createMasteryTitles({
        read: async () => ({ data }),
        equip: async id => ({ data: { ...data, equippedId: id } })
      });
      get("accountPlayerName").textContent = "VeryLongAliasForWrapping";
      get("accountDescription").textContent = "Manage your public username, password and session.";
      get("accountWallet").hidden = false;
      get("accountAuthTabs").hidden = get("createAccountForm").hidden = true;
      mastery.setAvailable(true, "test");
      get("accountDialog").showModal();
      await document.fonts.ready;
    }, { all, categories });
    const panel = page.locator("#accountMastery");
    const select = page.locator("#masteryCategory");
    const action = page.locator("#masteryAction");
    const summary = panel.locator("summary");
    for (const [width, height] of [[1280, 800], [1024, 576], [390, 844], [320, 640]]) {
      await page.setViewportSize({ width, height });
      await summary.focus();
      await page.keyboard.press("Enter");
      await select.waitFor();
      assert.ok(await page.locator('#masteryTopic [data-category-icon="sabres"]').isVisible());
      assert.equal(await action.textContent(), "Remove");
      assert.equal(await action.isEnabled(), true);
      if (process.env.MASTERY_SCREENSHOTS) {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await page.screenshot({ path: `${process.env.MASTERY_SCREENSHOTS}/active-${width}.png` });
      }
      await page.keyboard.press("Tab");
      assert.equal(await select.evaluate(node => node === document.activeElement), true);
      await page.keyboard.press("Tab");
      await page.keyboard.press("ArrowUp");
      assert.equal(await page.locator("#masteryName").textContent(), "Jedi Knight");
      assert.ok(await page.locator('#masteryBadge [data-mastery-tier="5"] [data-category-icon="sabres"]').isVisible());
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await page.getByText("Jedi Knight equipped.").waitFor();
      await action.click();
      await page.getByText("Title removed.").waitFor();
      if (width === 390) await checkBadgeArt(page, select);
      for (const id of ["star_wars", "game_of_thrones", "marvel_cinematic_universe"]) {
        await select.selectOption(id);
        if (id !== "star_wars") {
          await page.locator("#masteryOptions label").last().click();
          assert.equal(await action.isDisabled(), true);
        }
        assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth), true, `${width} ${id} panel overflow`);
        assert.equal(await page.locator("#accountDialog").evaluate(el => el.scrollWidth <= el.clientWidth), true, `${width} dialog overflow`);
        await action.scrollIntoViewIfNeeded();
        if (process.env.MASTERY_SCREENSHOTS) await page.screenshot({ path: `${process.env.MASTERY_SCREENSHOTS}/${id}-${width}.png` });
      }
      await summary.click();
      await select.waitFor({ state: "hidden" });
      assert.equal(await page.locator("#masteryOptions label").count(), 0, "Closing clears private choices");
    }
    assert.deepEqual(errors, []);
    console.log("Mastery titles passed Chrome keyboard, long names, reduced motion and four viewport checks.");
  } finally {
    await browser.close();
  }
}

async function checkBadgeArt(page, select) {
  const assets = new Set();
  for (const { id, icon_key } of categories) {
    await select.selectOption(id);
    const layers = await page.locator("#masteryOptions [data-mastery-tier]").evaluateAll(badges => {
      const file = element => getComputedStyle(element).backgroundImage.match(/icons\/[\w/-]+\.svg/)?.[0];
      return badges.map(badge => {
        const icon = badge.querySelector("[data-category-icon]");
        return [badge.getAttribute("aria-hidden"), badge.offsetWidth, badge.offsetHeight, file(badge), file(icon)];
      });
    });
    assert.deepEqual(layers, [2, 3, 5, 7, 10].map(level =>
      ["true", 40, 40, "icons/mastery/level-" + level + ".svg", "icons/categories/" + icon_key + ".svg"]), id);
    assert.equal(await page.locator("#masteryBadge [data-category-icon]").getAttribute("data-category-icon"), icon_key);
    for (const [, , , frame, icon] of layers) {
      assets.add(frame);
      assets.add(icon);
    }
  }
  await page.evaluate(sources => Promise.all(sources.map(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
  })), [...assets]);
}
