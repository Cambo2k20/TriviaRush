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
  return { events, sources, play, player, audio };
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

test("bad cached MP3 data is decoded again from a fresh response", async () => {
  const calls = [];
  const { audio, play, sources, events } = fixture({
    load: async (url, signal, refresh) => {
      calls.push(url);
      return url.endsWith(recordings[0]) && !refresh ? null : url;
    }
  });
  audio.decodeAudioData = async data => {
    if (!data) throw new Error("Invalid MP3");
    return { data, duration: 1 };
  };
  await play();
  assert.equal(calls.length, 5);
  assert.equal(calls.at(-1), calls[0]);
  assert.equal(sources.length, 4);
  assert.deepEqual(events, ["idle", "loading", "playing"]);
});

test("only the outstanding clip gets a second chance and either response can win", async () => {
  for (const slowWins of [true, false]) {
    const calls = [];
    let finish;
    const original = new Promise(resolve => { finish = resolve; });
    const { play, sources, events } = fixture({
      timeout: 160,
      load: async (url, signal, refresh) => {
        calls.push({ url, signal });
        if (!url.endsWith(recordings[1])) return url;
        if (!refresh) return original;
        if (slowWins) {
          finish(url);
          throw Error("Retry failed");
        }
        return url;
      }
    });
    await play();
    finish("late");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, 5);
    assert.ok(calls.at(-1).signal.aborted);
    assert.equal(calls.at(-1).url, calls[1].url);
    assert.deepEqual(sources.map(s => s.buffer.data), recordings.map(name => "/clips/" + name));
    assert.deepEqual(events, ["idle", "loading", "playing"]);
  }
});

test("several stalled files share one deadline without a second wave of downloads", async () => {
  let requests = 0;
  const { play, sources, events } = fixture({
    timeout: 40, load() { requests++; return new Promise(() => {}); }
  });
  await play();
  assert.equal(requests, 4);
  assert.deepEqual(sources, []);
  assert.deepEqual(events.slice(-2), ["browser", "fallback"]);
});

test("answering while a retry is pending cancels both attempts and suppresses stale audio", async () => {
  let release, notify;
  const retryStarted = new Promise(resolve => { notify = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const { play, player, sources, events } = fixture({
    load: async (url, signal, refresh) => {
      if (!url.endsWith(recordings[0])) return url;
      if (!refresh) throw Error("Network failure");
      notify(signal);
      return gate;
    }
  });
  const playing = play();
  const signal = await retryStarted;
  player.stop();
  assert.equal(signal.aborted, true);
  release("late");
  await playing;
  assert.deepEqual(sources, []);
  assert.deepEqual(events, ["idle", "loading", "idle"]);
});
