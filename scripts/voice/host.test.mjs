import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { webcrypto } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { bank, recording } from "./pack.mjs";

const src = ["voice-player.js", "leda-host.js"].map(name =>
  readFileSync(new URL("../../" + name, import.meta.url), "utf8")).join("\n");
const cards = bank();
const first = cards[0];
const file = text => "/audio/leda/" + recording(text).file;

function fixture({ fetch, audio = true, storage = new Map() } = {}) {
  const events = {}, requests = [], sources = [], speech = [];
  const document = { hidden: false, querySelectorAll: () => [],
    addEventListener: (name, fn) => { events[name] = fn; } };
  const window = {
    addEventListener: document.addEventListener,
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: { speak: u => speech.push(u.text), cancel: () => speech.push(null) }
  };
  if (audio) window.AudioContext = class {
    state = "running";
    currentTime = 1;
    async resume() {}
    async decodeAudioData(data) { return { data, duration: 1 }; }
    createBufferSource() {
      return { playbackRate:{value:1}, connect() {}, start(at) { this.at=at; sources.push(this); }, stop() { this.stopped = true; } };
    }
  };
  runInNewContext(src, {
    crypto: webcrypto, TextEncoder, document, window, AbortController, setTimeout, clearTimeout,
    localStorage: {getItem: key=>storage.get(key), setItem: (key,value)=>storage.set(key,value)},
    async fetch(url, options) {
      requests.push({ url, options });
      if (fetch) return fetch(url, options);
      return { ok: true, arrayBuffer: async () => url };
    }
  });
  return { host: window.TriviaRushVoice, document, events, requests, sources, speech };
}

async function until(predicate) {
  for (let n = 0; n < 100 && !predicate(); n++) await wait(5);
  assert.ok(predicate(), "Playback did not reach the expected state");
}

test("Daily bank follows the visible turn through Replay, then switches back to core", async () => {
  const {host,requests,sources}=fixture();
  const base="https://fixture.test/storage/v1/object/public/daily-voice/";
  host.setEnabled(true);
  host.show("daily-hub","practice:1:estimate:day:1",first.question,[],base);
  await until(()=>sources.length===1);
  host.replay();
  await until(()=>sources.length===2);
  host.show("solo",1,first.question,first.choices);
  await until(()=>sources.length===6);
  assert.deepEqual(requests.map(r=>r.url),[base+recording(first.question).file,
    base+recording(first.question).file,...[first.question,...first.choices].map(file)]);
  assert.ok(requests.every(r=>r.options.credentials==="omit"));
  assert.ok(sources.slice(0,2).every(s=>s.stopped));
});

test("visible text only, shuffled choices, opt-in mid-turn and no repeat from party polls", async () => {
  const { host, requests, sources } = fixture();
  const choices = [...first.choices].reverse();
  const show = () => host.show("party", 1, first.question, choices);
  show();
  await wait(10);
  assert.equal(requests.length, 0);
  host.setEnabled(true);
  await until(() => sources.length === 4);
  assert.deepEqual(sources.map(s => s.buffer.data), [first.question, ...choices].map(file));
  assert.ok(requests.every(r => r.options.credentials === "omit"));
  show();
  host.stop("daily");
  await wait(10);
  assert.equal(requests.length, 4);
  assert.ok(sources.every(s => !s.stopped));
  host.show("party", 1, first.question, choices.slice(1));
  await until(() => sources.length === 7);
  assert.ok(sources.slice(0, 4).every(s => s.stopped));
  assert.deepEqual(sources.slice(4).map(s => s.buffer.data), [first.question, ...choices.slice(1)].map(file));
  host.show("party", 1, cards[1].question, cards[1].choices);
  await until(() => sources.length === 11);
  host.setEnabled(false);
  assert.ok(sources.every(s => s.stopped));
});

