import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";

const source = readFileSync(new URL("../../match-audio.js", import.meta.url), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));
function make({ settings = {}, read, blocked } = {}) {
  const events = {}, starts = [], requests = [], gains = [];
  const param = () => ({
    value: 0,
    setTargetAtTime(value) { this.value = value; },
    cancelScheduledValues() {},
    setValueAtTime(value) { this.value = value; }
  });
  const node = () => ({ connect(target) { this.target = target; }, disconnect() {} });
  class Context {
    currentTime = 0;
    state = "running";
    constructor() { if (blocked) throw new Error("Unsupported"); }
    createGain() {
      const gain = param();
      gains.push(gain);
      return { ...node(), gain };
    }
    createBiquadFilter() { return { ...node(), frequency: param(), Q: param() }; }
    createBufferSource() {
      return { ...node(), start() { starts.push(this); }, stop() { this.stopped = true; } };
    }
    async decodeAudioData(bytes) { return bytes; }
  }
  const document = { hidden: false, addEventListener: (key, fn) => { events[key] = fn; },
    querySelector: s => s === ".screen.active" ? { id: "startScreen" } : null };
  const window = { AudioContext: Context, addEventListener: document.addEventListener };
  runInNewContext(source, {
    window, document, performance,
    localStorage: { getItem: key => settings[key] ?? null, setItem: (key, value) => { settings[key] = value; } },
    async fetch(url) {
      requests.push(url);
      if (read) await read(url);
      return { ok: true, async arrayBuffer() { return url.split("/").pop().slice(0,-4); } };
    }
  });
  const audio = window.TriviaRushAudio;
  events.click();
  return { audio, settings, starts, requests, gains, events, document,
    cues: () => starts.filter(s => !s.loop).map(s => s.buffer),
    active: () => starts.filter(s => s.loop && !s.stopped).map(s => s.buffer) };
}

test("one loop per scene, device volume, Leda ducking, microphone and visibility", async () => {
  const { audio, gains, starts, active, requests, events, document } = make();
  assert.deepEqual(requests, []);
  audio.enter("solo", "party-rush");
  audio.enter("solo", "party-rush");
  await flush();
  assert.deepEqual(active(), ["party-rush"]);
  const base = gains[0].value;
  audio.speaking(true);
  assert.ok(gains[0].value < base * .4);
  audio.speaking(false);
  assert.equal(gains[0].value, base);
  audio.microphone(true);
  assert.equal(gains[0].value, 0);
  audio.cue("lock");
  await flush();
  assert.equal(starts.length, 1);
  audio.microphone(false);
  audio.setChannel("voice", true, 37);
  assert.equal(gains[2].value, .37);
  audio.setChannel("music", true, 50);
  assert.ok(gains[0].value > base);
  document.hidden = true;
  events.visibilitychange();
  assert.deepEqual(active(), []);
  document.hidden = false;
  events.visibilitychange();
  await flush();
  assert.deepEqual(active(), ["party-rush"]);
  assert.equal(requests.length, 1);
  audio.enter("party", "the-climb");
  await flush();
  assert.deepEqual(active(), ["the-climb"]);
  audio.screen();
  assert.deepEqual(active(), []);
});

test("two and four players hear one clock per second, no result before reveal or on repeated polls", async () => {
  for (const count of [2, 4]) {
    const { audio, cues, active } = make();
    const players = Array.from({ length: count }, (_, i) => ({ seat: i, playing: true, points: 0, streak: 0 }));
    const q = { players, phase: "question", step: 25, number: 3 };
    const me = players[0];
    audio.party(null, q, me);
    audio.party(q, { ...q }, me);
    for (const n of [5,4,3,3,2,3,2,1,1,0]) audio.partyClock(q,n);
    await flush();
    assert.deepEqual(cues(), ["question", "countdown", "countdown", "countdown"]);
    const locked = { ...q, mine: 1 };
    audio.party(q, locked, me);
    const reveal = { ...locked, phase: "reveal", step: 26 };
    audio.party(locked, reveal, { ...me, points: 156, streak: 3 });
    audio.party(reveal, reveal, me);
    await flush();
    assert.equal(cues().at(-1), "streak");
    assert.deepEqual(active(), ["party-rush"]);
    audio.party(reveal, { phase: "standings", step: 27 }, { ...me, won_round: true });
    await flush();
    assert.deepEqual(active(), []);
    assert.equal(cues().at(-1), "round-win");
    const spectator = { playing: false };
    audio.party(q, reveal, spectator);
    audio.party(null, reveal, me);
    await flush();
    assert.equal(cues().length, 6);
  }
});

