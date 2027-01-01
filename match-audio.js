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
    voice: get("triviaRushHost") !== "false"
  };
  const clips = new Map();
  // Decoded 45-second stereo tracks are large. Keep only the current and next timers.
  const timers = new Map();
  const effects = new Set();
  let generated;
  const loungePlayer = document.querySelector("#soloMusic");
  let loungeSource;
  let ctx, music, filter, sounds, voice;
  let scene, song, source, pending, timer, envelope, fanfare;
  let generation = 0;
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

  function mix(starting = false) {
    if (!ctx) return;
    // Calibrate the tracks here so existing device settings keep their relative levels.
    // Make room for the first syllable and ease back slowly through the thinking gap.
    const loungeTrack = song === "lounge";
    const bed = gain("music") * (loungeTrack ? .72 : .4);
    glide(music.gain, listening ? 0 : bed * (fanfare ? .12 : talking ? .5 : 1),
      talking || listening ? .012 : loungeTrack ? .115 : starting && timer ? .055 : .55);
    glide(filter.frequency, timer ? 11000 : 8200, .35);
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

  function buffer(name, cache = clips) {
    if (!cache.has(name)) {
      if (cache === timers && cache.size >= 2) cache.delete(cache.keys().next().value);
      const url = "/audio/match/" + name + ".mp3?v=2";
      const request = fetch(url, { cache: "force-cache", credentials: "omit" })
        .then(response => {
          if (!response.ok) throw new Error("Audio unavailable");
          return response.arrayBuffer();
        })
        .then(bytes => ctx.decodeAudioData(bytes))
        .catch(() => {
          if (cache.get(name) === request) cache.delete(name);
          return null;
        });
      cache.set(name, request);
    }
    return cache.get(name);
  }

  function silenceEffects() {
    generation++;
    generated?.stop();
    for (const node of effects) node.stop();
    effects.clear();
    if (fanfare) { fanfare = null; mix(); }
  }

  function silenceMusic() {
    pending = null;
    retryAfter = 0;
    if (loungePlayer && !loungePlayer.paused) loungePlayer.pause();
    if (envelope) {
      // Ease off a running timer on a tap without cutting across a waveform.
      glide(envelope.gain, 0, .005);
      source.stop(ctx.currentTime + .025);
      envelope = null;
    } else if (source) source.stop();
    source = null;
  }

  function fadeIn() {
    music.gain.cancelScheduledValues(ctx.currentTime);
    music.gain.setValueAtTime(0, ctx.currentTime);
    mix(true);
  }

  async function sync() {
    if (!ctx || hidden || !enabled.music || !song || source || pending || timer?.locked ||
        (timer && timer.end <= performance.now()) ||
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
        // A delayed autoplay grant can arrive after the first game has started.
        if (hidden || song !== "lounge" || !loungeOn()) loungePlayer.pause();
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
    const sound = await buffer(song, timer ? timers : clips);
    if (token !== pending) return;
    pending = null;
    if (!sound) { retryAfter = performance.now() + 10000; return; }
    if (ctx.state !== "running") return;
    // Re-read the shared deadline *after* fetching/decoding, including on unmute or return.
    const remaining = timer && Math.min(timer.length, (timer.end - performance.now()) / 1000);
    if (timer && (timer.locked || remaining <= 0)) return;
    const node = ctx.createBufferSource();
    node.buffer = sound;
    source = node;
    fadeIn();
    if (timer) {
      // A Second Chance retry naturally starts 15 seconds into a 45-second piece.
      const offset = Math.max(0, timer.length - remaining);
      const trim = envelope = ctx.createGain();
      node.connect(trim);
      trim.connect(filter);
      node.onended = () => trim.disconnect();
      node.start(0, offset, remaining);
    } else {
      node.loop = true;
      node.connect(filter);
      node.start();
    }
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
    if (name === "show-victory") { fanfare = node; mix(); }
    node.onended = () => {
      effects.delete(node);
      trim.disconnect();
      if (fanfare === node) { fanfare = null; mix(); }
    };
    node.start();
  }

  function playGenerated(render, { signal, skipSpeech = false } = {}) {
    if (!ctx || !enabled.effects || hidden || listening || signal?.aborted ||
        ctx.state !== "running" || (skipSpeech && talking) || generated) return false;
    let node, trim;
    const interrupted = () => { if (ctx.state !== "running") stop(); };
    function release() {
      if (generated?.stop === stop) generated = null;
      signal?.removeEventListener("abort", stop);
      ctx.removeEventListener("statechange", interrupted);
    }
    function stop() {
      if (generated?.stop !== stop) return;
      release();
      try {
        if (ctx.state === "running") {
          glide(trim.gain, 0, .001);
          node.stop(ctx.currentTime + .005);
        } else node.stop();
      } catch { node.disconnect(); }
    }
    try {
      const sound = render(ctx);
      if (!sound) return false;
      node = ctx.createBufferSource();
      trim = ctx.createGain();
      node.buffer = sound;
      node.connect(trim);
      trim.connect(sounds);
      node.onended = () => { release(); trim.disconnect(); };
      generated = { stop, skipSpeech };
      signal?.addEventListener("abort", stop, { once: true });
      ctx.addEventListener("statechange", interrupted);
      node.start();
      return true;
    } catch {
      release();
      trim?.disconnect();
      return false;
    }
  }

  function enter(mode, track = "lounge", clock = null) {
    const changed = track !== song || clock?.key !== timer?.key;
    if (mode !== scene || changed) {
      silenceEffects();
      scene = mode;
      lastTick = null;
    }
    if (changed || (clock?.locked && !timer?.locked)) silenceMusic();
    timer = clock;
    if (changed) {
      song = track;
      mix();
    }
    sync();
  }

  function screen() {
    if (document.querySelector("#partyDialog[open], #dailyServerDialog[open], #numeric[open], #dailyHubDialog[open]")) return;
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

  function questionTrack(climb, number) {
    if (!climb) return "rush-" + (1 + (number - 1) % 4);
    if (number === 12) return "climb-summit";
    return "climb-" + Math.ceil(number / 4);
  }

  function partyLock() {
    if (!timer || timer.locked) return;
    timer.locked = true;
    silenceEffects();
    silenceMusic();
  }

  function party(previous, data, me, end) {
    const { phase, climb, number } = data;
    if (phase === "pick" || phase === "question") {
      const pick = phase === "pick";
      const length = pick ? 12 : climb ? 45 : 15;
      // Older party clients omit the latency-adjusted end time.
      if (!Number.isFinite(end)) {
        const left = Date.parse(data.deadline) - Date.parse(data.server_now);
        end = performance.now() + (Number.isFinite(left) ? left : length * 1000);
      }
      // Lifelines can change the step without changing the timer. Suggestions aren't locks.
      enter("party", pick ? "category-pick" : questionTrack(climb, number), {
        key: data.deadline ?? data.step, length, end, locked: !pick && !climb && data.mine != null
      });
    } else if (phase === "ready" || phase === "reveal") {
      enter("party", null);
      const next = phase === "ready" ? number : number + 1;
      if (ctx && !hidden && enabled.music &&
          (phase === "ready" || (climb ? climb.result === "hit" : number % 3 !== 0))) {
        buffer(questionTrack(climb, next), timers);
      }
    } else {
      if (phase === "lobby" && previous?.phase === "final") silenceEffects();
      enter("party", phase === "standings" ? null : "lounge");
    }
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
      else if (climb.result === "summit") result(true);
      else if (climb.result === "hit" && climb.checkpoints.includes(number)) cue("checkpoint");
      else result(climb.result === "hit");
    } else if (phase === "standings" && me.won_round) cue("round-win");
    else if (phase === "final") {
      const won = climb ? ["bank", "summit"].includes(climb.result)
        : data.solo ? data.solo_stats?.rush?.record : me.rank === 1;
      if (won) cue("show-victory");
    }
  }

  function partyClock(data, seconds) {
    if (seconds <= 0) partyLock();
    if (data.phase === "ready") countdown(data.step, seconds);
    if (!data.climb && data.phase === "question" && data.mine == null && !timer?.locked) {
      countdown(data.step, seconds, true);
    }
  }

  function daily(before, data) {
    const active = data?.status === "playing";
    enter("daily", active || data?.status === "reveal" ? "party-rush" : "lounge");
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

  // Embedded browsers can consume a tap (e.g. slider, drag, touch scroll)
  // without dispatching a click. Keep the same stream across menu changes.
  document.addEventListener("pointerup", interact, true);
  document.addEventListener("click", interact, true);
  document.addEventListener("keydown", interact, true);
  document.addEventListener("visibilitychange", () => suspend(document.hidden));
  window.addEventListener("pagehide", () => suspend(true));
  window.addEventListener("pageshow", () => suspend(document.hidden));

  window.TriviaRushAudio = {
    playGenerated,
    screen, enter, cue, result, party, partyClock, partyLock, daily, countdown, setChannel, level, enabled,
    voiceBus() { return context() ? { audio: ctx, destination: voice } : null; },
    speaking(value) {
      talking = value;
      if (talking && generated?.skipSpeech) generated.stop();
      mix();
    },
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
