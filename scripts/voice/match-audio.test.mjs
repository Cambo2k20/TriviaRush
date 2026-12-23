import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const source = readFileSync(new URL("../../match-audio.js", import.meta.url), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));
function make({ settings = {}, read, blocked, play, gesture = true, hidden = false } = {}) {
  const events = {}, starts = [], requests = [], gains = [];
  const param = () => ({
    value: 0,
    setTargetAtTime(value, at, seconds) { this.value = value; this.seconds = seconds; },
    cancelScheduledValues() {},
    setValueAtTime(value) { this.value = value; }
  });
  const node = () => ({ connect(target) { this.target = target; }, disconnect() {} });
  const lounge = {
    paused: true, plays: 0, connections: 0,
    async play() { this.plays++; if (play) await play(); this.paused = false; },
    pause() { this.paused = true; }
  };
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
    createMediaElementSource(player) {
      player.connections++;
      return player.source = node();
    }
    createBufferSource() {
      return { ...node(), start() { starts.push(this); }, stop() { this.stopped = true; } };
    }
    async decodeAudioData(bytes) { return bytes; }
  }
  const document = { hidden, addEventListener: (key, fn) => { events[key] = fn; },
    querySelector: s => s === ".screen.active" ? { id: document.screen ?? "startScreen" } :
      s === "#soloMusic" ? lounge : null };
  const window = { AudioContext: Context, addEventListener: document.addEventListener };
  runInNewContext(source, {
    window, document, performance,
    localStorage: { getItem: key => settings[key] ?? null, setItem: (key, value) => { settings[key] = value; } },
    async fetch(url) {
      requests.push(url);
      if (read) await read(url);
      const file = new URL(url, "https://example.test").pathname.split("/").pop();
      return { ok: true, async arrayBuffer() { return file.slice(0, -4); } };
    }
  });
  const audio = window.TriviaRushAudio;
  if (gesture) events.click();
  return { audio, settings, starts, requests, gains, events, document, lounge,
    cues: () => starts.filter(s => !s.loop).map(s => s.buffer),
    active: () => starts.filter(s => s.loop && !s.stopped).map(s => s.buffer) };
}

test("Sound still opens and mutes music with older HTML or an older Leda host", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const controls = readFileSync(new URL("../../sound-controls.js", import.meta.url), "utf8");
  for (const older of ["page", "host"]) {
    const { window } = new JSDOM(html, { runScripts: "outside-only" });
    try {
      const { document } = window;
      const dialog = document.getElementById("soundDialog");
      dialog.showModal = () => { dialog.open = true; }; // Not implemented in jsdom.
      if (older === "page") document.getElementById("ledaOptions").remove();
      window.eval(source);
      window.eval(controls);
      window.TriviaRushVoice = older === "host" ? {} : { settings: () => ({ content: "all", rate: 1 }) };
      document.querySelector("[data-audio-settings]").click();
      assert.ok(dialog.open, older);
      assert.equal(dialog.querySelector("#ledaOptions:not([hidden])"), null);
      assert.equal(dialog.querySelector("#musicVolume").value, "26");
      dialog.querySelector("[data-channel=music] button").click();
      assert.equal(dialog.querySelector("#musicVolume").value, "0");
    } finally {
      window.close();
    }
  }
});

