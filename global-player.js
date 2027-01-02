(() => {
  "use strict";
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const fmt = n => Number.isSafeInteger(n) && n >= 0 ? n.toLocaleString("en-GB") : "—";
  const validAccount = n => Number.isSafeInteger(Number(n)) && Number(n) > 0;
  const appearance = (node, name, look, compact = false) => {
    const styles = look?.cosmetics || {};
    const card = el("span", compact ? "rush-player-mini" : "rush-player-look");
    if (!compact && name?.length > 11) card.classList.add("long-player-name");
    const avatar = el("span", "rush-player-avatar", (name || "?").slice(0, 1).toUpperCase());
    avatar.setAttribute("aria-hidden", "true");
    const copy = el("span", "rush-player-copy");
    const alias = el("span", "rush-player-name", name);
    const title = typeof look?.title === "string" && look.title ? el("small", "rush-player-title", look.title) : null;
    copy.append(alias);
    if (title) copy.append(title);
    card.append(avatar, copy);
    if (compact) window.RushCosmetics?.applyRow(alias, avatar, styles);
    else window.RushCosmetics?.applyProfile(card, alias, avatar, styles);
    node.replaceChildren(card);
  };
  window.createGlobalPlayerIdentity = ({ rpc, openShop, closeShop, openAccount, openWallet }) => {
    const bar = document.querySelector("#globalPlayerBar");
    const shop = document.querySelector("#globalShopButton");
    if (!bar || !shop) return null;
    const profile = bar.querySelector("#globalPlayerProfile");
    const wallet = bar.querySelector("#globalPlayerCoins");
    const level = bar.querySelector("#globalPlayerLevel");
    const meter = bar.querySelector("progress");
    const entries = new Map();
    const cache = new Map();
    let player = null, alias = "", ownAccount = null, epoch = 0, serial = 0;
    let lastRead = 0, lastReward = 0, inFlight = false, pending = false, queued = false, scheduled = 0;
    function active() {
      return !!player && !document.querySelector("#gameScreen.active,#countdownScreen.active,#duelGameScreen.active,#duelWaitingScreen.active")
        && document.documentElement.dataset.discordLayout !== "pip";
    }
    function sync() {
      bar.hidden = shop.hidden = !active();
      document.body.classList.toggle("rush-global-player-active", !bar.hidden);
      if (!active()) closeShop?.();
      window.RushProfiles?.sync();
    }
    function initial() {
      appearance(profile, alias, null);
      window.dispatchEvent(new Event("trivia-rush:badge-updated"));
      wallet.textContent = "—";
      level.textContent = "Global level —";
      meter.hidden = true;
    }
    // Use the same client-validated artwork as the header, including accounts
    // without a public player number. Never copy a profile banner into a game.
    function badge() {
      const art = profile.querySelector(".rush-player-avatar")?.dataset;
      return {portrait: art?.portrait, frame: art?.rushFrame};
    }
    function paint(data) {
      appearance(profile, alias, data.appearance);
      window.dispatchEvent(new Event("trivia-rush:badge-updated"));
      wallet.textContent = fmt(data.balance);
      const p = data.progression || {};
      const xp = document.createElement("span");
      xp.textContent = fmt(p.total_xp) + " XP";
      level.replaceChildren("Global Level " + fmt(p.level) + " ", xp);
      meter.hidden = !Number.isFinite(Number(p.progress_percent)) || p.progress_percent == null;
      meter.value = Math.max(0, Math.min(100, Number(p.progress_percent) || 0));
      if (ownAccount) cache.set(ownAccount, { look: data.appearance || {}, until: Date.now() + 30000 });
      for (const [slot, row] of entries) if (row.account === ownAccount) update(slot, data.appearance);
    }
    async function refresh(force = false) {
      if (!player) return;
      if (inFlight) { if (force) pending = true; return; }
      if (!force && Date.now() - lastRead < 2000) return;
      const version = epoch, ticket = ++serial;
      inFlight = true;
      lastRead = Date.now();
      try {
        const {data, error} = await rpc("get_my_player_card");
        if (epoch === version && ticket === serial && !error && data && typeof data === "object" && !Array.isArray(data)) paint(data);
      } catch {} finally {
        if (epoch === version && ticket === serial) {
          inFlight = false;
          if (pending) { pending = false; void refresh(true); }
        }
      }
    }
    function update(slot, look) {
      const row = entries.get(slot);
      if (!row || !slot.isConnected) return;
      // Restore existing plain text on default or unavailable appearance.
      const styles = look?.cosmetics || {};
      const hasStyle = ["portrait", "frame", "colour"].some(slot => window.RushCosmetics?.supports(slot, styles[slot]));
      slot.hidden = !hasStyle && !look?.title;
      if (!slot.hidden) appearance(slot, row.name, look, true);
      else slot.replaceChildren();
      row.original.classList.add("rush-player-original");
      row.original.hidden = !slot.hidden;
    }
    function enqueue() {
      if (!player || queued) return;
      queued = true;
      const version = epoch;
      queueMicrotask(async () => {
        if (version !== epoch) return;
        queued = false;
        const accounts = new Set();
        for (const [slot, row] of entries) {
          if (!slot.isConnected) { entries.delete(slot); continue; }
          const known = cache.get(row.account);
          if (known && known.until > Date.now()) update(slot, known.look);
          else accounts.add(row.account);
        }
        const ids = [...accounts];
        for (let i = 0; i < ids.length; i += 50) {
          const chunk = ids.slice(i, i + 50);
          // Mark pending so rapidly re-rendered social rows don't duplicate reads.
          for (const id of chunk) cache.set(id, {look: null, until: Date.now() + 5000});
          try {
            const {data, error} = await rpc("get_visible_player_looks", {p_accounts: chunk.map(Number)});
            if (epoch !== version) return;
            for (const id of chunk) {
              const look = !error && data ? data[id] || null : null;
              cache.set(id, {look, until: Date.now() + (error ? 5000 : 30000)});
              for (const [slot, row] of entries) if (row.account === id) update(slot, look);
            }
          } catch {}
        }
      });
    }
    function decorate(original, name, account) {
      if (!player || !original || !validAccount(account)) return;
      const old = original.nextElementSibling;
      if (old?.classList.contains("rush-player-decoration")) { entries.delete(old); old.remove(); }
      original.hidden = false;
      const slot = el("span", "rush-player-decoration");
      slot.hidden = true;
      original.after(slot);
      entries.set(slot, {original, name, account: String(Number(account))});
      enqueue();
    }
    function reset() {
      epoch++; serial++; player = null; ownAccount = null; inFlight = pending = queued = false; lastRead = lastReward = 0;
      clearTimeout(scheduled); scheduled = 0;
      for (const [slot, row] of entries) { row.original.hidden = false; row.original.classList.remove("rush-player-original"); slot.remove(); }
      entries.clear(); cache.clear(); alias = ""; initial(); sync();
    }
    function changed() {
      if (!player) return;
      cache.clear();
      void refresh(true);
      enqueue();
    }
    function reward() {
      if (!player || scheduled || Date.now() - lastReward < 15000) return;
      lastReward = Date.now();
      scheduled = setTimeout(() => { scheduled = 0; void refresh(); }, 2200);
    }
    shop.addEventListener("click", () => { if (active()) openShop(); });
    bar.querySelector("#globalPlayerProfile").addEventListener("click", () => { if (active()) openAccount(); });
    bar.querySelector("#globalPlayerWallet").addEventListener("click", () => { if (active()) openWallet(); });
    window.addEventListener("trivia-rush:collection-changed", changed);
    window.addEventListener("trivia-rush:reward-rendered", reward);
    document.querySelector("#accountDialog")?.addEventListener("close", changed);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) changed(); });
    new MutationObserver(sync).observe(document.documentElement, {attributes:true,attributeFilter:["data-discord-layout"]});
    const api = {
      setPlayer(id, name, account) {
        if (player !== id) reset();
        if (!id) return;
        const renamed = alias !== name;
        player = id; alias = name || "Player"; ownAccount = validAccount(account) ? String(Number(account)) : null;
        if (renamed || !lastRead) initial();
        sync(); void refresh(renamed);
      },
      get badge() { return badge(); },
      get answerEffect() { return cache.get(ownAccount)?.look?.cosmetics?.answer_effect; },
      reset, sync, refresh, decorate, changed
    };
    window.RushPlayerIdentity = api;
    return api;
  };
})();
