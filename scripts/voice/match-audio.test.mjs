import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const source = readFileSync(new URL("../../match-audio.js", import.meta.url), "utf8");
const flush = () => new Promise(resolve => setImmediate(resolve));
function make({ settings = {}, read, blocked, play, gesture = true, hidden = false,
  now = () => performance.now() } = {}) {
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
      return { ...node(), start(when, offset, duration) {
        Object.assign(this, { offset, duration });
        starts.push(this);
      }, stop() { this.stopped = true; } };
    }
    async decodeAudioData(bytes) { return bytes; }
  }
  const document = { hidden, addEventListener: (key, fn) => { events[key] = fn; },
    querySelector: s => s === ".screen.active" ? { id: document.screen ?? "startScreen" } :
      s === "#soloMusic" ? lounge : null };
  const window = { AudioContext: Context, addEventListener: document.addEventListener };
  runInNewContext(source, {
    window, document, performance: { now },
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
    cues: () => starts.filter(s => !s.loop && s.offset == null).map(s => s.buffer),
    tracks: () => starts.filter(s => s.offset != null),
    active: () => starts.filter(s => (s.loop || s.offset != null) && !s.stopped).map(s => s.buffer) };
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
  const bed = gains[0], fx = gains[1], filter = starts.find(s => s.offset != null).target.target;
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

test("Leda starts on without overwriting an explicit device preference", () => {
  for (const saved of [null, "false", "true"]) {
    const settings = saved === null ? {} : { triviaRushHost: saved };
    const { audio, gains } = make({ settings });
    assert.equal(audio.enabled.voice, saved !== "false");
    assert.equal(gains[2].value, saved === "false" ? 0 : 1);
    assert.equal(settings.triviaRushHost ?? null, saved);
  }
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
  assert.deepEqual(active(), ["climb-1"]);
  audio.party(climb, { phase: "final", step: 3, climb: {} });
  assert.deepEqual(active(), []);
  assert.equal(lounge.paused, false);
  document.screen = "resultsScreen";
  audio.screen();
  assert.equal(lounge.plays, 3);
  assert.equal(lounge.connections, 1);
});

test("a delayed Lounge start cannot bleed into a game or over a saved mute", async () => {
  for (const target of ["daily-hub", "estimate", "muted"]) {
    let release;
    const { audio, lounge, active } = make({ play: () => new Promise(done => { release = done; }) });
    if (target === "muted") audio.toggleLounge();
    else audio.enter(target, "party-rush");
    release();
    await flush();
    assert.ok(lounge.paused);
    assert.deepEqual(active(), target === "muted" ? [] : ["party-rush"]);
  }
});

test("an embedded tap unlocks Lounge once across every menu, with no mid-game restarts", async () => {
  let blocked = true;
  const { audio, lounge, document, events, active } = make({gesture:false, play:async () => {
    if (blocked) throw Object.assign(new Error("Gesture required"), {name:"NotAllowedError"});
  }});
  await flush();
  blocked=false;
  events.pointerup();
  await flush();
  for (const screen of ["dailyHubScreen","startScreen","socialScreen","leaderboardScreen","duelWaitingScreen"]) {
    document.screen=screen;
    audio.screen();
    assert.equal(lounge.paused,false);
  }
  assert.equal(lounge.plays,2);
  audio.party(null,{phase:"standings",step:4});
  assert.ok(lounge.paused);
  const q = {status:"playing", day:"2026-12-30", question:{position:1}};
  audio.daily(null,q);
  await flush();
  audio.daily(q,{status:"reveal",day:q.day,review:[{is_correct:true}]});
  await flush();
  assert.deepEqual(active(),["party-rush"]);
  assert.ok(lounge.paused);
  assert.equal(lounge.plays,2);
  audio.screen();
  await flush();
  assert.equal(lounge.paused,false);
  assert.equal(lounge.connections,1);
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
  assert.deepEqual(cues(), ["show-victory"]);
});

test("two and four players hear one clock per second, no result before reveal or on repeated polls", async () => {
  for (const count of [2, 4]) {
    const { audio, cues, active } = make();
    const players = Array.from({ length: count }, (_, i) => ({ seat: i, playing: true, points: 0, streak: 0 }));
    const q = { players, phase: "question", step: 25, number: 3 };
    const me = players[0];
    audio.party(null, q, me);
    audio.party(q, { ...q }, me);
    for (const n of [5,4,3,3,2,3,2,1,1,0]) {
      audio.partyClock(q,n);
      await flush(); // Allow each tick to play before the deadline cancels pending audio.
    }
    await flush();
    assert.deepEqual(cues(), ["question", "countdown", "countdown", "countdown"]);
    const locked = { ...q, mine: 1 };
    audio.party(q, locked, me);
    assert.deepEqual(active(), [], "locking leaves the reveal quiet");
    const reveal = { ...locked, phase: "reveal", step: 26 };
    audio.party(locked, reveal, { ...me, points: 156, streak: 3 });
    audio.party(reveal, reveal, me);
    await flush();
    assert.equal(cues().at(-1), "streak");
    assert.deepEqual(active(), []);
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
  const { audio, cues, active, tracks, gains } = make();
  let data = { phase: "question", step: 1, number: 4, deadline: "first", climb: { used: [], checkpoints: [4,8] } };
  const me = { playing: true };
  audio.party(null, data, me);
  await flush();
  assert.deepEqual(active(), ["climb-1"]);
  const advance = async patch => {
    const next = { ...data, step: data.step+1, ...patch };
    audio.party(data, next, me);
    audio.party(next, next, me);
    data = next;
    await flush();
  };
  for (const spent of ["fifty", "chance"]) {
    await advance({ climb: { ...data.climb, used: [...data.climb.used, spent] } });
  }
  assert.equal(tracks().length, 1, "arming lifelines leaves the clock alone");
  await advance({ deadline: "fresh", climb: { ...data.climb, used: [...data.climb.used, "swap"] } });
  assert.equal(tracks().length, 2);
  assert.deepEqual(active(), ["climb-1"]);
  await advance({ phase: "reveal", climb: { ...data.climb, result: "hit" } });
  assert.deepEqual(active(), []);
  const volume = gains[0].value;
  await advance({ phase: "question", number: 5 });
  assert.deepEqual(active(), ["climb-2"]);
  assert.equal(gains[0].value, volume);
  await advance({ phase: "question", number: 9 });
  assert.deepEqual(active(), ["climb-3"]);
  await advance({ phase: "question", number: 12 });
  assert.deepEqual(active(), ["climb-summit"]);
  assert.equal(gains[0].value, volume);
  await advance({ phase: "reveal", climb: { ...data.climb, result: "summit" } });
  await advance({ phase: "final" });
  assert.deepEqual(cues(), ["question","fifty-fifty","second-chance","swap","checkpoint","question","question",
    "question","correct","show-victory"]);
  assert.deepEqual(active(), []);
});

test("category music, ready countdown, four Rush timers and quiet reveals follow a nine-question run", async () => {
  const { audio, tracks, active, lounge, requests, cues } = make({ now: () => 0 });
  let previous;
  const move = async (phase, number) => {
    const data = { phase, number, step: phase + number };
    audio.party(previous, data, {playing:true, points:100});
    audio.party(data, data, {playing:true, points:100});
    previous = data;
    await flush();
  };
  for (let n = 1; n <= 9; n++) {
    if (n % 3 === 1) {
      await move("pick", n);
      assert.deepEqual(active(), ["category-pick"]);
      assert.equal(tracks().at(-1).duration, 12);
      await move("ready", n);
      assert.deepEqual(active(), []);
      assert.ok(requests.some(path => path.endsWith("rush-" + ((n-1)%4+1) + ".mp3?v=2")));
    }
    await move("question", n);
    assert.deepEqual(active(), ["rush-" + ((n-1)%4+1)]);
    assert.equal(tracks().at(-1).duration, 15);
    assert.ok(!tracks().at(-1).loop);
    await move("reveal", n);
    assert.deepEqual(active(), []);
    assert.ok(lounge.paused);
  }
  assert.equal(tracks().length, 12);
  assert.equal(cues().filter(name => name === "correct").length, 9);
  assert.ok(!requests.some(path => path.includes("climb")));
});

test("late decode, mute, tab return and a rejected lock all seek to the same server deadline", async () => {
  let now = 0, resolve;
  const wait = new Promise(done => { resolve = done; });
  const { audio, events, tracks, active, cues } = make({
    now: () => now, read: url => url.includes("rush-") ? wait : undefined
  });
  const q = { phase: "question", number: 1, step: "q" };
  audio.party(null, q, {}, 14000);
  now = 2000;
  resolve();
  await flush();
  const position = (offset, duration) => {
    assert.deepEqual(active(), ["rush-1"]);
    assert.deepEqual([tracks().at(-1).offset, tracks().at(-1).duration], [offset, duration]);
  };
  position(3, 12);
  audio.setChannel("music", false);
  now = 3500;
  audio.setChannel("music", true);
  await flush();
  position(4.5, 10.5);
  events.pagehide();
  now = 9000;
  events.pageshow();
  await flush();
  position(10, 5);
  audio.partyLock();
  audio.partyClock(q, 3);
  events.click();
  await flush();
  assert.deepEqual(active(), []);
  assert.ok(!cues().includes("countdown"));
  now = 11500;
  audio.party(q, q, {}, 14000);
  await flush();
  position(12.5, 2.5);
  now = 14000;
  audio.partyClock(q, 0);
  audio.party(q, q, {}, 14000);
  await flush();
  assert.deepEqual(active(), []);
  assert.equal(tracks().length, 4);
});

test("a delayed timer never starts after a lock, reveal or expired deadline", async () => {
  for (const action of ["lock", "reveal", "timeout", "already answered"]) {
    let resolve, now = 0;
    const wait = new Promise(done => { resolve = done; });
    const { audio, tracks } = make({ now: () => now, read: () => wait });
    const q = { phase: "question", number: 2, step: "q", mine: action === "already answered" ? 0 : null };
    audio.party(null, q, {}, 2000);
    if (action === "lock") audio.partyLock();
    if (action === "reveal") audio.party(q, { ...q, phase: "reveal", step: "r" });
    if (action === "timeout") now = 2300;
    resolve();
    await flush();
    assert.deepEqual(tracks(), [], action);
  }
});

test("countdown audio still loading at the deadline stays silent", async () => {
  let resolve;
  const wait = new Promise(done => { resolve = done; });
  const { audio, cues, active } = make({read: url => url.includes("countdown") ? wait : undefined});
  const q = { phase:"question", number:3, step:"delayed" };
  audio.party(null, q);
  await flush();
  audio.partyClock(q, 1);
  audio.partyClock(q, 0);
  resolve();
  await flush();
  assert.deepEqual(cues(), ["question"]);
  assert.deepEqual(active(), []);
});

test("Climb suggestions keep playing, a missed Second Chance seeks into the last 30 seconds", async () => {
  const { audio, active, tracks, cues, requests } = make({now: () => 0});
  const start = { phase: "question", number: 11, step: 1, deadline: "a", climb:{ used:["chance"] } };
  const suggested = { ...start, mine: 0 };
  audio.party(null, start, {}, 45000);
  await flush();
  audio.party(start, suggested, {}, 42000);
  await flush();
  assert.equal(tracks().length, 1);
  assert.deepEqual(active(), ["climb-3"]);
  audio.partyLock();
  const retry = { ...start, step: 2, deadline: "b", climb: { ...start.climb, missed:0 } };
  audio.party(suggested, retry, {}, 30000);
  audio.party(retry, retry, {}, 29950);
  await flush();
  assert.deepEqual(active(), ["climb-3"]);
  assert.deepEqual(cues(), ["question", "miss"]);
  assert.equal(tracks().length, 2);
  assert.ok(Math.abs(tracks()[1].offset - 15.05) < .001);
  assert.equal(tracks()[1].duration, 29.95);
  assert.equal(requests.filter(url => url.includes("climb-3")).length, 1);
});

test("the fanfare leaves space in Lounge only for confirmed winners with effects on", async () => {
  for (const enabled of [true, false]) {
    const { audio, starts, gains, cues } = make({settings:{triviaRushSound:String(enabled), triviaRushMusic:"true"}});
    const final = { phase:"final", step:"done", climb:{result:"bank"} };
    const level = gains[0].value, me = {playing:true};
    audio.party(null, final, me);
    audio.party({step:"q"}, final, {playing:false});
    await flush();
    assert.deepEqual(cues(), []);
    audio.party({step:"q"}, final, me);
    audio.party(final, final, me);
    await flush();
    assert.deepEqual(cues(), enabled ? ["show-victory"] : []);
    if (enabled) {
      assert.ok(gains[0].value < level / 4);
      starts.at(-1).onended();
    }
    assert.equal(gains[0].value, level);
  }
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
