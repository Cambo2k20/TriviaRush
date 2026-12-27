import { byId, renderEffect, sampleRate } from "./r6-effects.js";

const skipSpeech = new Set(["estimate.move", "estimate.tick", "estimate.peer", "estimate.wild",
  "estimate.score", "estimate.rank", "reward.entrance"]);
const quietGap = new Map([["estimate.move", 110], ["estimate.peer", 850], ["estimate.tick", 700],
  ["estimate.wild", 12000], ["reward.entrance", 4000], ["reward.equip", 250]]);
const important = new Set(["estimate.lock", "estimate.truth", "estimate.win", "estimate.shared",
  "estimate.rematch", "reward.victory", "reward.correct"]);

export function createPlayer(mixer, { take = () => "A", now = () => performance.now(), onStart } = {}) {
  const buffers = new Map(), last = new Map();
  let active, until = 0;
  function stop() {
    active?.abort();
    active = null;
    until = 0;
  }
  function play(id, { position = .5, audition = false, variant = take(id) } = {}) {
    const entry = byId.get(id);
    if (!entry || !mixer?.playGenerated || !["A", "B"].includes(variant)) return false;
    const time = now();
    if (!audition && (time - (last.get(id) ?? -Infinity) < (quietGap.get(id) ?? 130) ||
        (time < until && !important.has(id)))) return false;
    stop();
    const controller = new AbortController();
    const notch = id === "estimate.move" ? Math.round(position * 12) / 12 : .5;
    const key = [id, variant, notch].join("/");
    const ok = mixer.playGenerated(ctx => {
      if (buffers.has(key)) return buffers.get(key);
      const samples = renderEffect(id, variant, notch);
      const buffer = ctx.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples, 0);
      if (buffers.size >= 12) buffers.delete(buffers.keys().next().value);
      buffers.set(key, buffer);
      return buffer;
    }, { signal: controller.signal, skipSpeech: skipSpeech.has(id) });
    if (!ok) return false;
    active = controller;
    until = time + entry.ms;
    if (!audition) last.set(id, time);
    onStart?.(id, variant, entry.ms);
    return true;
  }
  return { play, stop };
}

// Audio belongs to the current visible phase. Invalidate pending callbacks as
// well as the source. A restored view is a baseline, never a queue to drain.
export function bindLifecycle(cancel, doc = document, win = window) {
  const hidden = () => { if (doc.hidden) cancel(); };
  doc.addEventListener("visibilitychange", hidden);
  win.addEventListener("pagehide", cancel);
  return () => {
    doc.removeEventListener("visibilitychange", hidden);
    win.removeEventListener("pagehide", cancel);
    cancel();
  };
}
