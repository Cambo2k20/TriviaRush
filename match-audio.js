// One device, one audio graph. No audio operation is awaited by gameplay.
(() => {
  "use strict";

  const get = key => {
    try { return localStorage.getItem(key); } catch { return null; }
  };
  const save = (key, value) => {
    try { localStorage.setItem(key, String(value)); } catch { /* Session settings still work. */ }
  };
  const defaults = { music: 26, effects: 55, voice: 100 };
  const level = {};
  for (const [channel, fallback] of Object.entries(defaults)) {
    const value = Number(get("triviaRushVolume." + channel));
    level[channel] = value >= 1 && value <= 100 ? value : fallback;
  }
  const enabled = {
    music: (get("triviaRushMusic") ?? get("triviaRushSound")) !== "false",
    effects: get("triviaRushSound") !== "false",
    voice: get("triviaRushHost") === "true"
  };
  const clips = new Map();
  const effects = new Set();
  const loungePlayer = document.querySelector("#soloMusic");
  let loungeSource;
  let ctx, music, filter, sounds, voice;
  let scene, song, source, pending;
  let generation = 0, climbStage = 0;
  let talking = false, listening = false, hidden = document.hidden;
  let lounge = get("triviaRushLounge") !== "false";
  const loungeOn = () => lounge && enabled.music;
  let needsGesture = false;
  let retryAfter = 0;
  let lastTick = null;
  const gain = channel => enabled[channel] ? level[channel] / 100 : 0;

  function glide(param, value, seconds = .025) {
    param.setTargetAtTime(value, ctx.currentTime, seconds);
  }

  function mix() {
    if (!ctx) return;
    // Calibrate the tracks here so existing device settings keep their relative levels.
    // Make room for the first syllable and ease back slowly through the thinking gap.
    const loungeTrack = song === "lounge";
    const bed = gain("music") * (loungeTrack ? .72 : .4);
    glide(music.gain, listening ? 0 : bed * (talking ? .5 : 1),
      talking || listening ? .012 : loungeTrack ? .115 : .55);
    glide(filter.frequency, song === "the-climb" ? 950 + 550 * climbStage : 8200, .35);
    glide(sounds.gain, listening ? 0 : gain("effects") * .72 * (talking ? .35 : 1));
    glide(voice.gain, gain("voice"));
  }

  function context() {
    if (ctx) return ctx;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return null;
    try {
      const audio = new Audio();
      const bus = () => {
        const stage = audio.createGain();
        stage.gain.value = 0;
        stage.connect(audio.destination);
        return stage;
      };
      music = bus();
      sounds = bus();
      voice = bus();
      filter = audio.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = -.5;
      filter.connect(music);
      ctx = audio;
      mix();
      ctx.onstatechange = () => { if (ctx.state === "running") sync(); };
    } catch { return null; }
    return ctx;
  }

  function unlock() {
    if (hidden || (!enabled.music && !enabled.effects && !enabled.voice)) return;
    const audio = context();
    if (!audio) return;
    if (audio.state !== "running") audio.resume().then(sync).catch(() => {});
    else sync();
  }

  function interact(event) {
    // A first tap on mute should never start playback on its way to the button.
    if (event?.target?.closest?.("[data-solo-music], [data-lounge], [data-channel=music] button")) return;
    needsGesture = false;
    unlock();
  }

  function buffer(name) {
    if (!clips.has(name)) {
      const url = "/audio/match/" + name + ".mp3?v=2";
      const request = fetch(url, { cache: "force-cache", credentials: "omit" })
        .then(response => {
          if (!response.ok) throw new Error("Audio unavailable");
          return response.arrayBuffer();
        })
        .then(bytes => ctx.decodeAudioData(bytes))
        .catch(() => { clips.delete(name); return null; });
      clips.set(name, request);
    }
    return clips.get(name);
  }

  function silenceEffects() {
    generation++;
    for (const node of effects) node.stop();
    effects.clear();
  }

  function silenceMusic() {
    pending = null;
    retryAfter = 0;
    if (loungePlayer && !loungePlayer.paused) loungePlayer.pause();
    if (source) source.stop();
    source = null;
  }

  function fadeIn() {
    music.gain.cancelScheduledValues(ctx.currentTime);
    music.gain.setValueAtTime(0, ctx.currentTime);
    mix();
  }

  async function sync() {
    if (!ctx || hidden || !enabled.music || !song || source || pending ||
        ctx.state !== "running" || performance.now() < retryAfter) return;
    if (song === "lounge") {
      // Stream the full song through the same mixer without caching minutes of decoded audio.
      if (!lounge || needsGesture || !loungePlayer?.paused) return;
      const token = pending = {};
      try {
        if (!loungeSource) {
          loungeSource = ctx.createMediaElementSource(loungePlayer);
          loungeSource.connect(filter);
        }
        fadeIn();
        await loungePlayer.play();
      } catch (err) {
        if (pending === token) {
          // Autoplay can be blocked even when the Web Audio context is running.
          if (err.name === "NotAllowedError") needsGesture = true;
          else retryAfter = performance.now() + 10000;
        }
      } finally {
        if (pending === token) pending = null;
      }
      return;
    }
    const token = pending = {};
    const sound = await buffer(song);
    if (token !== pending) return;
    pending = null;
    if (!sound) { retryAfter = performance.now() + 10000; return; }
    if (ctx.state !== "running") return;
    const node = ctx.createBufferSource();
    node.buffer = sound;
    node.loop = true;
    node.connect(filter);
    source = node;
    fadeIn();
    node.start();
  }

  async function cue(name, volume = 1) {
    if (!ctx || !enabled.effects || hidden || listening || ctx.state !== "running") return;
    const ticket = generation, when = performance.now();
    const sound = await buffer(name);
    if (!sound || ticket !== generation || ctx.state !== "running" || performance.now() - when > 500) return;
    const node = ctx.createBufferSource(), trim = ctx.createGain();
    node.buffer = sound;
    trim.gain.value = volume;
    node.connect(trim);
    trim.connect(sounds);
    effects.add(node);
    node.onended = () => { effects.delete(node); trim.disconnect(); };
    node.start();
  }

  function setClimbStage(stage) {
    if (climbStage === stage) return;
    climbStage = stage;
    mix();
  }

  function enter(mode, track = "lounge") {
    if (mode !== scene || track !== song) {
      silenceEffects();
      scene = mode;
      lastTick = null;
      setClimbStage(0);
    }
    if (track !== song) {
      silenceMusic();
      song = track;
      mix();
    }
    sync();
  }

  function screen() {
    if (document.querySelector("#partyDialog[open], #dailyServerDialog[open]")) return;
    const id = document.querySelector(".screen.active")?.id;
    if (id === "gameScreen" || id === "countdownScreen") enter("solo", "party-rush");
    else if (id === "duelGameScreen") enter("duel", "party-rush");
    else enter("menu");
  }

  // Input is the server-derived remaining time. Never alter a timer or generate an answer here.
  function countdown(key, seconds, urgent = false) {
    if (seconds < 1 || seconds > 3) return;
    if (lastTick?.key === key && seconds >= lastTick.seconds) return;
    lastTick = { key, seconds };
    if (urgent && talking) return;
    cue("countdown", urgent ? .42 : .78);
  }

  function result(hit, streak) {
    if (typeof hit === "boolean") cue(!hit ? "miss" : streak > 0 && streak % 3 === 0 ? "streak" : "correct");
  }

  function party(previous, data, me) {
    const { phase, climb, number } = data;
    const playing = ["ready", "question", "reveal"].includes(phase);
    enter("party", playing ? (climb ? "the-climb" : "party-rush") : "lounge");
    if (climb && playing) setClimbStage(number > 8 ? 2 : number > 4 ? 1 : 0);
    if (previous?.step === data.step) return;
    if (phase === "question") {
      if (climb && previous?.phase === "question" && previous.number === number) {
        const spent = climb.used?.find(key => !previous.climb?.used?.includes(key));
        const effect = { fifty: "fifty-fifty", chance: "second-chance", swap: "swap" }[spent];
        if (effect) cue(effect);
        else if (climb.missed != null && previous.climb?.missed == null) cue("miss");
      } else cue("question", .65);
      return;
    }
    // Do not replay an old result when joining a room or restoring a spectator.
    if (!previous || !me?.playing) return;
    if (phase === "reveal" && previous.phase === "question") {
      if (!climb) result(me.points > 0, me.streak);
      else if (climb.result === "summit") cue("round-win");
      else if (climb.result === "hit" && climb.checkpoints.includes(number)) cue("checkpoint");
      else result(climb.result === "hit");
    } else if (phase === "standings" && me.won_round) cue("round-win");
    else if (phase === "final") {
      if (climb ? climb.result === "bank" : data.solo ? data.solo_stats?.rush?.record : me.rank === 1) cue("round-win");
    }
  }

  function partyClock(data, seconds) {
    if (data.phase === "ready") countdown(data.step, seconds);
    if (!data.climb && data.phase === "question" && data.mine == null) {
      countdown(data.step, seconds, true);
    }
  }

  function daily(before, data) {
    const active = data?.status === "playing";
    enter("daily", active ? "party-rush" : "lounge");
    if (active && (before?.day !== data.day || before?.question?.position !== data.question.position)) {
      cue("question", .65);
    } else if (before?.status === "playing" && before.day === data?.day &&
        (data.status === "reveal" || data.status === "complete")) {
      result(data.review?.at(-1)?.is_correct);
    }
  }

  function setChannel(channel, on, value = level[channel]) {
    level[channel] = Math.max(1, Math.min(100, value));
    enabled[channel] = on;
    save("triviaRushVolume." + channel, level[channel]);
    if (channel === "music") {
      save("triviaRushMusic", on);
      if (!on) silenceMusic();
      else needsGesture = false;
    }
    if (channel === "effects") {
      // The old effects toggle seeds music only until either preference changes.
      if (get("triviaRushMusic") === null) save("triviaRushMusic", enabled.music);
      save("triviaRushSound", on);
      if (!on) silenceEffects();
    }
    mix();
    if (on && channel !== "voice") unlock();
  }

  function suspend(value) {
    hidden = value;
    if (value) {
      silenceMusic();
      silenceEffects();
    } else if (enabled.music && (song !== "lounge" || lounge)) unlock();
  }

  document.addEventListener("click", interact, true);
  document.addEventListener("keydown", interact, true);
  document.addEventListener("visibilitychange", () => suspend(document.hidden));
  window.addEventListener("pagehide", () => suspend(true));
  window.addEventListener("pageshow", () => suspend(document.hidden));

  window.TriviaRushAudio = {
    screen, enter, cue, result, party, partyClock, daily, countdown, setChannel, level, enabled,
    voiceBus() { return context() ? { audio: ctx, destination: voice } : null; },
    speaking(value) { talking = value; mix(); },
    microphone(value) { listening = value; if (value) silenceEffects(); mix(); },
    reset() {
      document.querySelector("#soundDialog[open]")?.close();
      listening = talking = false;
      // Initial sign-in also resets the player. Keep an already playing Lounge uninterrupted.
      scene = null;
      enter("menu");
      mix();
    },
    lounge: loungeOn,
    toggleLounge() {
      lounge = !loungeOn();
      save("triviaRushLounge", lounge);
      if (lounge) {
        needsGesture = false;
        if (!enabled.music) setChannel("music", true);
        else unlock();
      } else if (song === "lounge") silenceMusic();
    }
  };

  screen();
  if (loungeOn()) unlock();
})();