test("Climb uses confirmed lifelines, checkpoint and summit cues exactly once", async () => {
  const { audio, cues, active, starts } = make();
  let data = { phase: "question", step: 1, number: 4, climb: { used: [], checkpoints: [4,8] } };
  const me = { playing: true };
  audio.party(null, data, me);
  await flush();
  assert.deepEqual(active(), ["the-climb"]);
  const advance = async patch => {
    const next = { ...data, step: data.step+1, ...patch };
    audio.party(data, next, me);
    audio.party(next, next, me);
    data = next;
    await flush();
  };
  for (const spent of ["fifty", "chance", "swap"]) {
    await advance({ climb: { ...data.climb, used: [...data.climb.used, spent] } });
  }
  await advance({ phase: "reveal", climb: { ...data.climb, result: "hit" } });
  const early = starts.find(s => s.loop).target.frequency.value;
  await advance({ phase: "question", number: 12 });
  assert.ok(starts.find(s => s.loop).target.frequency.value > early);
  await advance({ phase: "reveal", climb: { ...data.climb, result: "summit" } });
  await advance({ phase: "final" });
  assert.deepEqual(cues(), ["question","fifty-fifty","second-chance","swap","checkpoint","question","round-win"]);
  assert.deepEqual(active(), []);
});

test("daily reveal and timed duels share the race track without repeating results", async () => {
  const { audio, cues, active } = make();
  const q = { status: "playing", day: "2026-12-22", question: { position: 5 } };
  audio.daily(null, q);
  audio.daily(q, q);
  await flush();
  assert.deepEqual(active(), ["party-rush"]);
  const final = { day:q.day, status:"complete", review:[{ is_correct:false }] };
  audio.daily(q, final);
  audio.daily(final, final);
  await flush();
  assert.deepEqual(active(), []);
  audio.enter("duel", "party-rush");
  audio.result(true, 2);
  await flush();
  assert.deepEqual(cues(), ["question","miss","correct"]);
});

test("mute survives reload and late downloads are discarded after mute, scene or account change", async () => {
  for (const action of ["mute","exit","reset"]) {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const { audio, starts, settings } = make({ read: () => gate });
    audio.enter("duel", "party-rush");
    audio.cue("lock");
    if (action === "mute") {
      audio.setChannel("effects", false, 42);
      audio.setChannel("music", false);
    } else if (action === "exit") audio.screen();
    else audio.reset();
    release();
    await flush();
    assert.equal(starts.length, 0);
    if (action === "mute") {
      const restored = make({ settings });
      assert.equal(restored.audio.level.effects,42);
      assert.equal(restored.audio.enabled.music,false);
      assert.equal(restored.audio.enabled.effects,false);
    }
  }
});

test("changing effects alone preserves the music setting across reloads, including a legacy mute", () => {
  for (const legacyMuted of [false, true]) {
    const settings = legacyMuted ? { triviaRushSound: "false" } : {};
    const { audio } = make({ settings });
    assert.equal(audio.enabled.music, !legacyMuted);
    audio.setChannel("effects", legacyMuted);
    const restored = make({ settings }).audio;
    assert.equal(restored.enabled.effects, legacyMuted);
    assert.equal(restored.enabled.music, !legacyMuted);
  }
});

test("legacy mute preferences, blocked audio and unavailable files keep gameplay silent", async () => {
  for (const opts of [{ settings: { triviaRushSound: "false" } }, { blocked:true }, { read: async () => { throw Error("offline"); } }]) {
    const { audio, starts } = make(opts);
    audio.enter("solo", "party-rush");
    await audio.cue("correct");
    await flush();
    assert.deepEqual(starts, []);
  }
});
