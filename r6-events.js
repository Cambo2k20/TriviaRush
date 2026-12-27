// Adapter for Gameplay's private v0.1 view. The transport must reject stale
// responses by request serial and call suspend before resuming a connection.
const stages = ["estimate_question", "estimate_guesses", "estimate_reveal", "estimate_final"];
export function createEstimates(player, { now = () => performance.now(), schedule = setTimeout,
  clear = clearTimeout, humour = false, hidden = () => globalThis.document?.hidden, onPhase } = {}) {
  let live, suspended = false, generation = 0;
  const jobs = new Set();
  function cancel() {
    generation++;
    for (const job of jobs) clear(job);
    jobs.clear();
    player.stop();
  }
  function suspend() { suspended = true; cancel(); }
  const open = () => !suspended && !hidden() && live?.phase === stages[0] && live.playing && !live.locked &&
    live.canLock && now() < live.end;
  function move(position) {
    if (!open() || !Number.isFinite(position) || position < 0 || position > 1) return;
    const notch = Math.round(position * 24);
    if (notch === live.notch) return;
    live.notch = notch;
    player.play("estimate.move", { position });
  }
  function clock() {
    if (!open()) return;
    const left = Math.ceil((live.end - now()) / 1000);
    if (left < 1 || left > 3 || left >= live.tick) return;
    live.tick = left;
    player.play("estimate.tick");
  }
  function beat(at, id) {
    const ticket = generation, target = live.start + at;
    const fire = () => {
      if (ticket === generation && !suspended && !hidden() && now() < live.end && now() - target <= 180)
        player.play(id);
    };
    if (target <= now()) return fire();
    const job = schedule(() => { jobs.delete(job); fire(); }, target - now());
    jobs.add(job);
  }
  function view(data, { start = false, restored = false, end } = {}) {
    if (hidden()) return suspend();
    const e = data?.estimation, phase = data?.phase, index = stages.indexOf(phase);
    if (data?.mode !== "give_or_take" || index < 0 || !e?.run_id || !e.round_token ||
        !data.step || !Number.isInteger(data.number) || data.number < 1 || data.number > 5 ||
        !Array.isArray(data.players)) return suspend();
    const server = Date.parse(data.server_now), began = Date.parse(e.phase_started_at);
    const deadline = Date.parse(data.deadline);
    if (![server, began, deadline].every(Number.isFinite) || deadline <= began) return suspend();
    const order = data.number * 4 + index;
    const changedRun = live && e.run_id !== live.run;
    if (changedRun && !start && !restored) return;
    if (live && !changedRun && (order < live.order || server < live.server ||
        (data.number === live.number && e.round_token !== live.token) ||
        (order === live.order && data.step !== live.step))) return;
    const same = live && !changedRun && order === live.order;
    const baseline = restored || suspended || (!live && !start);
    suspended = false;
    const playing = data.players.some(p => p.seat === data.me && p.playing === true);
    const peers = data.players.filter(p => p.seat !== data.me && p.playing && p.locked).map(p => p.seat);
    const until = Number.isFinite(end) ? end : now() + deadline - server;
    const locked = e.mine != null || Boolean(same && live.locked);
    if (same) {
      const lock = locked && !live.locked, another = peers.some(seat => !live.peers.has(seat));
      for (const seat of peers) live.peers.add(seat);
      if (baseline || (live.playing && !playing)) cancel();
      Object.assign(live, { server, playing, locked, end: until, canLock: e.can_lock === true });
      if (phase !== stages[0] || baseline || !playing || until <= now()) return;
      if (lock) player.play("estimate.lock");
      else if (another && !locked) player.play("estimate.peer");
      return;
    }

    const rematch = changedRun && live.phase === stages[3] && phase === stages[0] && start;
    cancel();
    live = { phase, order, number: data.number, run: e.run_id, token: e.round_token, step: data.step,
      playing, server, peers: new Set(peers), locked, canLock: e.can_lock === true, tick: 4,
      start: until - (deadline - began), end: until };
    // Never replay a missed phase, including personal celebrations on a late join.
    if (baseline || !playing || now() >= until || live.start > now() + 50) return;
    // The listening room waits for the presentation owner. Never schedule the
    // original soundboard's illustrative beats in that path.
    if (onPhase) {
      if (now() - live.start <= 400) onPhase(data, until);
      return;
    }
    // The old comparison board illustrates a separate personal accent.
    if (now() - live.start <= 400) live.start = now();
    if (phase === stages[0] && !locked) beat(0, rematch ? "estimate.rematch" : "estimate.question");
    if (phase === stages[1] && Array.isArray(e.guesses) && e.guesses.some(g => g.estimate != null))
      beat(0, "estimate.guesses");
    if (phase === stages[2] && typeof e.answer === "string" && e.answer.length && Array.isArray(e.grades)) {
      beat(0, "estimate.truth");
      const g = e.grades.find(g => g.seat === data.me);
      if (g?.estimate == null) return;
      const accent = g.exact ? "exact" : g.bullseye ? "bullseye" : g.closest ? "closest" :
        humour && g.way_off === true ? "wild" : null;
      if (accent) beat(565, "estimate." + accent);
      if (g.points > 0) beat(1450, "estimate.score");
      if (e.standings?.some(p => p.seat === data.me && p.movement > 0)) beat(2020, "estimate.rank");
    }
    if (phase === stages[3] && Array.isArray(e.winners) && e.winners.includes(data.me))
      beat(0, e.winners.length > 1 ? "estimate.shared" : "estimate.win");
  }
  return { view, move, clock, suspend, open, reset() { cancel(); live = null; suspended = false; } };
}

// Create once per signed-in viewer. A receipt and its richer presentation
// occupy the same slot. Do not send wallet data, names or selected answers.
export function createRewards(player) {
  let generation = 0;
  const seen = new Set();
  function leave() { generation++; player.stop(); }
  function enter(surface) {
    leave();
    const current = generation;
    return function confirmed({ event, key, fresh, owned, changed, visible, rarity, portrait,
      equipped, hit, won } = {}) {
      if (generation !== current || globalThis.document?.hidden || fresh !== true ||
          typeof key !== "string" || !key) return false;
      let name;
      if (event === "purchase" && surface === "shop" && owned)
        name = rarity === "legendary" ? "legendary" : rarity === "rare" ? "rare" : portrait ? "portrait" : "purchase";
      if (event === "equip" && ["shop", "profile", "results"].includes(surface) && changed)
        name = "equip";
      if (event === "achievement" && surface === "results") name = "achievement";
      if (event === "entrance" && surface === "lobby" && visible && equipped) name = "entrance";
      if (event === "correct" && surface === "reveal" && hit && equipped) name = "correct";
      if (event === "victory" && surface === "results" && won && equipped) name = "victory";
      const token = event + "/" + key;
      if (!name || seen.has(token)) return false;
      seen.add(token);
      // Bound the session ledger. The caller supplies only fresh confirmations.
      if (seen.size > 256) seen.delete(seen.values().next().value);
      return player.play("reward." + name);
    };
  }
  return { enter, leave };
}
