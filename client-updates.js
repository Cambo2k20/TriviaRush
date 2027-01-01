(() => {
  "use strict";

  const interval = 60_000;
  const retry = 5_000;
  const quiet = 2_000;
  const reloadKey = "triviaRushPatchReload";

  // Never navigate away from a round, a recap, a form or a connected room.
  // Check again after each network wait. A game can start during a fetch.
  window.watchTriviaRushUpdates = function (gameBusy) {
    const installed = document.getElementById("patchNumber")?.dataset.patch;
    if (!installed) return;

    let timer, checking = false, lastInput = performance.now();
    const visible = () => !document.hidden && navigator.onLine !== false;
    function idle() {
      if (!visible() || performance.now() - lastInput < quiet || gameBusy()) return false;
      if (document.querySelector("dialog[open]") || document.activeElement?.matches("input, textarea, select, [contenteditable]")) return false;
      const screen = document.querySelector(".screen.active");
      if (!["startScreen", "dailyHubScreen", "socialScreen", "leaderboardScreen"].includes(screen?.id)) return false;
      return !Array.from(screen.querySelectorAll("input:not([type]), input[type=text], textarea"))
        .some(field => field.value !== field.defaultValue);
    }

    function schedule(delay) {
      clearTimeout(timer);
      if (visible()) timer = setTimeout(check, delay);
    }

    async function check() {
      if (checking) return;
      if (!idle()) return schedule(retry);
      checking = true;
      let delay = interval;
      try {
        const options = {
          cache: "no-store", credentials: "omit", mode: "same-origin",
          referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10_000)
        };
        const response = await fetch("./patch.json", options);
        if (!response.ok) return;
        const patch = (await response.json())?.patch;
        if (typeof patch !== "string" || !/^\d{1,10}(?:\.\d{6})?$/.test(patch) || patch === installed) return;
        if (!idle()) { delay = retry; return; }

        // During a rollout the marker can arrive before the matching HTML.
        // Do not send the current page's invite or recovery parameters.
        const home = await fetch("./", options);
        if (!home.ok || !(await home.text()).includes('data-patch="' + patch + '"')) return;
        if (!idle()) { delay = retry; return; }

        try {
          const last = JSON.parse(sessionStorage.getItem(reloadKey) || "null");
          if (last?.patch === patch && Date.now() - last.at < 300_000) return;
          sessionStorage.setItem(reloadKey, JSON.stringify({ patch, at: Date.now() }));
        } catch { /* Storage is optional in embedded browsers. */ }
        location.reload();
      } catch {
        // A timeout, offline transition or incomplete deployment can wait.
      } finally {
        checking = false;
        schedule(delay);
      }
    }

    for (const name of ["pointerdown", "keydown", "input", "click"]) {
      document.addEventListener(name, () => { lastInput = performance.now(); }, true);
    }
    const resume = () => schedule(quiet);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", event => { if (event.persisted) resume(); });
    schedule(interval);
  };
})();
