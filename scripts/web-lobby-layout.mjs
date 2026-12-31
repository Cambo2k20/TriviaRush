// Standalone website and simulated Activity layout, local player data and no network.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const origin = "https://playtriviarush.com";
const topics = JSON.parse(readFileSync("data/questions.json", "utf8")).categories
  .filter(c => c.status === "active")
  .map(c => ({ category_id: c.id, label: c.label, icon_key: c.icon_key, color: c.color,
    sort_order: c.sort_order, question_count: Object.values(c.target).reduce((a,b) => a+b, 0) }));
const browser = await chromium.launch({
  headless: true, args: ["--mute-audio", "--disable-background-networking", "--disable-gpu"],
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : { channel: "chrome" })
});

try {
  const page = await browser.newPage({ locale: "en-GB", reducedMotion: "reduce", serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.routeWebSocket("**/*", socket => socket.close());
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || route.request().method() !== "GET") return route.abort();
    if (url.pathname === "/vendor/supabase.js") return route.fulfill({ contentType: "application/javascript", body: "" });
    const file = "dist" + (url.pathname === "/" ? "/index.html" : url.pathname);
    return existsSync(file) ? route.fulfill({ path: file }) : route.abort();
  });
  await page.addInitScript(topics => {
    const user = { id: "player", email: "player@example.test", is_anonymous: false };
    const name = location.search === "?long" ? "W".repeat(24) : "CopperSky";
    const ok = data => ({ data, error: null });
    const ranks = ["River", name, "Pine"].map((display_name, i) => ({
      display_name, account_number: 1233 + i, is_current_player: i === 1, leaderboard_rank: i + 1,
      high_score: 2900 - 200 * i, accuracy_percent: 82.1, best_streak: 11
    }));
    const progression = { level: 18, total_xp: 12500, progress_percent: 42 };
    const appearance = { title: "Quiz Master", cosmetics: {
      portrait: "portrait_sir_waddles", plate: "neon_rush", frame: "royal_gold", banner: "aurora"
    }};
    window.testLook = appearance.cosmetics;
    const data = {
      get_my_player_card: { balance: 123456, progression, appearance }, get_question_categories: topics,
      get_my_global_progression: progression, get_unread_notification_count: 0, get_game_recovery: {},
      get_leaderboard_v2: ranks, get_my_leaderboard_rank_v2: [ranks[1]],
      get_visible_player_looks: { 1234: appearance }
    };
    window.supabase = { createClient: () => ({
      auth: { getSession: async () => ok({ session: { user } }), onAuthStateChange: () => ok({}) },
      from: () => ({ select() { return this; }, eq() { return this; },
        maybeSingle: async () => ok({ id: user.id, display_name: name, account_number: 1234 }) }),
      channel: () => ({ on() { return this; }, subscribe() {} }), removeChannel() {},
      rpc: async (method, args) => {
        if (method === "rush_collection") {
          return ok({ alias: name, worn: appearance.cosmetics, owned: Object.values(appearance.cosmetics),
            balance: 123456, xp: {}, counts: {}, spending: false });
        }
        if (method === "daily_hub_challenge") {
          const now = Date.now();
          return ok({ mode: args.p_mode, status: "ready", day: new Date(now).toISOString().slice(0,10),
            server_now: new Date(now).toISOString(), resets_at: new Date(now + 3600000).toISOString() });
        }
        return ok(data[method] ?? []);
      }
    }) };
  }, topics);

  async function measure(width, height, textSize) {
    await page.setViewportSize({ width, height });
    const problems = await page.evaluate(async size => {
      document.documentElement.style.fontSize = size + "px";
      document.documentElement.getBoundingClientRect();
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // Resizing and changing text together can leave the previous font in a transition.
      await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
      const failures = [];
      const el = selector => document.querySelector(selector);
      const box = selector => el(selector).getBoundingClientRect();
      const fits = (node, label) => {
        if (node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1) failures.push(label);
      };
      const name = el("#globalPlayerProfile .rush-player-name");
      fits(name, "clipped name");
      fits(el("#globalPlayerProfile"), "clipped banner");
      const letters = document.createRange();
      letters.selectNodeContents(name);
      if (!location.search && letters.getClientRects().length > 1) failures.push("short name split");
      if (innerWidth < 760) {
        if (getComputedStyle(document.documentElement).getPropertyValue("--lobby-width")) failures.push("desktop rules on phone");
        const profile = box("#globalPlayerProfile"), wallet = box("#globalPlayerWallet");
        if (profile.right > wallet.left || profile.height < 44 || wallet.height < 44) failures.push("profile or wallet target");
        if (box("#globalPlayerBar").bottom > box("#modeNavigation").top) failures.push("profile overlaps tabs");
        if (box("#startButton").bottom > box("body > .header-actions").top) failures.push("Start behind dock");
        return failures;
      }
      const level = document.createRange();
      level.selectNodeContents(el("#globalPlayerLevel").firstChild);
      if (level.getClientRects().length > 1) failures.push("split level number");
      // A single-row Activity, two-row desktop and stacked large-text
      // header can place the same controls beside or above each other.
      const sections = [".brand", ".header-actions", "#modeNavigation", "#globalPlayerBar"];
      for (const [i, selector] of sections.entries()) {
        const a = box(selector);
        if (!a.width || a.left < 0 || a.right > innerWidth + 1) failures.push(selector + " out of frame");
        for (const other of sections.slice(i + 1)) {
          const b = box(other);
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) {
            failures.push(selector + " overlaps " + other);
          }
        }
      }
      for (const button of document.querySelectorAll("#modeNavigation button:not([hidden])")) fits(button, button.id);
      const activity = document.documentElement.dataset.discordHost === "activity";
      const frame = box(".app-shell");
      const limit = activity ? 1220 : 1140;
      if (frame.width > limit + 1 || Math.abs(frame.left - (innerWidth - frame.right)) > 2) failures.push("frame width or alignment");
      if (innerWidth >= 1366 && Math.abs(frame.width - limit) > 1) failures.push("unexpected desktop cap");
      if (activity && innerWidth >= 1366 && size === 16 && !location.search) {
        const controls = sections.map(box);
        if (Math.max(...controls.map(r => r.top)) >= Math.min(...controls.map(r => r.bottom))) failures.push("Activity row");
      }
      if (box(".topbar").bottom > box("#startScreen").top) failures.push("header overlaps lobby");
      if (!box("footer").height || box("footer").top < box("#startScreen").bottom) failures.push("hidden or overlapping footer");
      if (el(".app-shell").scrollWidth > el(".app-shell").clientWidth) failures.push("horizontal scroll");
      for (const selector of [".home-hero-v2", ".home-category-browser", ".home-category-grid"]) fits(el(selector), selector);
      for (const card of document.querySelectorAll(".home-category-card")) {
        const label = card.querySelector("strong").firstChild;
        fits(card, label.data);
        for (const word of label.data.matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(label, word.index);
          range.setEnd(label, word.index + word[0].length);
          if (range.getClientRects().length !== 1) failures.push("split " + word[0]);
        }
      }
      if (innerWidth >= 1900) {
        if (box(".home-category-grid").bottom > innerHeight || box("#homeRankList").bottom > innerHeight) failures.push("hidden desktop content");
        if (box("#startTitle").height > parseFloat(getComputedStyle(el("#startTitle")).fontSize) * 2.5) failures.push("headline wraps");
      }
      return failures;
    }, textSize);
    assert.deepEqual(problems, [], [width, height, textSize, ...problems].join(" "));
  }

  async function checkNameplates() {
    const desktop = page.viewportSize();
    const phone = { width: 390, height: 844 };
    await page.setViewportSize(phone);
    const header = page.locator("#globalPlayerProfile .rush-player-name");
    const ownRank = page.locator("#homeRankList .is-player .rush-player-name");
    const settlePlate = () => header.evaluate(async n => {
      // Border and glow can still be transitioning across the desktop breakpoint.
      await Promise.allSettled(n.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
    });
    const artwork = node => {
      const css = getComputedStyle(node);
      const diamond = side => getComputedStyle(node, side).backgroundColor;
      return { background: css.backgroundColor, image: css.backgroundImage, edge: css.borderTop,
        radius: css.borderRadius, glow: css.boxShadow, ink: css.color, transform: css.transform,
        left: diamond("::before"), right: diamond("::after") };
    };
    const plates = await page.evaluate(() => window.rushArt.goods.filter(i => i.slot === "plate").map(i => i.id));
    assert.ok(plates.includes("plate_wanted"));
    for (const plate of [...plates, "neon_rush", "arcade"]) {
      await page.evaluate(id => {
        Object.assign(window.testLook, { plate: id, colour: "gold",
          portrait: "portrait_tartan_terror", frame: "frame_best_in_show" });
        window.rushWardrobe.open(null, () => {}, "style", () => true);
      }, plate);
      const preview = page.frameLocator("#rushCollection iframe").locator(".stage.profile .idplate");
      const expected = await preview.evaluate(artwork);
      if (plate === "plate_wanted") {
        assert.equal(expected.background, "rgb(112, 69, 51)");
        assert.equal(expected.image, "none");
        assert.match(expected.edge, /dashed/);
        assert.equal(expected.left, "rgb(255, 213, 116)");
        assert.equal(expected.right, expected.left);
        assert.equal(expected.ink, "rgb(255, 219, 101)");
      }
      await page.evaluate(() => window.rushWardrobe.close());
      await page.locator(`#homeRankList .is-player [data-rush-plate="${plate}"]`).waitFor();
      assert.deepEqual(await header.evaluate(artwork), expected, plate + " header");
      assert.deepEqual(await ownRank.evaluate(artwork), expected, plate + " ranking");
      assert.equal(await ownRank.textContent(), "You");
      assert.ok(await header.evaluate(n => n.scrollWidth <= n.clientWidth && n.offsetHeight < 2 * parseFloat(getComputedStyle(n).lineHeight)), plate);
      // Keep the cosmetic equipped while showing only its ink in the desktop web header.
      await page.setViewportSize(desktop);
      await settlePlate();
      const plain = await header.evaluate(n => {
        const style = getComputedStyle(n);
        return [n.dataset.rushPlate, style.color, style.backgroundImage, style.backgroundColor,
          style.borderTopStyle, style.boxShadow, style.transform, style.clipPath, style.paddingLeft,
          getComputedStyle(n, "::before").content, getComputedStyle(n, "::after").content];
      });
      assert.deepEqual(plain, [plate, expected.ink, "none", "rgba(0, 0, 0, 0)",
        "none", "none", "none", "none", "0px", "none", "none"], plate + " desktop header");
      assert.deepEqual(await ownRank.evaluate(artwork), expected, plate + " desktop ranking");
      if (plate === "plate_wanted") {
        await measure(1819, 843, 24);
        const profile = page.locator("#globalPlayerProfile");
        const name = await header.boundingBox();
        const title = await profile.locator(".rush-player-title").boundingBox();
        const portrait = await profile.locator(".rush-player-avatar").boundingBox();
        const badge = await profile.locator(".rim .brass").boundingBox();
        const progress = await page.locator("#globalPlayerProgress").boundingBox();
        assert.ok(progress.width <= 125, "XP meter respects the available width at enlarged text size");
        assert.ok(Math.abs(name.x - title.x) < 1 && title.y >= name.y + name.height - 1, "left-aligned title below alias");
        assert.ok(portrait.width >= 44 && badge.width >= 15 && badge.x + badge.width < name.x, "portrait and badge");
        assert.equal(await profile.locator("[data-rush-banner]").getAttribute("data-rush-banner"), "aurora");
        assert.ok(await header.evaluate(n => parseFloat(getComputedStyle(n).fontSize) < 20), "smaller desktop alias");
        await measure(desktop.width, desktop.height, 16);
        // Exercise the Activity CSS without calling Discord or signing in.
        await page.evaluate(() => { document.documentElement.dataset.discordHost = "activity"; });
        await settlePlate();
        assert.deepEqual(await header.evaluate(artwork), expected, "Activity keeps the equipped plate");
        for (const width of [320, 360, 760, 1024, 1497]) {
          await page.setViewportSize({ width, height: 760 });
          const fits = await header.evaluate(async n => {
            await document.fonts.ready;
            await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
            const tabs = document.querySelector("#modeNavigation");
            const nav = tabs.getBoundingClientRect();
            const bar = document.querySelector("#globalPlayerBar").getBoundingClientRect();
            return n.scrollWidth <= n.clientWidth && tabs.scrollWidth <= tabs.clientWidth + 1
              && (nav.right <= bar.left || bar.bottom <= nav.top);
          });
          assert.ok(fits, "Activity nameplate and mode tabs at " + width);
        }
        await page.evaluate(() => { document.documentElement.dataset.discordHost = "browser"; });
      }
      await page.setViewportSize(phone);
      await settlePlate();
      assert.deepEqual(await header.evaluate(artwork), expected, plate + " restored after desktop resize");
    }
    await page.evaluate(() => {
      Object.assign(window.testLook, { plate: "unknown", colour: "mint" });
      window.dispatchEvent(new Event("trivia-rush:collection-changed"));
    });
    await page.locator('#globalPlayerProfile [data-rush-colour="mint"]').waitFor();
    assert.equal(await header.getAttribute("data-rush-plate"), null);
    assert.equal((await ownRank.evaluate(artwork)).ink, "rgb(112, 246, 212)");
    assert.equal((await header.evaluate(artwork)).image, "none");
    await page.setViewportSize(desktop);
  }

  for (const query of ["", "?long"]) {
    await page.goto(origin + "/" + query);
    await page.locator("#globalPlayerProfile .rush-player-title").waitFor();
    await page.locator("#homeRankList li").last().waitFor();
    await page.locator(".home-category-card").last().waitFor();
    assert.equal(await page.locator(".home-category-card").count(), topics.length + 1);
    for (const size of [[2400,1150,25], [1920,920,16], [1440,900,24], [1280,800,16],
      [1280,800,20], [1024,768,20], [980,720,16], [760,620,24], [320,640,16], [375,704,20], [376,740,16], [390,844,16], [1366,660,16]]) {
      await measure(...size);
    }
    if (!query) await checkNameplates();
    await page.evaluate(() => { document.documentElement.dataset.discordHost = "activity"; });
    for (const size of [[1497,760,16], [1280,720,16], [1180,680,16], [980,680,16], [844,560,16], [1497,760,20]]) {
      await measure(...size);
    }
    await page.evaluate(() => { document.documentElement.dataset.discordHost = "browser"; });
    await measure(1536,864,16);
  }
  const last = page.locator(".home-category-card").last();
  await last.click();
  assert.equal(await last.getAttribute("aria-pressed"), "true");
  await page.locator("#globalPlayerProfile").click();
  await page.locator("#accountDialog[open]").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#dailyHubModeButton").click();
  await page.locator("#dailyHubScreen.active #dhToday").waitFor();
  assert.equal(await page.locator("#dailyHubScreen").evaluate(n => n.offsetWidth), 1140);
  await page.locator("#duelButton").click();
  await page.locator("#socialPanel-play").waitFor();
  assert.equal(await page.locator("#socialScreen .social-shell").evaluate(n => n.offsetWidth), 1140);
  for (const tab of ["friends", "history", "play"]) {
    await page.locator("#socialTab-" + tab).click();
    await page.locator("#socialPanel-" + tab).waitFor();
    assert.equal(await page.locator(".social-tab-panel:visible").count(), 1);
  }
  await page.locator("#soloModeButton").click();
  await page.locator("#startScreen.active #startButton").waitFor();
  // A rotated phone or tablet can be wider than the desktop breakpoint.
  const touch = await browser.newPage({ hasTouch: true, viewport: { width: 1024, height: 768 } });
  await touch.route("**/*", route => route.abort());
  await touch.setContent('<!doctype html><html data-discord-host="activity"><body></body></html>');
  await touch.addStyleTag({ path: "dist/desktop-lobby.css" });
  assert.equal(await touch.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--lobby-width")), "");
  await touch.close();
  assert.deepEqual(errors, []);
  console.log("PASS website lobby, 40 text and viewport cases, My Style nameplates, rankings, profile, Dailies and Duels tabs");
} finally {
  await browser.close();
}
