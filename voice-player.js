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
  function clip(file, signal) {
    async function decode(refresh) {
      if (signal.aborted || document.hidden) throw new Error("Reading cancelled");
      const bytes = await load(prefix + file, signal, refresh);
      if (signal.aborted || document.hidden) throw new Error("Reading cancelled");
      return audio.decodeAudioData(bytes);
    }

    let retry;
    const first = decode(false);
    const backup = new Promise((resolve, reject) => {
      let started = false;
      retry = () => {
        if (started) return;
        started = true;
        resolve(decode(true));
      };
      first.catch(error => {
        if (signal.aborted || document.hidden || error?.retryable === false) reject(error);
        else retry();
      });
    });
    return { ready: Promise.any([first, backup]), retry };
  }

  async function prepare(files, signal) {
    const resumed = audio.resume();
    const pending = new Set(files.map(file => clip(file, signal)));
    // A remote bank can have a longer deadline. Still race a single slow
    // clip at 1.2 seconds, even if others finish after the retry check.
    // Never issue a second wave of requests on a slow connection.
    let retryDue = false;
    function retryLast() {
      if (retryDue && pending.size === 1) {
        const [last] = pending;
        last.retry();
      }
    }
    const retryTimer = setTimeout(() => {
      retryDue = true;
      retryLast();
    }, Math.min(1200, timeout / 2));
    signal.addEventListener("abort", () => clearTimeout(retryTimer), { once: true });
    const clips = Array.from(pending, async request => {
      const buffer = await request.ready;
      pending.delete(request);
      retryLast();
      return buffer;
    });
    const [, ...buffers] = await Promise.all([resumed, ...clips]);

    // A call can interrupt output while the MP3s decode. Give the existing
    // context the rest of this reading's deadline to recover, without taking
    // over the mixer's state handler or starting a new clock.
    const paused = () => audio.state === "suspended" || audio.state === "interrupted";
    if (!signal.aborted && paused()) {
      await new Promise(resolve => {
        audio.addEventListener("statechange", () => {
          if (!paused()) resolve();
        }, { signal });
      });
    }
    return buffers;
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
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Audio timeout")), timeout);
        controller.signal.addEventListener("abort", () => reject(new Error("Reading cancelled")), { once: true });
      });
      const buffers = await Promise.race([prepare(files, controller.signal), deadline]);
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
