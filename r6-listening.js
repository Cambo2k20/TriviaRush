import { createEstimates } from "./r6-events.js";
import { renderEffect, sampleRate } from "./r6-effects.js";

// Standalone listening comparison only. Keep both takes in one cancellable
// buffer so the second example cannot start after Stop or a switch to play.
function compareClips(first, second) {
  const offset = first.length + sampleRate / 2;
  const pcm = new Float32Array(offset + second.length);
  pcm.set(first);
  pcm.set(second, offset);
  return pcm;
}

export function awardPair(bullseye, exact) {
  return compareClips(renderEffect("estimate.bullseye", bullseye), renderEffect("estimate.exact", exact));
}

export function victoryPair(solo, shared) {
  return compareClips(renderEffect("estimate.win", solo), renderEffect("estimate.shared", shared));
}

// An eligible frame can arm one sound. UI delivers the matching presentation
// marker, including for reduced motion. No CSS inspection or reveal timers.
export function resultCue({ phase, me, estimation: e }) {
  if (phase === "estimate_guesses" && e.guesses?.some(g => g.estimate != null))
    return ["guesses", "estimate.guesses"];
  if (phase === "estimate_reveal" && typeof e.answer === "string" && e.answer && Array.isArray(e.grades)) {
    const mine = e.grades.find(g => g.seat === me && g.estimate != null);
    if (mine?.exact || mine?.bullseye) return ["award", mine.exact ? "estimate.exact" : "estimate.bullseye"];
    return ["answer", "estimate.truth"];
  }
  if (phase === "estimate_final" && e.winners?.includes(me))
    return ["final", e.winners.length > 1 ? "estimate.shared" : "estimate.win"];
}

export function createListening(player, {
  now = () => performance.now(), hidden = () => globalThis.document?.hidden,
  speaking = () => false, read = () => false, stopVoice = () => {},
  choice = () => "A", deferLock = queueMicrotask, watchAward = () => false
} = {}) {
  let armed, attempted, previous, taps, last, award, generation = 0;
  let incoming, receipt;
  function stop() {
    generation++;
    award?.abort();
    award = null;
    attempted = armed = previous = undefined;
    taps = 0;
    last = -Infinity;
    stopVoice();
    player.stop();
  }
  function sound(id, position) {
    const variant = choice(id);
    return !!variant && player.play(id, { position, variant });
  }
  const gate = createEstimates({
    stop,
    play(id) {
      if (id !== "estimate.lock" || !attempted) return;
      attempted = false;
      stopVoice();
      // If the last receipt releases the group in this very update, give
      // the shared cue the slot. Never start a latch just to chop it off.
      const ticket = generation;
      receipt = { ticket, run: incoming.estimation.run_id, token: incoming.estimation.round_token, me: incoming.me };
      deferLock(() => {
        if (receipt?.ticket === ticket) receipt = undefined;
        if (ticket === generation && !hidden()) sound(id);
      });
    }
  }, {
    now, hidden,
    onPhase(frame, end) {
      if (frame.phase === "estimate_question") {
        const e = frame.estimation;
        if (e.mine == null && e.can_lock && !read(frame)) sound("estimate.question");
        return;
      }
      let item = resultCue(frame);
      // A silent group has no competing sound. Carry a simultaneous, already
      // confirmed latch across this one boundary only, never across a restore.
      if (item?.[0] === "guesses" && !choice("estimate.guesses") &&
          receipt?.ticket === generation - 1 && receipt.run === frame.estimation.run_id &&
          receipt.token === frame.estimation.round_token && receipt.me === frame.me)
        item = ["guesses", "estimate.lock"];
      if (item?.[0] === "award") {
        award = new AbortController();
        // Without the presentation owner's personal marker (including
        // reduced motion), keep just the immediate shared answer cue.
        if (!watchAward(frame, award.signal)) item = ["answer", "estimate.truth"];
      }
      if (item) armed = { item, step: frame.step, run: frame.estimation.run_id, end };
    }
  });
  function mark(run, step, event) {
    if (!armed || run !== armed.run || step !== armed.step || event !== armed.item[0]) return false;
    const { item, end } = armed;
    armed = undefined;
    award?.abort();
    if (hidden() || now() >= end || speaking()) return false;
    return sound(item[1]);
  }
  // Input is the position actually accepted by the slider. Fine adjustments,
  // speech, a rapid sweep and a wobbly pointer must never produce a rattle.
  function move(position) {
    if (!gate.open() || attempted || !Number.isFinite(position) || position < 0 || position > 1) return;
    if (previous != null && Math.abs(position - previous) < .10) return;
    previous = position;
    if (speaking() || taps >= 3 || now() - last < 180) return;
    if (sound("estimate.move", position)) { taps++; last = now(); }
  }
  function attempt() {
    if (!gate.open() || attempted) return;
    attempted = true;
    player.stop();
    stopVoice();
  }
  function view(frame, options) {
    incoming = frame;
    try { gate.view(frame, options); }
    finally { incoming = null; }
  }
  return { view, suspend: gate.suspend, reset: gate.reset, move, attempt, mark,
    origin(position) { previous = position; } };
}
