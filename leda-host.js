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
  let audio, player, utterance;
  const buttons = document.querySelectorAll("[data-voice-host]");

  const usesDeviceVoice = category => category === "Star Wars";

  function status(state) {
    const device = usesDeviceVoice(current?.category);
    const label = state === "fallback" ? (utterance ? "Browser voice" : "Voice unavailable")
      : device ? "Device voice" : state === "playing" ? "Leda is reading" : "Leda voice host";
    for (const button of buttons) {
      button.textContent = device ? "Voice" : "Leda";
      button.setAttribute("aria-label", device ? "Device voice" : "Leda voice host");
      button.dataset.voiceState = state;
      button.title = label + (enabled ? " · Turn off" : " · Turn on");
      button.setAttribute("aria-pressed", String(enabled));
    }
  }

  function unlock() {
    if (!enabled) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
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
    // Use the device voice immediately for this pack until its recordings are ready.
    if (usesDeviceVoice(current.category)) {
      fallback(lines);
      status("fallback");
      return;
    }
    unlock();
    try {
      if (!audio) throw new Error("No audio device");
      const recordings = await Promise.all(lines.map(filename));
      if (ticket !== generation || document.hidden) return;
      player ??= createSoloVoicePlayer({ audio, load, status, prefix: "/audio/leda/" });
      await player.play({ recordings }, () => fallback(lines));
    } catch {
      if (ticket !== generation || document.hidden) return;
      fallback(lines);
      status("fallback");
    }
  }

  // A party can poll the same turn every second. Re-read only if the visible
  // card or choices change, including a swap or an eliminated option.
  function show(mode, turn, prompt, options, category) {
    const lines = [prompt, ...options];
    const key = JSON.stringify([mode, turn, lines, category]);
    if (current?.key === key) return;
    current = { key, lines, mode, category };
    silence();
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
  window.TriviaRushVoice = { show, stop, setEnabled, usesDeviceVoice };
})();
