import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { startLocalServer } from "./serve-local.mjs";
import { checkSoloHome } from "./mobile-solo-checks.mjs";

// A local release build and fictional accounts. Only capture these fixtures.
const capture = process.argv.includes("--capture");
const output = "artifacts/mobile-frame";
if (capture) await mkdir(output, { recursive: true });
const { categories } = JSON.parse(await readFile(new URL("../data/questions.json", import.meta.url)));
const topics = categories.filter(c => c.status === "active").map(c => ({
  category_id: c.id, label: c.label, icon_key: c.icon_key, color: c.color, sort_order: c.sort_order,
  question_count: Object.values(c.target).reduce((sum, n) => sum + n, 0)
}));
const sizes = [[320, 640], [390, 704], [390, 844]];
process.env.TRIVIA_RUSH_LOCAL_SUPABASE_URL = "http://127.0.0.1:54321";
process.env.TRIVIA_RUSH_LOCAL_SUPABASE_KEY = "mobile-layout-only";
const { server, url } = await startLocalServer({ port: 0 });
const errors = [];
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 320, height: 640 },
    locale: "en-GB", isMobile: true, deviceScaleFactor: 2, hasTouch: true,
    reducedMotion: "reduce", serviceWorkers: "block" });
  page.setDefaultTimeout(4500);
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    const req = route.request(), path = new URL(req.url());
    if (path.origin !== url) return route.abort();
    if (req.resourceType() === "script" &&
        !/^\/(private-party|runtime-config|match-audio|sound-controls|voice-player|leda-host|app|home-redesign|unified-shell|mode-navigation|discord-layout|daily-server|server-membership|the-climb|party-(history|competition|social|rush))\.js$/.test(path.pathname)) {
      return route.fulfill({ contentType: "application/javascript", body: "" });
    }
    return route.continue();
  });
  await page.addInitScript(topics => {
    const params = new URLSearchParams(location.search);
    const user = { id: "player", email: "player@example.test", is_anonymous: params.has("guest") };
    window.measureTarget = el => {
      const { left, top, width, height, right, bottom } = el.getBoundingClientRect();
      const points = [[left + width/2, top + height/2], [left+8, top+8], [right-8, top+8],
        [left+8, bottom-8], [right-8, bottom-8]].map(point => point.map(Math.round));
      const misses = [];
      for (const [x, y] of points) {
        const hit = document.elementFromPoint(x, y);
        if (!el.contains(hit)) misses.push([x, y, hit?.id || hit?.localName || "outside"]);
      }
      return { width, height, top, bottom, left, right, points, misses };
    };
    document.addEventListener("DOMContentLoaded", () => {
      if (params.has("large")) {
        const style = document.documentElement.style;
        style.fontSize = "125%";
        style.setProperty("--discord-safe-area-inset-top", "48px");
        style.setProperty("--discord-safe-area-inset-bottom", "34px");
      }
      // Resolve the original layout before navigation moves into its own row.
      // Record the first enabled dock in the browser, before a frame or a
      // Playwright round trip can hide a transient overlap.
      const shell = document.querySelector(".app-shell");
      shell.getBoundingClientRect();
      const start = document.getElementById("startButton");
      const observer = new MutationObserver(() => {
        const dock = document.querySelector("body > .header-actions");
        if (!dock || start.disabled) return;
        observer.disconnect();
        window.firstDock = {
          shellBottom: shell.getBoundingClientRect().bottom,
          top: dock.getBoundingClientRect().top,
          buttons: Object.fromEntries([...dock.querySelectorAll(".mobile-utility-button:not([hidden])")]
            .map(button => [button.id, window.measureTarget(button)]))
        };
      });
      observer.observe(document.body, { childList: true });
      observer.observe(start, { attributes: true, attributeFilter: ["disabled"] });
    }, { capture: true, once: true });
    const ranks = [1, 2, 3].map((rank, i) => ({ leaderboard_rank: rank, display_name: ["Alex", "Sam", "Jo"][i],
      is_current_player: i === 1, high_score: 2667 - 100 * i, accuracy_percent: 69.8, best_streak: 11 }));
    window.unread = 0;
    window.supabase = { createClient: () => ({
      auth: { getSession: async () => ({ data: { session: { user } } }), onAuthStateChange: () => ({ data: {} }) },
      from: () => ({ select() { return this; }, eq() { return this; },
        maybeSingle: async () => ({ data: { id: user.id, display_name: "Sam", account_number: 1234 } }) }),
      channel: () => ({ on(_event, _filter, fn) { window.notify = fn; return this; }, subscribe() {} }),
      rpc: async method => ({ data: ({
        get_question_categories: topics, get_leaderboard_v2: ranks, get_my_leaderboard_rank_v2: [ranks[1]],
        get_unread_notification_count: window.unread, get_game_recovery: {},
        start_solo_game: {
          run_id: "local", server_now: new Date().toISOString(), ends_at: new Date(Date.now() + 60000).toISOString(),
          question: { position: 1, category_label: "Test", question: "Select a shape", answers: ["Circle", "Square", "Triangle"] }
        }
      })[method] ?? [] })
    }) };
  }, topics);
  const at = selector => page.locator(selector);
  const settle = () => page.evaluate(async () => {
    // Flush the new text size before waiting for the fonts it selects.
    document.documentElement.getBoundingClientRect();
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  async function measureStart() {
    // A wrapped goal adds one line at 320 px with larger text. Wait for the
    // actual layout to settle, then retain the same five pixels for all taps.
    await at("#mobileSoloGoal strong").waitFor();
    await at("#startButton").evaluate(async button => {
      let previous, stable = 0;
      for (let i = 0; i < 30; i++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const { x, y, width, height } = button.getBoundingClientRect();
        const current = [x, y, width, height].join(",");
        stable = previous === current ? stable + 1 : 0;
        if (stable === 3) return;
        previous = current;
      }
      throw Error("Start moved throughout the layout check");
    });
    return checkTarget("#startButton");
  }
  async function resize(width, height, top = 0, bottom = 0, percent = 100, left = 0, right = 0) {
    await page.setViewportSize({ width, height });
    await page.evaluate(({ top, bottom, percent, left, right }) => {
      const style = document.documentElement.style;
      style.fontSize = percent + "%";
      for (const [edge, size] of Object.entries({ top, bottom, left, right })) {
        style.setProperty("--discord-safe-area-inset-" + edge, size ? size + "px" : "");
      }
      document.querySelector(".app-shell").scrollTop = 0;
      window.scrollTo(0, 0);
    }, { top, bottom, percent, left, right });
    await settle();
  }
  function assertTarget(selector, report, min = 44) {
    assert.ok(report && !report.misses.length && report.height >= min && report.width >= min,
      selector + " at " + JSON.stringify(page.viewportSize()) + " " + JSON.stringify(report));
    return report;
  }
  async function checkTarget(selector, min = 44) {
    return assertTarget(selector, await at(selector).evaluate(el => window.measureTarget(el)), min);
  }
  async function snapshot(name) {
    if (capture) await page.screenshot({ path: output + "/" + name + ".png", scale: "css" });
  }
  async function tapStart(x, y) {
    // Catch the real activation without submitting an answer or starting a
    // countdown. Retain the hit details if the browser retargets the tap.
    await page.evaluate(() => {
      window.tapResult = {};
      for (const type of ["pointerdown", "click"]) {
        document.addEventListener(type, event => {
          const button = event.target.closest("button");
          window.tapResult[type] = button?.id || event.target.localName + "." + event.target.className;
          if (type === "click") {
            event.stopImmediatePropagation();
            event.preventDefault();
          }
        }, { capture: true, once: true });
      }
    });
    await page.touchscreen.tap(x, y);
    const hit = await page.evaluate(() => ({
      ...window.tapResult, rect: document.querySelector("#startButton").getBoundingClientRect().toJSON(),
      scroll: document.querySelector(".app-shell").scrollTop, zoom: visualViewport.scale
    }));
    assert.equal(hit.click, "startButton", "Tap " + x + "," + y + " " + JSON.stringify(hit));
    assert.equal(hit.scroll, 0);
  }
  async function firstTap(query, point = 0) {
    await page.goto(url + "/" + query, { waitUntil: "domcontentloaded" });
    await at("#startButton:enabled").waitFor();
    const first = await page.evaluate(() => window.firstDock);
    assert.ok(first, "Expected the first enabled dock on " + query);
    const { buttons, shellBottom, top } = first;
    for (const id of ["accountButton", "homeButton", "leaderboardButton"]) {
      assertTarget(query + " first #" + id, buttons[id]);
    }
    if (query.includes("guest")) assert.equal(buttons.notificationButton, undefined);
    else assertTarget(query + " first #notificationButton", buttons.notificationButton);
    assert.ok(shellBottom <= top, JSON.stringify({ query, shellBottom, top }));
    // Use the recorded pixel. A locator tap could wait for the overlap to pass.
    await page.touchscreen.tap(...buttons.accountButton.points[point]);
    assert.ok(await at("#accountDialog[open]").isVisible(), "First Account tap " + query + " point " + point);
  }
  // Each tap is the first interaction on a fresh page. Centre, top left, bottom left.
  for (const point of [0, 1, 3]) await firstTap("?guest", point);
  for (const query of ["", "?guest&large", "?large"]) await firstTap(query);
  await page.setViewportSize({ width: 704, height: 320 });
  for (const query of ["?guest", ""]) await firstTap(query);
  console.log("PASS first dock hit areas and Account taps on fresh guest and signed-in loads", browser.version());
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(url + "/?guest");
  await at("#startButton:enabled").waitFor();
  const serverEntries = "#partyModeButton:not([data-private]):visible,[data-open-daily]:visible,.party-entry:visible";
  assert.equal(await at(serverEntries).count(), 0, "Guest has no server actions");
  assert.equal(await at("#notificationButton").isVisible(), false);
  await checkTarget("#accountButton");
  await at("#partyModeButton[data-private]").click();
  await at("#privateParty [data-account]").click();
  await at("#accountDialog[open]").waitFor();
  await page.goto(url);
  await at("#startButton:enabled").waitFor();
  await at("#homeSoloStats").waitFor();
  assert.equal(await at(serverEntries).count(), 0, "Web player has no server actions");
  await at("#partyModeButton[data-private]").click();
  await at("#privateParty [value=create]").waitFor();
  await at("#privateParty [data-close]").click();
  // The local party owns this shop. Keep the web session separate from it.
  for (const file of ["cosmetics.js", "shop.js"]) {
    await page.addScriptTag({ content: await readFile(file, "utf8") });
  }
  await page.evaluate(() => {
    const sdk = { guildId: "test", instanceId: "layout", commands: { openInviteDialog() {} }, subscribe() {} };
    const shop = window.createRushShop({ rpc: async () => ({ data: {
      spending: false, balance: 205, equipped: {}, items: []
    } }), refreshWallet() {} });
    shop.setPlayer("player", "Player 1");
    window.party = window.createPartyRush({
      shop,
      getContext: () => ({ user: { id: "player" }, sdk }),
      request: async () => ({ data: {
        phase: "lobby", step: "lobby", host: 1, me: 1, mode: "rush", number: 0, best_of_three: true,
        players: Array.from({ length: window.count }, (_, i) => ({
          seat: i+1, name: "Player " + (i+1), level: 8, ready: true, online: true, playing: false,
          title: i === 0 ? "Developer’s Nightmare" : null, friend: i === 0 ? null : "none"
        })),
        votes: [window.count, 0], vote: 0, next_picker: 1, server_now: new Date().toISOString(),
        solo_stats: { rush: { games: 4, best: 1314, average: 804, hits: 11, streak: 3, accuracy: 53 } }
      } }),
      competition: async () => ({ data: { me: {}, last_win: { names: ["Player 2"], score: 1596 }, weekly: [],
        week_start: "2026-12-21T00:00:00Z", week_end: "2026-12-28T00:00:00Z" } }),
      history: async () => ({ data: { games: [] } })
    });
    window.party.reset(false);
  });
  for (const [w, h] of sizes) {
    for (const [top, bottom, scale] of [[0, 0, 100], [48, 34, 125]]) {
      await resize(w, h, top, bottom, scale);
      const start = await measureStart();
      const brand = await checkTarget(".brand");
      const category = await checkTarget("#mobileCategoryToggle");
      for (const button of ["homeButton", "leaderboardButton", "notificationButton", "accountButton",
        "soloModeButton", "duelButton"]) assert.ok((await checkTarget("#" + button)).bottom <= h - bottom);
      const dock = await at("body > .header-actions").boundingBox();
      await checkTarget("#soundToggle");
      assert.equal(await at(".mobile-audio [data-voice-host]").isVisible(), false);
      await checkTarget("#homeHostToggle");
      await checkTarget("#startScreen [data-solo-music]");
      assert.ok(brand.top >= top && brand.top <= top + 10 && dock.y + dock.height <= h);
      assert.ok(start.bottom + 8 <= dock.y && category.bottom <= (await at("#mobileSoloGoal").boundingBox()).y);
      assert.equal(await at("#notificationBadge").isVisible(), false);
      assert.equal(await at(".app-shell").evaluate(el => el.scrollTop === 0 && el.scrollWidth <= el.clientWidth), true);
      await snapshot("home-" + w + "x" + h + "-" + scale);
      // A locator click could scroll a covered button into view. Tap the actual pixel.
      for (const [x, y] of start.points) await tapStart(x, y);
      console.log("PASS Solo tap", w, h, scale+"%", "Start ends at", Math.round(start.bottom), "dock begins at", dock.y);
    }
    await resize(w, h);
    for (const count of [1, 2, 4, 6, 16]) {
      await page.evaluate(n => { window.count = n; window.party.open(); }, count);
      await at("[data-party=start]").waitFor();
      await settle();
      await checkTarget("[data-party=start]");
      await checkTarget("#partyLeave");
      await checkTarget("#partyDialog [data-voice-host]");
      await checkTarget("#partyDialog [data-audio-settings]");
      await checkTarget(".shop-entry");
      assert.equal(await at(".party-row").count(), count);
      const rows = await at("#partyDialog").evaluate(el => {
        const clip = el.getBoundingClientRect();
        return [...el.querySelectorAll(".party-row")].filter(row => {
          const rect = row.getBoundingClientRect();
          return rect.height > 0 && rect.top >= clip.top && rect.bottom <= clip.bottom;
        }).length;
      });
      assert.equal(rows, Math.min(count, 4), "Show up to four complete seats before scrolling");
      console.log("PASS lobby", w, h, count, "players,", rows, "full rows before scrolling");
      await snapshot("lobby-" + w + "x" + h + "-" + count);
      await at("#partyInvite").evaluate(el => el.scrollIntoView({ block: "end", behavior: "instant" }));
      await checkTarget("#partyInvite");
      await page.evaluate(() => window.party.reset(false));
    }
    await resize(w, h, 48, 34, 125);
    await page.evaluate(() => { window.count = 4; window.party.open(); });
    await at(".shop-entry strong").waitFor();
    await settle();
    await snapshot("party-enlarged-" + w + "x" + h);
    await checkTarget("#partyLeave");
    await checkTarget("#partyDialog [data-voice-host]");
    await checkTarget("#partyDialog [data-audio-settings]");
    assert.ok(await at("#partyDialog").evaluate(el => el.scrollWidth <= el.clientWidth));
    await checkTarget("[data-party=start]");
    await page.evaluate(() => window.party.reset(false));
  }
  await resize(844, 390, 12, 16, 100, 36, 20);
  const landscapeStart = await checkTarget("#startButton");
  assert.equal(await at(".mobile-audio [data-voice-host]").isVisible(), false);
  await checkTarget("#soundToggle");
  assert.ok(landscapeStart.left >= 36 && landscapeStart.top >= 12);
  await snapshot("landscape");
  await at("#homeHostToggle").scrollIntoViewIfNeeded();
  const landscapeHost = await checkTarget("#homeHostToggle");
  await checkTarget("#startScreen [data-solo-music]");
  assert.ok(landscapeHost.right <= 844 - 20 && landscapeHost.top >= 12);
  await resize(390, 704, 48, 34);
  await page.evaluate(() => { window.count = 4; window.party.open(); });
  await at(".shop-entry strong").waitFor();
  await settle();
  assert.ok((await checkTarget("#partyLeave")).top >= 48);
  await checkTarget("[data-party=start]");
  await snapshot("lobby-insets");
  await at(".shop-entry").tap();
  await at("#shopDialog[open]").waitFor();
  assert.ok((await checkTarget("#shopClose")).top >= 48);
  await at("#shopClose").tap();
  await page.evaluate(() => { document.documentElement.dataset.discordLayout = "pip"; });
  await at("#discordPipNotice").waitFor();
  assert.equal(await at("#partyDialog").isVisible(), false);
  await page.evaluate(() => { document.documentElement.dataset.discordLayout = "focused"; });
  await checkTarget("#partyLeave");
  await page.evaluate(() => window.party.reset(false));
  // A keyboard may shrink visualViewport without resizing the layout viewport.
  await page.evaluate(() => {
    document.querySelector("#playerNameDialog").showModal();
    document.querySelector("#playerNameInput").focus();
    Object.defineProperty(visualViewport, "height", { configurable: true, value: 360 });
    visualViewport.dispatchEvent(new Event("resize"));
  });
  await settle();
  const keyboard = await at("#playerNameDialog").boundingBox();
  assert.ok(keyboard.y >= 48 && keyboard.y + keyboard.height <= 360 - 34, JSON.stringify(keyboard));
  await at("#playerNameConfirmButton").focus();
  await checkTarget("#playerNameConfirmButton");
  await snapshot("keyboard");
  await page.evaluate(() => {
    document.querySelector("#playerNameDialog").close();
    delete visualViewport.height;
    visualViewport.dispatchEvent(new Event("resize"));
  });
  await settle();
  await checkTarget("#startButton");
  console.log("PASS guest restrictions, rotation, shop, insets and simulated keyboard");
  assert.equal(await at("#homeHostToggle").getAttribute("aria-pressed"), "true");
  await at("#homeHostToggle").tap();
  assert.equal(await at("#hostToggle").getAttribute("aria-pressed"), "false");
  await at("#soundToggle").tap();
  await checkTarget("#soundDialog .mix-close");
  await at("#soundDialog [data-lounge]").tap();
  assert.equal(await at("#soundDialog [data-lounge]").getAttribute("aria-pressed"), "false");
  await at("#soundDialog .mix-close").tap();
  assert.equal(await at("#soundToggle").evaluate(el => el === document.activeElement), true);
  assert.equal(await at('#soundDialog [data-channel="voice"] button').getAttribute("aria-pressed"), "false");
  await at("#homeHostToggle").tap();
  assert.equal(await at("#hostToggle").getAttribute("aria-pressed"), "true");
  assert.equal(await at("#startScreen [data-solo-music]").getAttribute("aria-pressed"), "false");
  await at("#startScreen [data-solo-music]").tap();
  assert.equal(await at("#soundDialog [data-lounge]").getAttribute("aria-pressed"), "true");
  for (const count of [1, 100, 0]) {
    await page.evaluate(n => { window.unread = n; window.notify(); }, count);
    await settle();
    assert.equal(await at("#notificationBadge").isVisible(), count > 0);
    assert.equal(await at("#notificationBadge").textContent(), count > 99 ? "99+" : String(count));
  }
  for (const w of [699, 700, 701, 709, 710, 711, 759, 760, 761, 1280, 390]) {
    await resize(w, 800);
    assert.equal(await at("body > .header-actions").count(), Number(w < 760));
    assert.equal(await at("#homeButton").isVisible(), w < 760);
    assert.equal(await at("#soundToggle").count(), 1);
    await checkTarget("#soundToggle");
    await checkTarget("#startButton");
    if (w === 1280) await snapshot("desktop");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await at("#duelButton").tap();
  await at("#socialScreen.active").waitFor();
  await checkTarget("#homeButton");
  await at("#homeButton").tap();
  await settle();
  await at("#mobileCategoryToggle").tap();
  const last = at(".home-category-card").last();
  await last.focus();
  await checkTarget(".home-category-card:last-child");
  await last.tap();
  await at("#homeButton").tap();
  await settle();
  await checkTarget("#mobileCategoryToggle");
  await at("#leaderboardButton").tap();
  await at("#leaderboardScreen.active").waitFor();
  await at("#howToButton").focus();
  await checkTarget("#howToButton", 1);
  await at("#homeButton").tap();
  await settle();
  await checkTarget("#startButton");
  await page.evaluate(() => { document.documentElement.dataset.discordLayout = "grid"; });
  await settle();
  await checkTarget("#startButton");
  await page.evaluate(() => { document.documentElement.dataset.discordLayout = "pip"; });
  assert.equal(await at("#discordPipNotice").isVisible(), true);
  assert.equal(await at("#startButton").isVisible(), false);
  await page.evaluate(() => { document.documentElement.dataset.discordLayout = "focused"; });
  await at("#startButton").tap();
  await at("#countdownScreen.active").waitFor();
  assert.ok(await at("#soloModeButton").isDisabled() && await at("#duelButton").isDisabled());
  assert.equal(await at("body > .header-actions").isVisible(), false);
  await at("#gameScreen.active").waitFor();
  await settle();
  assert.equal(await at("body > .header-actions").isVisible(), false);
  assert.equal(await at(".mobile-audio").isVisible(), false);
  await checkTarget("#answerGrid .answer-button:last-child");
  await checkTarget("#gameScreen [data-voice-host]");
  await checkTarget("#roundMusicToggle");
  assert.ok(await at(".topbar").isHidden());
  await snapshot("round");
  // Presentation-only fixtures cover the two different result layouts.
  for (const id of ["resultsScreen", "duelResultsScreen"]) {
    await page.evaluate(id => {
      document.querySelector(".screen.active").classList.remove("active");
      document.getElementById(id).classList.add("active");
      document.getElementById("homeButton").hidden = false;
    }, id);
    await settle();
    await checkTarget("#homeButton");
    await checkTarget("#soundToggle");
    const result = await at("#" + id).boundingBox();
    const dock = await at("body > .header-actions").boundingBox();
    await snapshot(id);
    if (id === "resultsScreen") {
      await checkTarget("#playAgainButton");
      await checkTarget("#changeCategory");
      await at("#resultLeaderboard").scrollIntoViewIfNeeded();
      const link = await checkTarget("#resultLeaderboard");
      assert.ok(link.bottom <= dock.y + 1, "last recap action clears the dock");
      await at(".app-shell").evaluate(node => { node.scrollTop = 0; });
    } else {
      assert.ok(result.y + result.height <= dock.y + 1, JSON.stringify({ id, result, dock }));
    }
    assert.ok(await at("#" + id).evaluate(el => parseFloat(getComputedStyle(el).paddingBottom) <= 16));
  }
  assert.deepEqual(errors, []);
  console.log("PASS mobile navigation, focus, alerts, sound, PIP and round lock");
  await page.close();
  await checkSoloHome(browser, url, topics, capture, true);
  await checkSoloHome(browser, url, topics, capture);
} finally {
  await browser?.close();
  server.close();
}
