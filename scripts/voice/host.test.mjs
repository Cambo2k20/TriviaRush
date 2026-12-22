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

function fixture({ fetch, audio = true } = {}) {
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
      return { connect() {}, start() { sources.push(this); }, stop() { this.stopped = true; } };
    }
  };
  runInNewContext(src, {
    crypto: webcrypto, TextEncoder, document, window, AbortController, setTimeout, clearTimeout,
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

test("Star Wars uses device speech in display order without missing MP3 requests", async () => {
  const card = cards.find(c => c.id === "star_wars-001");
  for (const mode of ["solo", "duel", "party", "daily"]) {
    const { host, speech, requests } = fixture();
    const choices = [...card.choices].reverse();
    const show = () => host.show(mode, 1, card.question, choices, card.category);
    show();
    assert.equal(speech.length, 0);
    host.setEnabled(true);
    show();
    assert.deepEqual(speech, [[card.question, ...choices].join(". ")]);
    host.show(mode, 1, card.question, choices.slice(1), card.category);
    assert.deepEqual(speech.slice(1), [null, [card.question, ...choices.slice(1)].join(". ")]);
    assert.equal(requests.length, 0);
    host.show(mode, 2, first.question, first.choices, first.category);
    await until(() => requests.length === 4);
    assert.equal(speech.at(-1), null);
    host.stop();
  }
});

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
