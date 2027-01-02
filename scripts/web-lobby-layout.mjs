// Standalone website and simulated Activity layout, local player data and no network.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { checkProfiles, mockProfiles } from "./profile-ui-test.mjs";
import { checkFriends } from "./friends-ui-test.mjs";
import { checkRankings } from "./rankings-ui-test.mjs";
import { checkAwards } from "./awards-ui-test.mjs";
import { checkChampions } from "./champions/browser.mjs";
import { checkCollection } from "./collection-ui-test.mjs";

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

const errors = [];
async function installFixture(page) {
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
  await page.addInitScript(mockProfiles);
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
      get_duel_leaderboard_v2: ranks.map(row => ({ ...row, wins: 3, losses: 1, draws: 0, win_rate: 75, total_duel_score: 1200 })),
      get_visible_player_looks: { 1234: appearance, 1235: appearance },
      get_social_dashboard: { friends: [{ display_name: "Highlander", account_number: 1235 },
        { display_name: "Willow", account_number: 1236 }], incoming: [], outgoing: [] }
    };
    window.supabase = { createClient: () => ({
      auth: { getSession: async () => ok({ session: { user } }), onAuthStateChange: () => ok({}) },
      from: () => ({ select() { return this; }, eq() { return this; },
        maybeSingle: async () => ok({ id: user.id, display_name: name, account_number: 1234 }) }),
      channel: () => ({ on() { return this; }, subscribe() {} }), removeChannel() {},
      rpc: async (method, args) => {
        if (method === "solo_champions" && window.soloChampionRpc) return window.soloChampionRpc();
        if (method === "champion_battle" && window.championRpc) return window.championRpc(args.p_args);
        const response = window.fixtureAwards?.(method, args);
        if (response) return response;
        if (method === "player_showcase") return ok(window.fixtureProfile(args.p_args));
        if (method === "rush_collection") {
          if (window.collectionRpc) return window.collectionRpc(args.p_args);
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
}

async function checkPatchReload() {
  const tab = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  await installFixture(tab);
  await tab.clock.install();
  const original = readFileSync("dist/index.html", "utf8");
  const installed = JSON.parse(readFileSync("dist/patch.json", "utf8")).patch;
  const patch = installed === "156" ? "157" : "156";
  let navigations = 0, checks = 0;
  await tab.route(origin + "/patch.json", route => {
    checks++;
    return route.fulfill({ json: { patch } });
  });
  await tab.route(origin + "/", route => {
    if (route.request().isNavigationRequest()) navigations++;
    const html = checks ? original.replace('data-patch="' + installed + '">Patch ' + installed,
      'data-patch="' + patch + '">Patch ' + patch) : original;
    return route.fulfill({ contentType: "text/html", body: html });
  });

  await tab.goto(origin);
  await tab.locator("#globalPlayerProfile .rush-player-title").waitFor();
  await tab.locator("#soloModeButton").click();
  await tab.locator("#startButton:enabled").waitFor();
  const label = tab.locator("footer .legal-links #patchNumber");
  assert.equal(await label.innerText(), "Patch " + installed);
  assert.ok(await label.isVisible());
  await tab.locator("#partyModeButton").click();
  await tab.locator("#privateParty[open]").waitFor();
  await tab.clock.fastForward(65_000);
  assert.equal(checks, 0, "Do not update while entering a party");
  await tab.locator("#privateParty [data-close]").click();
  await tab.clock.fastForward(6_000);
  await tab.locator('#patchNumber[data-patch="' + patch + '"]').waitFor();
  assert.equal(await label.innerText(), "Patch " + patch);
  assert.equal(navigations, 2, "Reload once on returning to a menu");
  await tab.close();
  console.log("PASS automatic reload and footer patch number after closing Party");
}

try {
  await checkPatchReload();
  await checkProfiles(browser, installFixture, origin);
  await checkRankings(browser, installFixture, origin);
  await checkFriends(browser, installFixture, origin);
  await checkAwards(browser, installFixture, origin);
  await checkCollection(browser, installFixture, origin);
  await checkChampions(browser, installFixture, origin);
  const page = await browser.newPage({ locale: "en-GB", reducedMotion: "reduce", serviceWorkers: "block" });
  await installFixture(page);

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
      // An SVG with a missing external reference still occupies the right CSS box.
      // Check the painted geometry as well as the control at both breakpoints.
      const phone = innerWidth < 760;
      const checkIcon = (button, pixels) => {
        const svg = button.querySelector("svg.nav-icon");
        const name = button.id || button.getAttribute("aria-label");
        const bounds = svg?.getBoundingClientRect();
        if (!bounds?.width || svg.getBBox().width < 15 || svg.getBBox().height < 15 ||
            svg.getAttribute("aria-hidden") !== "true") failures.push("missing or unlabelled artwork on " + name);
        if (pixels && bounds?.width !== pixels) failures.push("icon size on " + name);
        fits(button, name);
      };
      const modeTabs = [...document.querySelectorAll("#modeNavigation button:not([hidden])")];
      for (const button of modeTabs) checkIcon(button);
      if (innerWidth >= 760 && innerWidth < 1000 && innerHeight > 500 &&
          new Set(modeTabs.map(button => button.offsetHeight)).size > 1) failures.push("uneven tablet tabs");
      for (const id of ["leaderboardButton", "globalShopButton", "notificationButton", "accountButton",
        phone ? "homeButton" : "hostToggle"]) checkIcon(el("#" + id), phone ? 21 : 24);
      checkIcon(el("#soundToggle"), phone ? 22 : 24);
      if (size === 16) for (const button of document.querySelectorAll(".solo-audio button")) checkIcon(button);
      if (el("#startScreen [data-open-daily]") || box(".home-selection-row").height) failures.push("duplicate Solo details");
      for (const toggle of document.querySelectorAll(".solo-audio button")) {
        fits(toggle, toggle.getAttribute("aria-label"));
        if (toggle.offsetHeight < 44 || !toggle.querySelector(".home-switch-track").offsetWidth) failures.push("Solo switch");
      }
      const patch = el("footer #patchNumber");
      if (patch.offsetWidth && (box("#patchNumber").right > innerWidth || patch.scrollWidth > patch.clientWidth + 1)) {
        failures.push("clipped patch number");
      }
      const rows = [...document.querySelectorAll("#homeRankList li")];
      if (rows.some(row => Math.abs(row.offsetHeight - rows[0].offsetHeight) > 1)) failures.push("uneven Solo rows");
      if (!el("#homeRankList .rank-name[data-initial=R]")?.offsetWidth) failures.push("missing rank initial");
      const name = el("#globalPlayerProfile .rush-player-name");
      fits(name, "clipped name");
      fits(el("#globalPlayerProfile"), "clipped banner");
      fits(el("#globalPlayerProfile .rush-player-title"), "clipped title");
      const profile = box("#globalPlayerProfile"), wallet = box("#globalPlayerWallet");
      const xp = box("#globalPlayerProgress");
      if (profile.right > wallet.left || profile.height < 44 || wallet.height < 44) failures.push("profile or wallet target");
      if (xp.top < profile.bottom && (xp.left < profile.right || xp.right > wallet.left)) failures.push("XP overlaps account or wallet");
      if (getComputedStyle(name).boxShadow !== "none" || getComputedStyle(name).backgroundImage !== "none") failures.push("header plate");
      const letters = document.createRange();
      letters.selectNodeContents(name);
      if (!location.search && letters.getClientRects().length > 1) failures.push("short name split");
      if (innerWidth < 760) {
        if (getComputedStyle(document.documentElement).getPropertyValue("--lobby-width")) failures.push("desktop rules on phone");
        if (box("#globalPlayerBar").bottom > box("#modeNavigation").top) failures.push("profile overlaps tabs");
        if (box("#startButton").bottom > box("body > .header-actions").top) failures.push("Start behind dock");
        return failures;
      }
      const level = document.createRange();
      level.selectNodeContents(el("#globalPlayerLevel").firstChild);
      if (level.getClientRects().length > 1) failures.push("split level number");
      // The utilities stay above the profile when the mode tabs need a separate row.
      if (box(".header-actions").bottom > box("#globalPlayerBar").top) failures.push("icons below profile");
      if (box(".brand").bottom > box("#modeNavigation").top) failures.push("logo below modes");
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
      const activity = document.documentElement.dataset.discordHost === "activity";
      const frame = box(".app-shell");
      const limit = activity ? 1220 : 1140;
      if (Math.abs(box(".topbar").width - frame.width) > 1 || Math.abs(box("#startScreen").width - frame.width) > 1) {
        failures.push("Solo and header widths differ");
      }
      if (frame.width > limit + 1 || Math.abs(frame.left - (innerWidth - frame.right)) > 2) failures.push("frame width or alignment");
      if (innerWidth >= 1366 && Math.abs(frame.width - limit) > 1) failures.push("unexpected desktop cap");
      if (innerWidth >= 1366 && size <= 24 && box("#modeNavigation").right > box("#globalPlayerBar").left) {
        failures.push("desktop modes and profile should share a row");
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
    const artwork = node => {
      const css = getComputedStyle(node);
      const accent = getComputedStyle(node, "::before");
      return {
        plate: node.dataset.rushPlate, ink: css.color, image: css.backgroundImage, fill: css.backgroundColor,
        edge: css.borderTopStyle, glow: css.boxShadow, transform: css.transform, clip: css.clipPath,
        accent: accent.backgroundImage.replace("to right, ", ""), after: getComputedStyle(node, "::after").content
      };
    };
    const accents = new Set();
    const plates = await page.evaluate(() => window.rushArt.goods.filter(i => i.slot === "plate").map(i => i.id));
    assert.ok(plates.includes("plate_wanted"));
    for (const plate of [...plates, "neon_rush", "arcade"]) {
      await page.evaluate(id => {
        Object.assign(window.testLook, { plate: id, colour: "gold",
          portrait: "portrait_tartan_terror", frame: "frame_best_in_show" });
        window.rushWardrobe.open(null, () => {}, "style", () => true);
      }, plate);
      const preview = page.frameLocator("#rushCollection iframe").locator(".fittingRoom .liveProfile .idplate");
      const expected = await preview.evaluate(artwork);
      assert.match(expected.accent, /^linear-gradient\(/);
      assert.deepEqual(expected, { plate, ink: "rgb(255, 219, 101)", image: "none", fill: "rgba(0, 0, 0, 0)",
        edge: "none", glow: "none", transform: "none", clip: "none", accent: expected.accent, after: "none" });
      assert.ok(!accents.has(expected.accent), plate + " has its own accent");
      accents.add(expected.accent);
      const checkHeader = async () => assert.deepEqual(await header.evaluate(artwork), expected, plate + " header");
      await page.evaluate(() => window.rushWardrobe.close());
      await page.locator(`#globalPlayerProfile [data-rush-plate="${plate}"]`).waitFor();
      await page.locator('#homeRankList .is-player [data-rush-colour="gold"]').waitFor();
      const rowStyle = { ...expected, plate: undefined, accent: "none" };
      await checkHeader();
      assert.deepEqual(await ownRank.evaluate(artwork), rowStyle, plate + " ranking");
      assert.ok(await ownRank.evaluate(name => {
        const title = name.nextElementSibling;
        const card = name.closest(".rush-player-mini");
        return !card.hasAttribute("data-rush-banner") && getComputedStyle(card).backgroundImage === "none"
          && Math.abs(name.getBoundingClientRect().left - title.getBoundingClientRect().left) < 1
          && title.scrollWidth <= title.clientWidth + 1;
      }), "ranking alias and title");
      assert.equal(await ownRank.textContent(), "You");
      assert.ok(await header.evaluate(n => n.scrollWidth <= n.clientWidth && n.offsetHeight < 2 * parseFloat(getComputedStyle(n).lineHeight)), plate);
      await page.setViewportSize(desktop);
      await checkHeader();
      assert.deepEqual(await ownRank.evaluate(artwork), rowStyle, plate + " desktop ranking");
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
        for (const width of [320, 360, 760, 1024, 1497]) {
          await page.setViewportSize({ width, height: 760 });
          await checkHeader();
          const fits = await header.evaluate(async n => {
            await document.fonts.ready;
            await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
            const tabs = document.querySelector("#modeNavigation");
            const nav = tabs.getBoundingClientRect();
            const bar = document.querySelector("#globalPlayerBar").getBoundingClientRect();
            const badge = document.querySelector("#globalPlayerProfile .brass").getBoundingClientRect();
            return n.scrollWidth <= n.clientWidth && tabs.scrollWidth <= tabs.clientWidth + 1
              && badge.width >= 12 && badge.right < n.getBoundingClientRect().left
              && (nav.right <= bar.left || bar.bottom <= nav.top || nav.bottom <= bar.top);
          });
          assert.ok(fits, "Activity player card and mode tabs at " + width);
        }
        await page.evaluate(() => { document.documentElement.dataset.discordHost = "browser"; });
      }
      await page.setViewportSize(phone);
      await checkHeader();
    }
    await page.evaluate(() => {
      Object.assign(window.testLook, { plate: "unknown", colour: "mint" });
      window.dispatchEvent(new Event("trivia-rush:collection-changed"));
    });
    await page.locator('#globalPlayerProfile [data-rush-colour="mint"]').waitFor();
    assert.equal(await header.getAttribute("data-rush-plate"), null);
    assert.equal((await ownRank.evaluate(artwork)).ink, "rgb(112, 246, 212)");
    assert.equal((await header.evaluate(artwork)).accent, "none");
    assert.equal((await ownRank.evaluate(artwork)).accent, "none");
    await page.setViewportSize(desktop);
  }

  // Match the two-row Rankings header at 150% text. Changing screens must
  // leave each control in the same position relative to the header.
  async function checkSharedHeader() {
    await measure(1920, 920, 24);
    let reference;
    for (const [button, screen] of [
      ["leaderboardButton", "leaderboardScreen"], ["soloModeButton", "startScreen"],
      ["dailyHubModeButton", "dailyHubScreen"], ["notificationButton", "friendsScreen"], ["duelButton", "socialScreen"]
    ]) {
      await page.locator("#" + button).click();
      await page.locator("#" + screen + ".active").waitFor();
      const layout = await page.locator(".topbar").evaluate(async header => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
        const frame = header.getBoundingClientRect();
        const selectors = [".brand", "#modeNavigation", "#globalPlayerBar", "#globalShopButton",
          "#notificationButton", "#leaderboardButton", "#accountButton", "#soundToggle", "#hostToggle"];
        return selectors.map(selector => {
          const rect = header.querySelector(selector).getBoundingClientRect();
          return [rect.left - frame.left, rect.top - frame.top, rect.width, rect.height].map(Math.round);
        });
      });
      const edges = await page.evaluate(() => [".topbar", ".screen.active", "footer"].map(selector => {
        const box = document.querySelector(selector).getBoundingClientRect();
        return [Math.round(box.left), Math.round(box.right)];
      }));
      assert.deepEqual(edges, [[390, 1530], [390, 1530], [390, 1530]], screen + " page edges");
      const [, modes, profile, ...icons] = layout;
      assert.ok(icons.every(([x, y, w, h], i) => w >= 44 && h >= 44 && y + h <= profile[1]
        && (!i || x >= icons[i - 1][0] + icons[i - 1][2])), screen + " utility buttons");
      assert.ok(modes[0] + modes[2] <= profile[0] && modes[1] < profile[1] + profile[3], screen + " second row");
      reference ??= layout;
      assert.deepEqual(layout, reference, screen + " header alignment");
    }
    await page.locator("#soloModeButton").click();
    await measure(1536, 864, 16);
  }

  // Check the actual app boot path and preference across page loads.
  for (const [saved, expected] of [[null, true], ["false", false], ["true", true]]) {
    await page.goto(origin + "/");
    await page.locator("#globalPlayerProfile .rush-player-title").waitFor();
    await page.locator("#soloModeButton").click();
    const toggle = page.locator("#homeHostToggle");
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute("aria-pressed"), String(expected));
    assert.equal(await page.evaluate(() => TriviaRushAudio.enabled.voice), expected);
    assert.equal(await page.locator('[data-voice-host][aria-pressed="' + !expected + '"]').count(), 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("triviaRushHost")), saved);
    if (saved !== "true") await toggle.click();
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
    if (!query) {
      await checkSharedHeader();
      await checkNameplates();
    }
    await page.evaluate(() => { document.documentElement.dataset.discordHost = "activity"; });
    for (const size of [[1497,760,16], [1280,720,16], [1180,680,16], [980,680,16], [844,560,16], [1497,760,20],
      [320,640,16], [375,704,20], [390,844,16]]) {
      await measure(...size);
    }
    // Fit the whole alias and preserve the Start button with Discord's insets.
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--discord-safe-area-inset-top", "48px");
      document.documentElement.style.setProperty("--discord-safe-area-inset-bottom", "34px");
    });
    await measure(320, 640, 20);
    await page.evaluate(() => {
      document.documentElement.style.removeProperty("--discord-safe-area-inset-top");
      document.documentElement.style.removeProperty("--discord-safe-area-inset-bottom");
    });
    await page.evaluate(() => { document.documentElement.dataset.discordHost = "browser"; });
    await measure(1536,864,16);
  }
  await page.locator("#leaderboardButton").click();
  for (const mode of ["duels", "solo"]) {
    await page.locator("select[data-filter=mode]").selectOption(mode);
    const board = page.locator("#leaderboardList");
    await board.locator(".rk-row [data-rush-frame]").first().waitFor();
    assert.equal(await board.locator("[data-rush-banner], [data-rush-plate]").count(), 0);
    assert.equal(await board.locator(".rk-person.profileTarget .rk-alias").filter({hasText:"River"}).isVisible(), true);
    assert.equal(await board.locator(".current-player").count(), 1);
    assert.equal(await board.locator(".rk-medal").count(), 3);
    assert.equal(await page.locator(".rk-pod").count(), 3);
    await page.locator(".rk-standing .rk-primary").click();
    assert.equal(await page.locator(".rk-detail .rk-fighter").count(), 2);
    await page.locator(".rk-detail .rk-secondary").click();
  }
  for (const [width, height, size, host] of [[1440,900,16,"browser"], [1024,768,20,"activity"],
      [1920,919,24,"browser"], [1440,900,16,"activity"], [768,1024,16,"browser"], [844,390,16,"activity"],
      [390,844,16,"browser"], [320,640,20,"activity"]]) {
    await page.setViewportSize({ width, height });
    const failures = await page.evaluate(async ([font, host]) => {
      document.documentElement.dataset.discordHost = host;
      document.documentElement.style.fontSize = font + "px";
      document.documentElement.getBoundingClientRect();
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
      // Rotation can trigger a second layout as the dock moves into the page.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const issues = [];
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      if (box(".topbar").bottom > box(".leaderboard-header").top + 1) issues.push("overlapping navigation");
      const grid = box(".rk-grid");
      const row = box(".rk-row");
      if (box(".rk-person").right > box(".rk-pick").left) issues.push("player and score overlap");
      if (innerWidth >= 1400) {
        const limit = host === "activity" ? 1220 : 1140;
        if (Math.abs(grid.width - limit) > 1 || box(".rk-arena").right > box(".rk-board").left) issues.push("desktop columns");
      }
      if (innerWidth >= 760 && innerHeight > 500) {
        const header = box(".topbar");
        if (Math.abs(grid.left - header.left) > 1 || Math.abs(grid.right - header.right) > 1) issues.push("ranking edges");
      }
      if (innerWidth === 1440 && row.height > 80) issues.push("row density on three-player board");
      if (innerWidth <= 390 && box(".rk-arena").bottom > box(".rk-board").top) issues.push("mobile standings");
      for (const node of document.querySelectorAll("#leaderboardScreen :is(.rk-grid, .rk-row, .rk-person, .rk-pick, .rk-toolbar, .rk-standing, .rk-pod)")) {
        if (node.scrollWidth > node.clientWidth + 1) issues.push(node.className);
        if (node.matches(".rk-person") && getComputedStyle(node).backgroundImage !== "none") issues.push("player banner");
      }
      return issues;
    }, [size, host]);
    assert.deepEqual(failures, [], "ranking layout at " + width);
  }
  await page.setViewportSize({width:1536, height:864});
  await page.evaluate(() => {
    document.documentElement.dataset.discordHost = "browser";
    document.documentElement.style.fontSize = "16px";
  });
  await page.locator("#soloModeButton").click();
  const art = await page.locator(".home-category-card").evaluateAll(cards => Promise.all(cards.map(async card => {
    const icon = card.querySelector("[data-category-icon]");
    const background = getComputedStyle(icon).backgroundImage;
    const image = new Image();
    const url = background.match(/^url\("(.+)"\)$/);
    if (!url) throw Error("Missing artwork for " + card.dataset.categoryId);
    image.src = url[1];
    await image.decode();
    return [card.dataset.categoryId, icon.dataset.categoryIcon, new URL(image.src).pathname,
      icon.getAttribute("aria-hidden"), icon.offsetWidth > 0 && icon.offsetWidth === icon.offsetHeight];
  })));
  const expected = [{ category_id: "mixed", icon_key: "brain" }, ...topics];
  assert.deepEqual(art, expected.map(({ category_id, icon_key }) =>
    [category_id, icon_key, "/icons/categories/" + icon_key + ".svg", "true", true]));
  for (const [button, icon] of [["dailyHubModeButton", "dailies"], ["soloModeButton", "solo"],
    ["partyModeButton", "party"], ["duelButton", "duels"]]) {
    const href = await page.locator("#" + button + " .nav-icon use").getAttribute("href");
    const ref = new URL(href, origin);
    assert.equal(ref.pathname + ref.hash, "/icons/navigation/" + icon + ".svg#mark");
  }
  const checkArtwork = async (selector, expected) => {
    const loaded = await page.locator(selector).evaluateAll(images => Promise.all(images.map(async img => {
      await img.decode();
      const { width, height } = img.getBoundingClientRect();
      return [new URL(img.src).pathname, img.alt, width > 0 && Math.abs(width - height) < 1];
    })));
    assert.deepEqual(loaded, expected.map(path => ["/icons/" + path + ".svg", "", true]));
  };
  const last = page.locator(".home-category-card").last();
  await last.click();
  assert.equal(await last.getAttribute("aria-pressed"), "true");
  await page.locator("#globalPlayerProfile").click();
  await page.frameLocator("#playerShowcase iframe").locator('[data-act="account"]:visible').first().click();
  await page.locator("#accountDialog[open]").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#dailyHubModeButton").click();
  await page.locator("#dailyHubScreen.active #dhToday").waitFor();
  assert.equal(await page.locator("#dailyHubScreen").evaluate(n => n.offsetWidth), 1140);
  await checkArtwork("#dailyHubScreen .dh-mode-icon", ["modes/trivia", "modes/estimate"]);
  await page.locator("#duelButton").click();
  await page.locator("#socialPanel-play").waitFor();
  assert.equal(await page.locator("#socialScreen .social-shell").evaluate(n => n.offsetWidth), 1140);
  await checkArtwork("#socialPanel-play .social-active-empty-icon", ["navigation/duels"]);
  for (const tab of ["friends", "history", "play"]) {
    await page.locator("#socialTab-" + tab).click();
    await page.locator("#socialPanel-" + tab).waitFor();
    assert.equal(await page.locator(".social-tab-panel:visible").count(), 1);
    if (tab === "friends") {
      const friends = page.locator("#socialPanel-friends .social-compact-row");
      const styled = friends.filter({ hasText: "Highlander" });
      await styled.locator(".rush-player-mini").waitFor();
      assert.equal(await styled.locator("[data-rush-banner], [data-rush-plate]").count(), 0);
      assert.ok(await styled.locator(".social-avatar").isHidden(), "avoid duplicate initials");
      assert.ok(await friends.filter({ hasText: "Willow" }).locator(".social-avatar").isVisible(), "plain fallback");
    }
  }
  await page.locator("#soloModeButton").click();
  await page.locator("#startScreen.active #startButton").waitFor();
  // A rotated phone or tablet can be wider than the desktop breakpoint.
  const touch = await browser.newPage({ hasTouch: true, reducedMotion: "reduce", serviceWorkers: "block" });
  await installFixture(touch);
  await touch.goto(origin);
  await touch.locator("#globalPlayerProfile [data-rush-plate]").waitFor();
  for (const host of ["browser", "activity"]) {
    await touch.evaluate(h => { document.documentElement.dataset.discordHost = h; }, host);
    for (const [width, height] of [[320,640], [390,844], [844,390], [768,1024], [1024,768], [1366,1024]]) {
      await touch.setViewportSize({ width, height });
      const valid = await touch.evaluate(async () => {
        await document.fonts.ready;
        await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
        const bar = document.querySelector("#globalPlayerBar");
        const name = bar.querySelector(".rush-player-name");
        const title = bar.querySelector(".rush-player-title");
        if (innerWidth >= 760 && innerHeight > 500) {
          const header = document.querySelector(".topbar").getBoundingClientRect();
          const solo = document.querySelector("#startScreen").getBoundingClientRect();
          const limit = document.documentElement.dataset.discordHost === "activity" ? 1220 : 1140;
          if (Math.abs(header.left - solo.left) > 1 || Math.abs(header.right - solo.right) > 1
            || (innerWidth === 1366 && Math.abs(header.width - limit) > 1)) return false;
        }
        return !getComputedStyle(document.documentElement).getPropertyValue("--lobby-width")
          && getComputedStyle(name, "::after").content === "none" && getComputedStyle(name).boxShadow === "none"
          && Math.abs(name.getBoundingClientRect().left - title.getBoundingClientRect().left) < 1
          && bar.scrollWidth <= bar.clientWidth + 1 && bar.getBoundingClientRect().right <= innerWidth + 1
          && [...bar.querySelectorAll("button")].every(b => b.offsetHeight >= 44 && b.scrollWidth <= b.clientWidth + 1);
      });
      assert.ok(valid, host + " touch player card at " + width);
    }
  }
  await touch.setViewportSize({ width: 844, height: 390 });
  await touch.locator("#leaderboardButton").tap();
  const firstRank = touch.locator("#leaderboardList .rk-row").first();
  await firstRank.waitFor();
  assert.ok(await firstRank.evaluate(row => row.getBoundingClientRect().bottom <= innerHeight),
    "First rank visible on a landscape phone");
  await touch.setViewportSize({ width: 390, height: 844 });
  await touch.locator("#leaderboardCategoryButton").tap();
  await touch.locator(".leaderboard-category-option").filter({ hasText: "Marvel Cinematic Universe" }).tap();
  assert.equal(await touch.locator("#leaderboardCategoryButtonText").innerText(), "Marvel Cinematic Universe");
  assert.ok(await touch.locator(".rk-toolbar").evaluate(panel =>
    [...panel.querySelectorAll("button:not(.leaderboard-category-option),select[data-filter]")].filter(button => button.offsetWidth).every(button =>
      button.offsetHeight >= 44 && button.scrollWidth <= button.clientWidth + 1)), "Ranking filters on touch");
  await touch.locator(".leaderboard-back-button").tap();
  // Exercise both Solo phases with the full signed-in header and dock.
  for (const [width, height] of [[320,640], [844,390], [820,1024], [1366,900]]) {
    await touch.setViewportSize({width,height});
    for (const id of ["gameScreen", "resultsScreen"]) {
      await touch.evaluate(id => {
        document.querySelectorAll(".screen").forEach(n => n.classList.toggle("active", n.id === id));
        window.RushPlayerIdentity.sync();
      }, id);
      await touch.locator("#" + id + ".active").waitFor();
      await touch.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
      });
      const panel = touch.locator(id === "gameScreen" ? "#gameScreen .question-card" : "#resultsScreen .result-card");
      assert.ok(await panel.evaluate(n => n.scrollWidth <= n.clientWidth + 1), id + " overflow at " + width);
      assert.equal(await touch.locator(".topbar").isVisible(), id === "resultsScreen");
      if (width >= 760 && height > 500) {
        const [header, box] = await panel.evaluate((n, selector) => [document.querySelector(selector), n]
          .map(el => el.getBoundingClientRect().toJSON()), id === "gameScreen" ? ".solo-play-bar" : ".topbar");
        assert.ok(Math.abs(header.x-box.x) < 1 && Math.abs(header.width-box.width) < 1,
          id + " edges at " + width + JSON.stringify({header, box}));
      }
    }
    await touch.locator("#changeCategory").tap();
    await touch.locator("#startScreen.active").waitFor();
  }
  await touch.setViewportSize({width:390,height:844});
  // Exercise the actual score boxes with the same decoration hook as a completed Duel.
  await touch.evaluate(() => {
    document.querySelectorAll(".screen.active").forEach(screen => screen.classList.remove("active"));
    document.body.dataset.activeScreen = "duelResultsScreen";
    document.querySelector("#duelResultsScreen").classList.add("active");
    window.RushPlayerIdentity.decorate(document.querySelector("#duelFinalOpponentName"), "Highlander", 1235);
  });
  await touch.locator("#duelResultsScreen .rush-player-mini").waitFor();
  assert.equal(await touch.locator("#duelResultsScreen :is([data-rush-banner],[data-rush-plate])").count(), 0);
  for (const width of [320, 390, 1024]) {
    await touch.setViewportSize({ width, height: 740 });
    assert.ok(await touch.evaluate(async () => {
      const scores = document.querySelector(".duel-final-scores");
      scores.getBoundingClientRect();
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await Promise.allSettled(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished));
      const [mine, theirs] = [...scores.querySelectorAll("strong")].map(s => s.getBoundingClientRect());
      return Math.abs(mine.top - theirs.top) < 1 &&
        [...scores.querySelectorAll(".rush-player-name, .rush-player-title, .rush-player-mini")]
          .every(n => n.scrollWidth <= n.clientWidth + 1);
    }), "Duel result alignment at " + width);
  }
  await touch.setViewportSize({ width: 1440, height: 900 });
  for (const documentName of ["privacy.html", "terms.html"]) {
    await touch.goto(origin + "/" + documentName);
    assert.deepEqual(await touch.locator(".wrap").evaluateAll(nodes => nodes.map(n => n.offsetWidth)),
      [1140, 1140, 1140], documentName + " page widths");
  }
  await touch.close();
  assert.deepEqual(errors, []);
  console.log("PASS shared web and Activity player card, phone and tablet touch, My Look plates, rankings, Dailies and Duels");
} finally {
  await browser.close();
}
