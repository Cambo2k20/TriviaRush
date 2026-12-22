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
  let audio, destination, player, utterance;
  const buttons = document.querySelectorAll("[data-voice-host]");

  function status(state) {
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
      utterance.rate = 1.08;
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

  async function load(url, signal) {
    const response = await fetch(url, { signal, cache: "force-cache", credentials: "omit" });
    if (!response.ok) throw new Error("Recording unavailable");
    return response.arrayBuffer();
  }

  async function read() {
    if (!enabled || !current || document.hidden) return;
    const ticket = generation;
    const { lines } = current;
    unlock();
    try {
      if (!audio) throw new Error("No audio device");
      const recordings = await Promise.all(lines.map(filename));
      if (ticket !== generation || document.hidden) return;
      player ??= createSoloVoicePlayer({ audio, destination, load, status, prefix: "/audio/leda/" });
      await player.play({ recordings }, () => fallback(lines));
    } catch {
      if (ticket !== generation || document.hidden) return;
      fallback(lines);
      status("fallback");
    }
  }

  // A party can poll the same turn every second. Re-read only if the visible
  // card or choices change, including a swap or an eliminated option.
  function show(mode, turn, prompt, options) {
    const lines = [prompt, ...options];
    const key = JSON.stringify([mode, turn, lines]);
    if (current?.key === key) return;
    silence();
    current = { key, lines, mode };
    void read();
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
  document.addEventListener("visibilitychange", () => { if (document.hidden) silence(); });
  window.addEventListener("pagehide", silence);
  window.TriviaRushVoice = { show, stop, setEnabled };
})();
