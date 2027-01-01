import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";

const script = readFileSync("client-updates.js", "utf8");

function fixture(t) {
  const { window } = new JSDOM(`
    <span id="patchNumber" data-patch="155">Patch 155</span>
    <section class="screen active" id="startScreen"></section>
    <dialog></dialog>
  `, { url: "https://example.test/?duel=private", pretendToBeVisual: true });
  t.after(() => window.close());
  const { document, navigator, sessionStorage } = window;
  let now = 0, next;
  const f = {
    window, document, screen: document.querySelector("section"),
    requests: [], reloads: 0, busy: false,
    marker: () => Response.json({ patch: "156" }),
    home: () => new Response('<span data-patch="156">Patch 156</span>'),
    async tick(delay) {
      assert.equal(next?.delay, delay);
      now += delay;
      return next.callback();
    }
  };
  runInNewContext(script, {
    window, document, navigator, sessionStorage, AbortSignal,
    performance: { now: () => now },
    location: { reload: () => f.reloads++ },
    setTimeout(callback, delay) { next = { callback, delay }; return next; },
    clearTimeout() { next = null; },
    async fetch(url, options) {
      f.requests.push([url, options.cache, options.credentials, options.referrerPolicy]);
      return url === "./patch.json" ? f.marker() : f.home();
    }
  });
  window.watchTriviaRushUpdates(() => f.busy);
  return f;
}

test("waits through matches, results, pending actions, all dialogs and unfinished input", async t => {
  const f = fixture(t);
  f.screen.id = "countdownScreen";
  await f.tick(60_000);
  for (const name of ["gameScreen", "duelWaitingScreen", "duelGameScreen", "resultsScreen", "duelResultsScreen", "unknown"]) {
    f.screen.id = name;
    await f.tick(5_000);
  }
  f.screen.id = "dailyHubScreen";
  f.busy = true;
  await f.tick(5_000);
  f.busy = false;
  const dialog = f.document.querySelector("dialog");
  for (const id of ["partyDialog", "privateParty", "dailyHubDialog", "numeric", "accountDialog"]) {
    dialog.id = id;
    dialog.open = true;
    await f.tick(5_000);
  }
  dialog.open = false;
  f.screen.id = "socialScreen";
  const input = f.document.createElement("input");
  f.screen.append(input);
  input.focus();
  await f.tick(5_000);
  input.value = "ABC";
  input.blur();
  await f.tick(5_000);
  assert.equal(f.requests.length, 0);
  input.value = "";
  await f.tick(5_000);
  assert.equal(f.reloads, 1);
  assert.deepEqual(f.requests, ["./patch.json", "./"].map(url => [url, "no-store", "omit", "no-referrer"]));
});

test("rechecks safety after both network waits, then resumes without a reload loop", async t => {
  const f = fixture(t);
  const { marker, home } = f;
  f.marker = () => { f.busy = true; return marker(); };
  await f.tick(60_000);
  assert.equal(f.requests.length, 1);
  f.busy = false;
  f.marker = marker;
  f.home = () => { f.screen.id = "gameScreen"; return home(); };
  await f.tick(5_000);
  assert.equal(f.reloads, 0);
  f.screen.id = "startScreen";
  f.home = home;
  await f.tick(5_000);
  await f.tick(60_000);
  assert.equal(f.reloads, 1);
});

test("unchanged, unavailable, malformed or partially published builds never reload", async t => {
  const f = fixture(t);
  const { marker, home } = f;
  for (const response of [() => Response.json({patch:"155"}), () => { throw Error("offline"); },
    () => new Response("<html>"), () => Response.json({patch:"156"}, {status:503}), () => Response.json({patch:"invalid"})]) {
    f.marker = response;
    await f.tick(60_000);
  }
  assert.equal(f.requests.length, 5);
  f.marker = marker;
  f.home = () => new Response('<span data-patch="155">Patch 155</span>');
  await f.tick(60_000);
  assert.equal(f.reloads, 0);
  Object.defineProperty(f.document, "hidden", { value: true, configurable: true });
  await f.tick(60_000);
  assert.equal(f.requests.length, 7);
  f.home = home;
  Object.defineProperty(f.document, "hidden", { value: false });
  f.document.dispatchEvent(new f.window.Event("visibilitychange"));
  await f.tick(2_000);
  assert.equal(f.reloads, 1);
});
