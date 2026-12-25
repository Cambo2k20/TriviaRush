"use strict";

// Decode the visible files together. Either play a complete card in display order or
// read the whole card with the device voice, without mixing speakers mid-sentence.
function createSoloVoicePlayer({ audio, destination, load, status, timeout = 2400, prefix = "/clips/" }) {
  let generation = 0;
  let sources = [];
  let abort;

  function stop() {
    generation++;
    abort?.abort();
    abort = null;
    for (const source of sources) source.stop();
    sources = [];
    status("idle");
  }

  // Keep the first request alive if it is merely slow. A single fresh copy
  // can rescue a stalled last clip without downloading the whole card again.
  async function clip(file, signal, isLast) {
    async function decode(refresh) {
      if (signal.aborted || document.hidden) throw new Error("Reading cancelled");
      const bytes = await load(prefix + file, signal, refresh);
      if (signal.aborted || document.hidden) throw new Error("Reading cancelled");
      return audio.decodeAudioData(bytes);
    }

    let timer;
    const first = decode(false);
    const backup = new Promise((resolve, reject) => {
      let started = false;
      function retry() {
        if (started) return;
        started = true;
        resolve(decode(true));
      }
      timer = setTimeout(() => {
        if (isLast()) retry();
      }, timeout / 2);
      first.catch(error => {
        if (signal.aborted || document.hidden || error?.retryable === false) reject(error);
        else retry();
      });
    });
    try {
      return await Promise.any([first, backup]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function play(question, fallback, rate = 1) {
    stop();
    const current = generation;
    const controller = new AbortController();
    abort = controller;
    let timer;
    try {
      const files = question.recordings;
      if (document.hidden) return;
      if (!audio || !Array.isArray(files) || files.length < 1 || files.length > 4 ||
          !files.every(name => /^[a-f0-9]{64}\.mp3$/.test(name))) throw new Error("No voice pack");
      status("loading");
      let pending = files.length;
      const ready = Promise.all([audio.resume(), ...files.map(async file => {
        const buffer = await clip(file, controller.signal, () => pending === 1);
        pending--;
        return buffer;
      })]);
      const [, ...buffers] = await Promise.race([ready, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Audio timeout")), timeout);
      })]);
      if (current !== generation || document.hidden) return;
      if (audio.state !== "running") throw new Error("Audio paused");
      const start = audio.currentTime + 0.015;
      let at = start;
      for (const [i, buffer] of buffers.entries()) {
        const source = audio.createBufferSource();
        source.buffer = buffer;
        if (rate !== 1) source.playbackRate.value = rate;
        source.connect(destination || audio.destination);
        if (i === buffers.length - 1) source.onended = () => {
          if (current === generation) status("ready");
        };
        source.start(at);
        sources.push(source);
        at += buffer.duration / rate + (i === 0 ? 0.16 : 0.09);
      }
      status("playing");
    } catch {
      if (current !== generation) return;
      stop();
      if (document.hidden) return;
      fallback();
      status("fallback");
    } finally {
      clearTimeout(timer);
      // Also stop the losing request when a slow original wins the race.
      controller.abort();
      if (abort === controller) abort = null;
    }
  }

  return { play, stop };
}