test("question only, replay and faster readings honour current choices, storage and mute", async () => {
  const storage = new Map();
  const {host,sources,requests} = fixture({storage});
  host.configure("question",1.2);
  host.show("party",1,first.question,first.choices);
  host.replay();
  assert.equal(requests.length,0);
  host.setEnabled(true);
  await until(()=>sources.length===1);
  assert.equal(sources[0].playbackRate.value,1.2);
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,file(first.question));
  const remaining=first.choices.slice(1);
  host.show("party",1,first.question,remaining);
  await wait(10);
  assert.equal(requests.length,1,"50/50 should not restart a prompt-only reading");
  host.replay();
  await until(()=>sources.length===2);
  assert.ok(sources[0].stopped);
  const saved=fixture({storage,audio:false});
  saved.host.setEnabled(true);
  saved.host.show("solo",1,first.question,first.choices);
  assert.deepEqual(saved.speech,[first.question]);
  assert.equal(saved.host.settings().rate,1.2);
  host.configure("all",1.2);
  await until(()=>sources.length===5);
  assert.deepEqual(sources.slice(2).map(s=>s.buffer.data),[first.question,...remaining].map(file));
  assert.ok(Math.abs(sources[3].at-sources[2].at-1/1.2-.16)<.0001);
  host.stop("party");
  host.replay();
  await wait(10);
  assert.equal(requests.length,5);
  assert.ok(sources.every(s=>s.stopped));
});

for (const id of ["star_wars-001", "family_guy-001"]) {
  test(id + " reads the visible prompt and choices with Leda in each mode", async () => {
    const card = cards.find(c => c.id === id);
    for (const mode of ["solo", "duel", "party", "daily"]) {
      const { host, speech, requests, sources } = fixture();
      const choices = [...card.choices].reverse();
      const show = () => host.show(mode, 1, card.question, choices);
      show();
      assert.equal(requests.length, 0);
      host.setEnabled(true);
      await until(() => sources.length === 4);
      show();
      assert.deepEqual(sources.map(s => s.buffer.data), [card.question, ...choices].map(file));
      assert.equal(requests.length, 4);
      assert.equal(speech.length, 0);
      host.stop();
      assert.ok(sources.every(s => s.stopped));
    }
  });
}

test("late responses after answer, account reset, hide or mute cannot revive a turn", async () => {
  for (const mode of ["solo", "duel", "daily", "party"]) {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const { host, events, document, requests, sources, speech } = fixture({ fetch: () => pending });
    host.setEnabled(true);
    host.show(mode, 1, first.question, first.choices);
    await until(() => requests.length === 4);
    if (mode === "party") { document.hidden = true; events.visibilitychange(); }
    else if (mode === "daily") host.setEnabled(false);
    else if (mode === "duel") host.stop();
    else host.stop(mode);
    assert.ok(requests.every(r => r.options.signal.aborted));
    release({ ok: false });
    await wait(10);
    assert.deepEqual(sources, []);
    assert.deepEqual(speech, []);
  }
});

test("a missing recording or absent Web Audio falls back once and can be interrupted", async () => {
  for (const config of [{ audio: false }, { fetch: async () => ({ ok: false }) }]) {
    const { host, speech, sources } = fixture(config);
    host.setEnabled(true);
    host.show("duel", 2, first.question, first.choices);
    await until(() => speech.length === 1);
    assert.equal(speech[0], [first.question, ...first.choices].join(". "));
    assert.deepEqual(sources, []);
    host.stop("duel");
    assert.deepEqual(speech.slice(1), [null]);
  }
});

test("a failed choice reloads once without losing the other three recordings or mixing voices", async () => {
  const target = file(first.choices[1]);
  for (const failure of ["network", "server", "body"]) {
    const { host, requests, sources, speech } = fixture({
      fetch: async (url, options) => {
        if (url === target && options.cache === "force-cache") {
          if (failure === "network") throw new TypeError("Network failure");
          if (failure === "server") return { ok: false, status: 503 };
          return { ok: true, arrayBuffer: async () => { throw new Error("Interrupted body"); } };
        }
        return { ok: true, arrayBuffer: async () => url };
      }
    });
    host.setEnabled(true);
    host.show("party", 1, first.question, first.choices);
    await until(() => sources.length === 4);
    assert.deepEqual(sources.map(s => s.buffer.data), [first.question, ...first.choices].map(file));
    assert.deepEqual(requests.map(r => r.options.cache), [...Array(4).fill("force-cache"), "reload"]);
    assert.equal(requests.at(-1).url, target);
    assert.ok(requests.every(r => r.options.credentials === "omit"));
    assert.deepEqual(speech, []);
  }
});

