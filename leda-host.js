(() => {
  "use strict";

  // Match the recording request in scripts/voice/pack.mjs locally. This needs
  // only the text already on screen, never a deck, answer key or cloud token.
  async function filename(text) {
    const request = {
      input: { text },
      voice: { languageCode: "en-GB", name: "en-GB-Chirp3-HD-Leda" },
      audioConfig: { audioEncoding: "MP3" }
    };
    const bytes = new TextEncoder().encode(JSON.stringify(request));
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("") + ".mp3";
  }

  let enabled = false;
  let current = null;
  let generation = 0;
  let audio, destination, player, playerBase, utterance;
  const buttons = document.querySelectorAll("[data-voice-host]");
  const replayButton = document.getElementById?.("replayLeda");
  const rates = [1, 1.1, 1.2];
  let content = "all", rate = 1;
  try {
    const saved = JSON.parse(localStorage.getItem("triviaRushNarration"));
    if (saved?.content === "question") content = saved.content;
    if (rates.includes(saved?.rate)) rate = saved.rate;
  } catch { /* Defaults work without device storage. */ }

  function status(state) {
    if (replayButton) replayButton.hidden = !enabled || !current || document.hidden;
    window.TriviaRushAudio?.speaking(state === "playing" || (state === "fallback" && !!utterance));
    const label = state === "fallback" ? (utterance ? "Browser voice" : "Voice unavailable")
      : state === "playing" ? "Leda is reading" : "Leda voice host";
    for (const button of buttons) {
      button.dataset.voiceState = state;
      button.title = label + (enabled ? " · Turn off" : " · Turn on");
      button.setAttribute("aria-pressed", String(enabled));
    }
  }

  function unlock() {
    if (!enabled) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!audio && window.TriviaRushAudio) {
        const bus = window.TriviaRushAudio.voiceBus();
        if (bus) ({ audio, destination } = bus);
      }
      if (!audio && Audio) audio = new Audio();
      if (audio && audio.state !== "running") audio.resume().catch(() => {});
    } catch { /* Browser speech remains available if Web Audio is blocked. */ }
  }

  function silence() {
    generation++;
    player?.stop();
    if (utterance) {
      window.speechSynthesis.cancel();
      utterance = null;
    }
    status("idle");
  }

  function stop(mode) {
    if (!current || (mode && mode !== current.mode)) return;
    current = null;
    silence();
  }

  function fallback(lines) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    try {
      utterance = new window.SpeechSynthesisUtterance(lines.join(". "));
      utterance.lang = "en-GB";
      utterance.rate = 1.08 * rate;
      utterance.volume = (window.TriviaRushAudio?.level.voice ?? 100) / 100;
      const line = utterance;
      line.onend = line.onerror = () => {
        if (line !== utterance) return;
        utterance = null;
        status("ready");
      };
      window.speechSynthesis.speak(utterance);
    } catch { utterance = null; }
  }

  async function load(url, signal, refresh) {
    const response = await fetch(url, { signal, cache: refresh ? "reload" : "force-cache", credentials: "omit" });
    if (!response.ok) {
      const error = new Error("Recording unavailable");
      // Respect client errors and rate limits. An HTTP timeout can be retried.
      error.retryable = !(response.status >= 400 && response.status < 500 && response.status !== 408);
      throw error;
    }
    return response.arrayBuffer();
  }

  async function read() {
    if (!enabled || !current || document.hidden) return;
    current.deferred = false;
    const ticket = generation;
    const lines = content === "question" ? current.lines.slice(0,1) : current.lines;
    unlock();
    try {
      if (!audio) throw new Error("No audio device");
      const recordings = await Promise.all(lines.map(filename));
      if (ticket !== generation || document.hidden) return;
      // Keep the core bank and the separately hosted Daily bank independent.
      if (!player || playerBase !== current.prefix) {
        playerBase = current.prefix;
        // Daily clips come from Storage, sometimes via the Activity proxy.
        // Keep slow responses eligible while this question is still current.
        const timeout = current.mode === "daily-hub" ? 6000 : undefined;
        player = createSoloVoicePlayer({ audio, destination, load, status, prefix: playerBase, timeout });
      }
      await player.play({ recordings }, () => fallback(lines), rate);
    } catch {
      if (ticket !== generation || document.hidden) return;
      fallback(lines);
      status("fallback");
    }
  }

  // A party can poll the same turn every second. Re-read only if the visible
  // card or choices change, including a swap or an eliminated option.
  function show(mode, turn, prompt, options, prefix = "/audio/leda/") {
    const lines = [prompt, ...options];
    const key = JSON.stringify([mode, turn, lines, prefix]);
    const samePrompt = current?.mode === mode && current.prefix === prefix && current.turn === turn && current.lines[0] === prompt;
    if (current?.key === key || (content === "question" && samePrompt)) {
      // Keep the latest choices for Replay. Only a fresh visible update
      // can automatically start a card first received in the background.
      current.key = key;
      current.lines = lines;
      if (current.deferred) void read();
      return;
    }
    current = { key, lines, mode, turn, prefix, deferred: document.hidden };
    silence();
    void read();
  }

  function replay() {
    if (!enabled || !current || document.hidden) return;
    silence();
    void read();
  }

  function configure(nextContent, nextRate) {
    if (!["all","question"].includes(nextContent) || !rates.includes(nextRate)) return;
    if (nextContent === content && nextRate === rate) return;
    content = nextContent;
    rate = nextRate;
    try { localStorage.setItem("triviaRushNarration", JSON.stringify({content,rate})); }
    catch { /* Keep using the new settings for this session. */ }
    replay();
  }

  function setEnabled(value) {
    enabled = value;
    silence();
    if (enabled) {
      unlock();
      void read();
    }
  }

  for (const button of buttons) {
    button.hidden = false;
    button.addEventListener("click", () => document.getElementById("hostToggle").click());
  }
  // Resume audio inside a real user gesture, before countdowns or server calls.
  document.addEventListener("click", unlock, true);
  document.addEventListener("keydown", unlock, true);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) silence();
    else if (replayButton) replayButton.hidden = !enabled || !current;
  });
  window.addEventListener("pagehide", silence);
  window.TriviaRushVoice = { show, stop, setEnabled, replay, configure, settings: () => ({content,rate}) };
})();
