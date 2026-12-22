import assert from "node:assert/strict";
import { startLocalServer } from "../serve-local.mjs";
import { createTrial } from "./round.mjs";
import { recording } from "./pack.mjs";

// Use the release build, a simulated guest and the actual MP3s. No real accounts.
export async function checkProduction(browser) {
  process.env.TRIVIA_RUSH_LOCAL_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.TRIVIA_RUSH_LOCAL_SUPABASE_KEY = "voice-test-only";
  const { server, url } = await startLocalServer({ port: 0 });
  const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
  try {
    const trial = createTrial(), clips = [], errors = [], audio = [];
    page.setDefaultTimeout(8000);
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => {
      const { pathname, search } = new URL(response.url());
      if (response.ok() && pathname.startsWith("/audio/match/")) audio.push(pathname + search);
    });
    await page.exposeFunction("testRpc", (method, params) => {
      if (!["get_question_categories", "get_game_recovery", "start_solo_game",
        "get_current_solo_question", "submit_solo_answer"].includes(method)) return { data: [] };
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
          !/^\/(runtime-config|match-audio|sound-controls|voice-player|leda-host|voice-answers|app|home-redesign|discord-layout)\.js$/.test(path.pathname)) {
        return route.fulfill({ contentType: "application/javascript", body: "" });
      }
      if (path.pathname.startsWith("/audio/leda/")) clips.push(path.pathname);
      return route.continue();
    });
    await page.goto(url);
    await page.waitForSelector("#startButton:enabled");
    assert.equal(await page.getAttribute("#homeHostToggle", "aria-pressed"), "false");
    await page.click("#homeHostToggle");
    assert.equal(clips.length, 0);
    await page.click("#startButton");
    const button = page.locator("#gameScreen [data-voice-host]");
    await page.waitForSelector('#gameScreen [data-voice-state="playing"]');
    const lines = [await page.locator("#questionText").textContent(),
      ...await page.locator("#answerGrid button span:last-child").allTextContents()];
    assert.equal(lines.length, 4);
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
    assert.equal(clips.length, 8);
    await page.locator("#answerGrid button").first().click();
    assert.equal(await button.getAttribute("data-voice-state"), "idle");
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => window.startedLoops.length), 2);
    console.log("Chrome passed real match music and Leda playback, responsive sound controls, mute, pass and answer.");
  } finally {
    await page.close();
    server.close();
  }
}
