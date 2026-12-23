import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { startPreview } from "./serve.mjs";
import { bank, plan } from "./pack.mjs";
import { writeCatalogue } from "./catalogue.mjs";
import { checkProduction } from "./check-production.mjs";

// Empty pack forces the real Solo client to use its browser voice. No Google account in CI.
const folder = await mkdtemp(join(tmpdir(), "trivia-voice-ui-"));
const { server, url } = await startPreview({ port: 0, folder });
let browser;
try {
  // Test a launch with permission to play before the first gesture.
  browser = await chromium.launch({ channel: "chrome", headless: true,
    args: ["--autoplay-policy=no-user-gesture-required"] });
  await checkProduction(browser);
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

  // Use short silent MPEG-2 Layer III frames to exercise the file-based listener.
  const deck = [bank()[0], bank().find(c => c.id === "mythology-102")];
  const frame = Buffer.alloc(96);
  frame.set([0xff, 0xf3, 0x44, 0xc4]);
  const bytes = Buffer.concat(Array(20).fill(frame));
  for (const clip of plan(deck)) await writeFile(join(folder, clip.file), bytes);
  await writeCatalogue(folder, deck);
  const reader = await browser.newPage();
  reader.setDefaultTimeout(8000);
  reader.on("pageerror", err => errors.push(err.message));
  reader.on("request", req => { if (!req.url().startsWith("file:")) errors.push("Network request from the offline listener"); });
  await reader.goto(pathToFileURL(join(folder, "Listen.html")).href);
  await reader.getByRole("button", { name: "Next" }).click();
  assert.equal(await reader.locator("h1").innerText(), deck[1].question);
  for (const [width, height] of sizes) {
    await reader.setViewportSize({ width, height });
    assert.ok(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await reader.locator("#play").click();
  await reader.getByText("Finished", { exact: true }).waitFor();
  await reader.locator("#options button").first().click();
  await reader.locator("#play").click();
  assert.equal(await reader.locator("#status").innerText(), "");
  await reader.locator("#category").selectOption({label: deck[0].category});
  await reader.locator("#search").fill("kelpie");
  assert.equal(await reader.locator("#position").innerText(), "0 matches");
  await reader.locator("#category").selectOption("");
  assert.equal(await reader.locator("h1").innerText(), deck[1].question);
  assert.deepEqual(errors, []);
  console.log("Offline recording catalogue passed file playback, stop, search, category and layout checks.");
} finally {
  await browser?.close();
  server.close();
  await rm(folder, { recursive: true, force: true });
}
