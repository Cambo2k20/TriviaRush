import assert from "node:assert/strict";
import { startLocalServer } from "../serve-local.mjs";
import { createTrial } from "./round.mjs";
import { readFileSync } from "node:fs";
import { recording, starWarsPacks } from "./pack.mjs";

// Use the release build, a simulated guest and the actual MP3s. No real accounts.
export async function checkProduction(browser) {
  process.env.TRIVIA_RUSH_LOCAL_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.TRIVIA_RUSH_LOCAL_SUPABASE_KEY = "voice-test-only";
  const { server, url } = await startLocalServer({ port: 0 });
  const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
  try {
    const trial = createTrial(Date.now, starWarsPacks()[0]), clips = [], errors = [], audio = [];
    const { categories } = JSON.parse(readFileSync(new URL("../../data/questions.json", import.meta.url)));
    const topics = categories.filter(c => c.status === "active").map(c => ({
      category_id: c.id, label: c.label, icon_key: c.icon_key, color: c.color, sort_order: c.sort_order,
      question_count: Object.values(c.target).reduce((sum, count) => sum + count, 0)
    }));
    page.setDefaultTimeout(8000);
    page.on("pageerror", error => errors.push(error.message));
    const loungeRequests = [];
    page.on("request", request => {
      const { pathname, search } = new URL(request.url());
      if (pathname === "/audio/solo-lounge.mp3") loungeRequests.push(pathname + search);
    });
    page.on("response", response => {
      const { pathname, search } = new URL(response.url());
      if (response.ok() && pathname.startsWith("/audio/match/")) audio.push(pathname + search);
    });
    await page.exposeFunction("testRpc", (method, params) => {
      if (!["get_question_categories", "get_game_recovery", "start_solo_game",
        "get_current_solo_question", "submit_solo_answer"].includes(method)) return { data: [] };
      if (method === "get_question_categories") return { data: topics };
      const data = trial(method, { ...params, duration: 60 });
      if (data.question) delete data.question.recordings;
      return { data };
    });
    await page.addInitScript(() => {
      // Keep the real decoder and destination. Count only successfully started loops.
      window.startedLoops = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const result = start.apply(this, args);
        if (this.loop) window.startedLoops.push(this.buffer.duration);
        return result;
      };
      const user = { id: "guest", is_anonymous: true };
      window.supabase = { createClient: () => ({
        auth: {
          getSession: async () => ({ data: { session: { user } } }),
          onAuthStateChange: () => ({ data: {} })
        },
        from: () => ({
          select() { return this; }, eq() { return this; },
          maybeSingle: async () => ({ data: { id: user.id, display_name: "Test" } })
        }),
        rpc: (method, params) => window.testRpc(method, params)
      }) };
    });
    await page.route("**/*", route => {
      const req = route.request(), path = new URL(req.url());
      if (path.origin !== url) return route.abort();
      if (req.resourceType() === "script" &&
          !/^\/(runtime-config|match-audio|sound-controls|voice-player|leda-host|voice-answers|app|home-redesign|unified-shell|mode-navigation|discord-layout)\.js$/.test(path.pathname)) {
        return route.fulfill({ contentType: "application/javascript", body: "" });
      }
      if (path.pathname.startsWith("/audio/leda/")) {
        clips.push(path.pathname);
        // Drop one response for the second question. Chrome should play Leda
        // using the other three original clips and one successful reload.
        if (clips.length === 6) return route.fulfill({ status: 503, body: "" });
      }
      return route.continue();
    });
    await page.goto(url);
    await page.waitForSelector("#startButton:enabled");
    const lounge = page.locator("#soloMusic");
    const loungeToggle = page.locator("#startScreen [data-solo-music]");
    const playing = () => page.waitForFunction(() => {
      const player = document.querySelector("#soloMusic");
      return !player.paused && player.currentTime > 0;
    });
    await playing();
    assert.equal(await loungeToggle.getAttribute("aria-pressed"), "true");
    assert.equal(loungeRequests[0], "/audio/solo-lounge.mp3?v=2");
    await loungeToggle.click();
    assert.ok(await lounge.evaluate(el => el.paused));
    loungeRequests.length = 0;
    await page.reload();
    await page.waitForSelector("#startButton:enabled");
    assert.equal(await loungeToggle.getAttribute("aria-pressed"), "false");
    const starWars = page.locator('[data-category-id="star_wars"].home-category-card');
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator(".home-category-card").count(), topics.length + 1);
    for (const [width, height] of [[1280, 800], [1024, 576], [390, 844], [320, 640]]) {
      await page.setViewportSize({ width, height });
      if (width < 760) await page.click("#mobileCategoryToggle");
      await starWars.waitFor({ state: "visible" });
      if (width >= 980) {
        assert.ok(await page.locator("#categoryCardGrid").evaluate(el =>
          el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1),
          "The full category grid must fit at " + width);
      }
      await starWars.click();
      assert.equal(await page.locator("#categorySelect").inputValue(), "star_wars");
      assert.equal(await page.locator("#startTitle").textContent(), "Star Wars Rush");
      assert.equal(await page.locator("#homeHostToggle").getAttribute("aria-label"), "Leda host");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width < 760) await page.click("#mobileCategoryToggle");
      await page.locator('[data-category-id="family_guy"].home-category-card').click();
      assert.equal(await page.locator("#categorySelect").inputValue(), "family_guy");
      assert.equal(await page.locator("#startTitle").textContent(), "Family Guy Rush");
      const visibleIcon = width < 760 ? "#mobileCategoryToggleIcon" : "#startTitle";
      assert.ok(await page.locator(visibleIcon + ' [data-category-icon="retro_tv"]').isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width < 760) await page.click("#mobileCategoryToggle");
      await page.locator('[data-category-id="mixed"].home-category-card').click();
    }
    await page.setViewportSize({ width: 1024, height: 576 });
    await starWars.click();
    assert.equal(await page.getAttribute("#homeHostToggle", "aria-pressed"), "true");
    assert.equal(clips.length, 0);
    assert.deepEqual(loungeRequests, [], "a saved Lounge mute survives navigation and reload");
    await loungeToggle.click();
    await playing();
    assert.equal(loungeRequests[0], "/audio/solo-lounge.mp3?v=2");
    assert.ok(await lounge.evaluate(el => el.loop && !el.paused && Math.abs(el.duration - 193.2) < .25),
      "play the complete Lobby Time recording on repeat");
    await page.click("#startButton");
    const button = page.locator("#gameScreen [data-voice-host]");
    await page.waitForSelector('#gameScreen [data-voice-state="playing"]');
    assert.ok(await lounge.evaluate(el => el.paused), "stop Lounge before the first spoken question");
    assert.equal(await page.getAttribute("#categoryIcon", "data-category-icon"), "sabres");
    const lines = [await page.locator("#questionText").textContent(),
      ...await page.locator("#answerGrid button span:last-child").allTextContents()];
    assert.equal(lines.length, 4);
    assert.equal(lines[0], starWarsPacks()[0][0].question);
    assert.deepEqual(clips.sort(), lines.map(text => "/audio/leda/" + recording(text).file).sort());
    for (const [width, height] of [[1280, 800], [1024, 576], [390, 844], [320, 640]]) {
      await page.setViewportSize({ width, height });
      assert.ok(await button.evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.width >= 44 && r.left >= 0 && r.right <= innerWidth &&
          r.left >= el.previousElementSibling.getBoundingClientRect().right - 1 &&
          r.right <= el.nextElementSibling.getBoundingClientRect().left + 1;
      }), "Solo voice control overlaps other controls at " + width);
    }
    await button.click();
    assert.equal(await button.getAttribute("aria-pressed"), "false");
    assert.equal(await button.getAttribute("data-voice-state"), "idle");
    await page.waitForFunction(() => window.startedLoops.length === 1);
    assert.ok(audio.includes("/audio/match/party-rush.mp3?v=2"));
    assert.ok(audio.includes("/audio/match/question.mp3?v=2"));
    assert.ok(!audio.some(path => path.includes("the-climb.mp3")), "Solo should not download The Climb");
    assert.ok(Math.abs(await page.evaluate(() => window.startedLoops[0]) - 30) < .1,
      "Chrome should decode the new 30-second track");
    const sound = page.locator("#gameScreen [data-audio-settings]");
    await sound.click();
    const dialog = page.locator("#soundDialog[open]");
    await dialog.waitFor();
    const loungeSetting = dialog.locator("[data-lounge]");
    assert.equal(await loungeSetting.getAttribute("aria-pressed"), "true");
    await loungeSetting.click();
    assert.equal(await loungeToggle.getAttribute("aria-pressed"), "false");
    await loungeSetting.click();
    assert.ok(await lounge.evaluate(el => el.paused), "changing Lounge must not interrupt the match");
    for (const [width, height] of [[320, 640], [640, 360], [1024, 576]]) {
      await page.setViewportSize({ width, height });
      assert.ok(await dialog.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.scrollWidth <= el.clientWidth && r.left >= 0 && r.right <= innerWidth &&
          [...el.querySelectorAll("input")].every(input => input.getBoundingClientRect().width >= 80);
      }), "Sound controls fit at " + width);
    }
    const toggle = dialog.locator("[data-channel=music] button");
    await toggle.click();
    assert.equal(await dialog.locator("#musicVolume").inputValue(), "0");
    await toggle.click();
    await page.waitForFunction(() => window.startedLoops.length === 2);
    assert.equal(await dialog.locator("#musicVolume").inputValue(), "26");
    const effects = dialog.locator("#effectsVolume");
    await effects.press("Home");
    assert.equal(await effects.getAttribute("aria-valuetext"), "Muted");
    await effects.press("ArrowRight");
    assert.equal(await effects.inputValue(), "1");
    await dialog.locator("button[value=done]").click();
    await dialog.waitFor({ state: "hidden" });
    await page.keyboard.press("p");
    await page.waitForFunction(() => document.querySelector("#questionNumber").textContent === "2");
    assert.equal(clips.length, 4);
    await sound.click();
    await dialog.locator("[data-channel=voice] button").click();
    await dialog.locator("button[value=done]").click();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    await page.waitForSelector('#gameScreen [data-voice-state="playing"]');
    assert.equal(clips.length, 9);
    assert.equal(clips.slice(4).filter(path => path === clips[5]).length, 2);
    assert.equal(new Set(clips.slice(4)).size, 4);
    await sound.click();
    await dialog.locator("#ledaContent").selectOption("question");
    await dialog.locator("#ledaSpeed").selectOption("1.2");
    assert.equal(await dialog.locator("#replayLeda").isVisible(),true);
    await dialog.locator("#replayLeda").click();
    await dialog.waitFor({state:"hidden"});
    await page.waitForSelector('#gameScreen [data-voice-state="playing"]');
    assert.equal(await page.locator("#questionNumber").textContent(),"2");
    assert.deepEqual(await page.evaluate(()=>window.TriviaRushVoice.settings()),{content:"question", rate:1.2});
    await page.keyboard.press("p");
    await page.waitForFunction(()=>document.querySelector("#questionNumber").textContent==="3");
    await page.waitForSelector('#gameScreen [data-voice-state="playing"]');
    const prompt=await page.locator("#questionText").textContent();
    assert.equal(clips.at(-1),"/audio/leda/"+recording(prompt).file);
    await page.locator("#answerGrid button").first().click();
    assert.equal(await button.getAttribute("data-voice-state"), "idle");
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => window.startedLoops.length), 2);
    console.log("Chrome passed Lounge, match music and Leda playback, responsive sound controls, mute, pass and answer.");
  } finally {
    await page.close();
    server.close();
  }
}