test("a missing or rate-limited prompt does not cause repeated requests", async () => {
  for (const status of [404, 429]) {
    const { host, requests, speech } = fixture({ fetch: async () => ({ ok: false, status }) });
    host.configure("question", 1);
    host.setEnabled(true);
    host.show("daily", 2, first.question, first.choices);
    await until(() => speech.length === 1);
    assert.equal(requests.length, 1);
    assert.deepEqual(speech, [first.question]);
    host.stop();
  }
});

test("a missing choice uses one complete fallback until Replay can restore Leda", async () => {
  let missing = true;
  const { host, requests, sources, speech } = fixture({
    fetch(url) {
      if (missing && url === file(first.choices[1])) return { ok: false, status: 404 };
      return { ok: true, arrayBuffer: async () => url };
    }
  });
  host.setEnabled(true);
  const choices = [...first.choices].reverse();
  const show = () => host.show("party", 1, first.question, choices);
  show();
  await until(() => speech.length === 1);
  assert.deepEqual(speech, [[first.question, ...choices].join(". ")]);
  assert.equal(requests.length, 4);
  assert.equal(sources.length, 0);
  missing = false;
  show();
  assert.equal(speech.length, 1, "a repeated poll must not change voices mid-card");
  host.replay();
  await until(() => sources.length === 4);
  assert.equal(speech[1], null, "stop browser speech before playing recordings");
  assert.deepEqual(sources.map(s => s.buffer.data), [first.question, ...choices].map(file));
});

test("a new card received in the background waits for a visible poll, without replaying old cards", async () => {
  const { host, events, document, sources, requests, speech } = fixture();
  const visible = value => { document.hidden = !value; events.visibilitychange(); };
  const show = index => host.show("party", index + 1, cards[index].question, cards[index].choices);
  host.setEnabled(true);
  show(0);
  await until(() => sources.length === 4);
  visible(false);
  show(0);
  visible(true);
  show(0);
  await wait(10);
  assert.equal(requests.length, 4, "a reading interrupted by hiding stays stopped");
  assert.ok(sources.every(s => s.stopped));
  visible(false);
  show(1);
  show(2);
  show(2);
  visible(true);
  await wait(10);
  assert.equal(requests.length, 4, "returning to the Activity alone cannot authorise a stale card");
  show(2);
  show(2);
  await until(() => sources.length === 8);
  assert.deepEqual(sources.slice(4).map(s => s.buffer.data), [cards[2].question, ...cards[2].choices].map(file));
  assert.deepEqual(speech, []);
  visible(false);
  show(3);
  host.stop("party");
  visible(true);
  host.replay();
  await wait(10);
  assert.equal(requests.length, 8);
});

test("a swap, rapid answer and category change discard outstanding attempts, including failures", async () => {
  const next = cards.find(c => c.category !== first.category);
  const pending = [];
  const { host, requests, sources, speech } = fixture({
    fetch(url) {
      if (pending.length < 8) return new Promise(resolve => pending.push(resolve));
      return { ok: true, arrayBuffer: async () => url };
    }
  });
  host.setEnabled(true);
  const show = card => host.show("party", 4, card.question, card.choices);
  show(first);
  await until(() => pending.length === 4);
  show(first); // Same question after reconnect, a teammate suggestion or arming Second Chance.
  show(cards[1]); // Swap Question keeps the step number.
  await until(() => pending.length === 8);
  assert.ok(requests.slice(0, 4).every(r => r.options.signal.aborted));
  host.stop("party");
  assert.ok(requests.every(r => r.options.signal.aborted));
  show(next);
  for (const resolve of pending) resolve({ ok: false, status: 503 });
  await until(() => sources.length === 4);
  assert.equal(requests.length, 12);
  assert.deepEqual(sources.map(s => s.buffer.data), [next.question, ...next.choices].map(file));
  assert.deepEqual(speech, []);
});