test("one loop per scene, device volume, Leda ducking, microphone and visibility", async () => {
  const { audio, gains, starts, active, requests, events, document } = make();
  assert.deepEqual(requests, []);
  audio.enter("solo", "party-rush");
  audio.enter("solo", "party-rush");
  await flush();
  assert.deepEqual(active(), ["party-rush"]);
  const base = gains[0].value;
  audio.speaking(true);
  assert.ok(gains[0].value <= base * .5);
  assert.ok(gains[0].seconds <= .015, "lower the music before the first syllable");
  audio.speaking(false);
  assert.equal(gains[0].value, base);
  assert.ok(gains[0].seconds >= .5, "avoid a jump in the thinking gap");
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

test("the clock never lifts the track or interrupts Leda, even on a repeated poll", async () => {
  const { audio, gains, starts, requests, cues } = make();
  const q = { phase: "question", step: 41, number: 2 };
  audio.party(null, q, { playing: true });
  await flush();
  const bed = gains[0], fx = gains[1], filter = starts.find(s => s.loop).target;
  const level = bed.value, cutoff = filter.frequency.value;
  assert.ok(level >= .09 && level <= .11, "quiet default without narration");
  assert.ok(fx.value > level && fx.value <= .40);
  assert.ok(requests.every(url => url.endsWith(".mp3?v=2")), "replace cached first-release sounds");
  audio.partyClock(q, 4);
  assert.equal(bed.value, level);
  assert.equal(filter.frequency.value, cutoff);
  audio.setChannel("voice", true);
  audio.speaking(true);
  audio.partyClock(q, 3);
  assert.ok(bed.value <= .053 && fx.value <= .14);
  assert.equal(gains[2].value, 1);
  audio.speaking(false);
  audio.partyClock(q, 3);
  await flush();
  assert.deepEqual(cues(), ["question"], "never replay a suppressed tick");
  audio.partyClock(q, 2);
  audio.partyClock(q, 2);
  audio.partyClock({ ...q, mine: 0 }, 1);
  await flush();
  assert.deepEqual(cues(), ["question", "countdown"]);
  assert.equal(bed.value, level);
  assert.equal(filter.frequency.value, cutoff);
});

test("startup keeps custom levels and muted channels", async () => {
  const settings = { triviaRushHost: "true", triviaRushSound: "false", triviaRushMusic: "true",
    "triviaRushVolume.music": "35", "triviaRushVolume.effects": "62", "triviaRushVolume.voice": "77" };
  const before = { ...settings };
  const { audio, gains, requests, lounge } = make({ settings });
  await flush();
  assert.equal(gains[0].value, .35 * .72);
  assert.equal(lounge.paused, false);
  assert.equal(lounge.source.target.target.gain, gains[0]);
  assert.deepEqual(requests, [], "the full song stays out of the decoded clip cache");
  for (const scene of ["solo", "duel", "daily", "party"]) {
    audio.enter(scene, "party-rush");
    await flush();
    assert.equal(lounge.paused, true);
    assert.equal(gains[0].value, .35 * .4);
    assert.equal(gains[1].value, 0);
    assert.equal(gains[2].value, .77);
    audio.speaking(true);
    assert.equal(gains[0].value, .35 * .4 * .5);
    audio.speaking(false);
  }
  assert.deepEqual(settings, before);
});

test("startup, sign-in, menus, Discord polling and results share one Lounge stream", async () => {
  const { audio, lounge, document, events, active } = make({ gesture: false });
  await flush();
  assert.equal(lounge.paused, false);
  audio.reset();
  document.screen = "socialScreen";
  audio.screen();
  document.screen = "duelWaitingScreen";
  audio.screen();
  audio.enter("party");
  const lobby = { phase: "lobby", step: 1 };
  audio.party(null, lobby);
  audio.party(lobby, lobby);
  events.click();
  assert.equal(lounge.plays, 1);
  events.pagehide();
  assert.equal(lounge.paused, true);
  events.pageshow();
  assert.equal(lounge.paused, false);
  await flush();
  const climb = { phase: "question", step: 2, number: 1, climb: {} };
  audio.party(lobby, climb);
  await flush();
  assert.equal(lounge.paused, true);
  assert.deepEqual(active(), ["the-climb"]);
  audio.party(climb, { phase: "final", step: 3, climb: {} });
  assert.deepEqual(active(), []);
  assert.equal(lounge.paused, false);
  document.screen = "resultsScreen";
  audio.screen();
  assert.equal(lounge.plays, 3);
  assert.equal(lounge.connections, 1);
});

test("Lounge preference survives reload independently of match music and master mute", async () => {
  const { audio, lounge, settings, active } = make();
  audio.toggleLounge();
  assert.equal(lounge.paused, true);
  assert.equal(settings.triviaRushLounge, "false");
  assert.equal(make({ settings }).lounge.plays, 0);
  audio.setChannel("music", false);
  audio.setChannel("music", true);
  assert.equal(lounge.paused, true);
  audio.enter("party", "party-rush");
  await flush();
  assert.deepEqual(active(), ["party-rush"]);
  audio.toggleLounge();
  assert.equal(lounge.paused, true);
  assert.deepEqual(active(), ["party-rush"]);
  audio.enter("party");
  assert.equal(lounge.paused, false);
  assert.equal(make({ settings }).lounge.paused, false);
  audio.setChannel("music", false);
  assert.equal(lounge.paused, true);
  assert.equal(make({ settings }).lounge.plays, 0);
  audio.setChannel("music", true);
  assert.equal(lounge.paused, false);
  assert.equal(make({ settings: { triviaRushSound: "false" } }).lounge.plays, 0);
});

test("an autoplay block waits for a click or key instead of retrying on every lobby poll", async () => {
  for (const gesture of ["click", "keydown"]) {
    let allowed = false;
    const { audio, lounge, events } = make({ gesture: false, play: () => {
      if (!allowed) throw Object.assign(new Error("Gesture required"), { name: "NotAllowedError" });
    } });
    await flush();
    audio.enter("party");
    audio.party(null, { phase: "lobby", step: 1 });
    events.pageshow();
    assert.equal(lounge.plays, 1);
    assert.equal(lounge.paused, true);
    allowed = true;
    events[gesture]();
    await flush();
    assert.equal(lounge.plays, 2);
    assert.equal(lounge.paused, false);
    assert.equal(lounge.connections, 1);
  }
});

test("a background launch waits for visibility and respects a saved mute", () => {
  for (const on of [true, false]) {
    const { lounge, document, events } = make({ hidden: true, settings: { triviaRushLounge: String(on) } });
    assert.equal(lounge.plays, 0);
    document.hidden = false;
    events.visibilitychange();
    assert.equal(lounge.plays, Number(on));
  }
});

test("a late Lounge playback error cannot disrupt the next match", async () => {
  let reject;
  const { audio, lounge, active } = make({ play: () => new Promise((_, fail) => { reject = fail; }) });
  audio.enter("solo", "party-rush");
  reject(new Error("Interrupted"));
  await flush();
  assert.equal(lounge.paused, true);
  assert.deepEqual(active(), ["party-rush"]);
  audio.enter("duel", "party-rush");
  await flush();
  assert.deepEqual(active(), ["party-rush"]);
});

test("a solo race celebrates only a personal best", async () => {
  const { audio, cues } = make();
  const me = { playing: true, rank: 1 };
  const finish = record => ({ phase: "final", step: 13, solo: true, solo_stats: { rush: { record } } });
  audio.party({ step: 12 }, finish(false), me);
  await flush();
  assert.deepEqual(cues(), []);
  audio.party({ step: 12 }, finish(true), me);
  await flush();
  assert.deepEqual(cues(), ["round-win"]);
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
  const { audio, cues, active, starts, gains } = make();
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
  const volume = gains[0].value;
  await advance({ phase: "question", number: 5 });
  const middle = starts.find(s => s.loop).target.frequency.value;
  assert.ok(middle > early);
  assert.equal(gains[0].value, volume);
  await advance({ phase: "question", number: 12 });
  assert.ok(starts.find(s => s.loop).target.frequency.value > middle);
  assert.equal(gains[0].value, volume);
  await advance({ phase: "reveal", climb: { ...data.climb, result: "summit" } });
  await advance({ phase: "final" });
  assert.deepEqual(cues(), ["question","fifty-fifty","second-chance","swap","checkpoint","question","question","round-win"]);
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
