import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { cards, recording } from "./pack.mjs";

const src = readFileSync(new URL("../../voice-player.js", import.meta.url), "utf8");
const recordings = [cards[0].question, ...cards[0].choices].map(t => recording(t).file);
function fixture(options = {}) {
  const events = [], sources = [];
  const audio = {
    state: "running", currentTime: 1, resume: async () => {},
    decodeAudioData: async data => ({ data, duration: 1 }),
    createBufferSource() {
      const source = {
        connect() {},
        start(at) { this.at = at; sources.push(this); },
        stop() { this.stopped = true; }
      };
      return source;
    }
  };
  const make = runInNewContext(src + "\ncreateSoloVoicePlayer", {
    setTimeout, clearTimeout, AbortController, document: { hidden: false }
  });
  const player = make({ audio, load: async url => url, status: v => events.push(v), ...options });
  const play = () => player.play({ recordings }, () => events.push("browser"));
  return { events, sources, play, player };
}

test("a replay cancels the old queue and a submitted answer silences scheduled choices", async () => {
  const { events, sources, play, player } = fixture();
  await play();
  assert.deepEqual(sources.map(s => s.buffer.data), recordings.map(name => "/clips/" + name));
  assert.ok(sources[1].at - sources[0].at > 1.1);
  assert.ok(sources[2].at - sources[1].at > 1);
  await play();
  sources[3].onended();
  assert.equal(events.at(-1), "playing");
  assert.ok(sources.slice(0, 4).every(s => s.stopped));
  player.stop();
  sources.at(-1).onended();
  assert.equal(events.at(-1), "idle");
  assert.ok(sources.every(s => s.stopped));
});

test("a late download cannot play or start fallback after mute, a new turn or an account change", async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { events, sources, play, player } = fixture({ load: () => gate });
  const inFlight = play();
  player.stop();
  release("stale");
  await inFlight;
  assert.equal(sources.length, 0);
  assert.equal(events.at(-1), "idle");
  assert.ok(!events.includes("browser"));
});

test("a missing clip, stall or unsupported player uses browser speech once for the entire question", async () => {
  for (const options of [{ audio: null }, { load: async url => {
    if (url.endsWith(recordings[2])) throw new Error("missing");
  } }, { load: () => new Promise(() => {}), timeout: 10 }]) {
    const { events, sources, play } = fixture(options);
    await play();
    assert.deepEqual(events.slice(-2), ["browser", "fallback"]);
    assert.equal(events.filter(event => event === "browser").length, 1);
    assert.equal(sources.length, 0);
  }
});
