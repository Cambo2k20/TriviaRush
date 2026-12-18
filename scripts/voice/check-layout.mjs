import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { startPreview } from "./serve.mjs";

// Empty pack forces the real Solo client to use its browser voice. No Google account in CI.
const folder = await mkdtemp(join(tmpdir(), "trivia-voice-ui-"));
const { server, url } = await startPreview({ port: 0, folder });
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (new URL(request.url()).origin !== url) errors.push("Non-local request from preview");
  });
  await page.addInitScript(() => {
    window.utterances = [];
    Object.defineProperty(window, "speechSynthesis", { value: {
      cancel() {}, speak(line) { window.utterances.push(line.text); }
    } });
  });
  const sizes = [[1280, 800], [1024, 576], [390, 844], [320, 640]];
  await page.goto(url);
  await page.waitForSelector("#startButton:enabled");
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    assert.ok(await page.locator("#startButton").evaluate(el => {
      const button = el.getBoundingClientRect(), panel = el.parentElement.getBoundingClientRect();
      return button.x >= panel.x && button.right <= panel.right + 1 && button.bottom <= panel.bottom + 1;
    }), "Start button escapes its panel at " + width);
  }
  await page.click("#startButton");
  await page.getByText("Browser voice", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.utterances.length), 1);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const fits = await page.evaluate(() => {
      const buttons = [...document.querySelectorAll("#answerGrid button")];
      return buttons.length === 3 && document.documentElement.scrollWidth <= innerWidth &&
        buttons.every(button => button.firstElementChild.getBoundingClientRect().right + 2 <
          button.lastElementChild.getBoundingClientRect().left);
    });
    assert.ok(fits, "Overlapping answer or horizontal scroll at " + width);
  }
  await page.click("#repeatQuestion");
  await page.waitForFunction(() => window.utterances.length === 2);
  await page.click("#hostToggle");
  assert.ok(await page.locator("#repeatQuestion").isDisabled());
  await page.keyboard.press("p");
  await page.waitForFunction(() => document.querySelector("#questionNumber").textContent === "2");
  assert.equal(await page.evaluate(() => window.utterances.length), 2);
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#questionNumber").textContent === "2");
  assert.equal(await page.locator("#hostToggle").getAttribute("aria-pressed"), "false");
  await page.click("#hostToggle");
  await page.waitForFunction(() => window.utterances.length === 1);
  assert.deepEqual(errors, []);
  console.log("Solo voice preview passed four viewport checks, fallback, replay, mute, pass and reload.");
} finally {
  await browser?.close();
  server.close();
  await rm(folder, { recursive: true, force: true });
}
