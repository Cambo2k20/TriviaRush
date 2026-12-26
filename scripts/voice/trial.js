"use strict";

// Loaded by serve.mjs instead of the production configuration and Supabase SDK.
(() => {
  const get = id => document.getElementById(id);
  const user = { id: "preview", is_anonymous: true };
  const set = Number(document.body.dataset.set);
  const { title, sets, size } = document.body.dataset;
  const sessionKey = set ? "triviaRushTrial:" + title + ":" + set : "triviaRushVoiceRun";
  const guest = {
    auth: {
      onAuthStateChange: () => ({ data: {} }),
      getSession: async () => ({ data: { session: { user } } })
    },
    from: () => ({
      select() { return this; }, eq() { return this; },
      maybeSingle: async () => ({ data: { id: user.id, display_name: "Playtester" } })
    }),
    async rpc(method, args) {
      if (!["get_question_categories", "get_game_recovery", "start_solo_game", "submit_solo_answer",
        "get_current_solo_question", "finish_solo_game"].includes(method)) return { data: [] };
      const params = { ...args };
      if (method === "start_solo_game") params.duration = Number(get("trialClock").value);
      if (method === "get_game_recovery") params.p_run_id = sessionStorage.getItem(sessionKey);
      try {
        const response = await fetch("/solo", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ method, params }), signal: AbortSignal.timeout(5000)
        });
        if (!response.ok) throw new Error("Preview request failed");
        const data = await response.json();
        if (data.run_id) sessionStorage.setItem(sessionKey, data.run_id);
        if (data.solo) get("trialClock").value = data.solo.duration_seconds;
        return { data };
      } catch (error) {
        return { error };
      }
    }
  };
  window.TRIVIA_RUSH_CONFIG = { supabaseUrl: location.origin, supabasePublishableKey: "preview-only" };
  window.supabase = { createClient: () => guest };

  const missing = Number(document.body.dataset.missing);
  const host = get("hostToggle");
  if (localStorage.getItem("triviaRushHost") === null) localStorage.setItem("triviaRushHost", "true");
  host.textContent = "Voice on";
  host.setAttribute("aria-label", "Voice host");
  get("startTitle").innerHTML = 'Meet <span>Leda</span>';
  document.querySelector(".home-hero-v2 .eyebrow").textContent = "Solo  /  Voice playtest";
  get("startTitle").insertAdjacentHTML("afterend", `
    <p class="trial-copy">Hear ten questions in British English. Answer as soon as you know it and the voice will stop.</p>
    <label class="trial-setting" for="trialClock">Round length
      <select id="trialClock">
        <option value="120">2 minutes · full set</option>
        <option value="60">60 seconds · Solo pace</option>
      </select>
    </label>`);
  get("startButton").firstElementChild.textContent = "Start playtest";
  get("startButton").insertAdjacentHTML("afterend", '<p class="trial-note">Practice only · No XP or leaderboard changes</p>');
  get("startButton").insertAdjacentHTML("beforebegin", '<p class="trial-audio" id="packStatus"></p>');
  get("packStatus").textContent = missing === Number(document.body.dataset.clips) ? "Browser voice only · Leda recordings unavailable" :
    missing ? "Some recordings are missing. The browser will read those cards." : "Leda · All recordings ready";
  if (set) {
    get("startTitle").textContent = decodeURIComponent(title);
    document.querySelector(".trial-copy").textContent = "Set " + set + " of " + sets + " · " + size + " questions.";
  }
  get("questionNumber").insertAdjacentText("afterend", " / " + size);
  get("questionNumber").parentElement.setAttribute("aria-label", "Question");
  get("questionText").insertAdjacentHTML("beforebegin", `
    <div class="trial-controls">
      <span role="status" id="voiceStatus"></span>
      <button id="repeatQuestion" type="button">↻ Replay</button>
    </div>`);
  get("resultTitle").insertAdjacentHTML("afterend", '<p class="trial-note">Practice result · Your records are unchanged</p>');
  const labels = {
    idle: "Voice ready", loading: "Loading voice…", playing: "Leda is reading", ready: "Leda · Finished",
    fallback: "speechSynthesis" in window ? "Browser voice" : "Audio unavailable"
  };
  const bus = window.TriviaRushAudio?.voiceBus();
  const context = bus?.audio;

  const player = createSoloVoicePlayer({
    audio: context,
    destination: bus?.destination,
    async load(url, signal) {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error("Clip unavailable");
      return response.arrayBuffer();
    },
    status: state => {
      window.TriviaRushAudio?.speaking(state === "playing");
      get("voiceStatus").textContent = labels[state];
    }
  });
  // A stale list can still contain four valid filenames. Like the live host,
  // select by visible text in display order, using the pack's request template.
  async function filename(text) {
    const request = JSON.parse(decodeURIComponent(document.body.dataset.voice));
    request.input.text = text;
    const bytes = new TextEncoder().encode(JSON.stringify(request));
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("") + ".mp3";
  }

  let reading = 0;
  function stopReading() {
    reading++;
    player.stop();
  }
  window.TriviaRushSoloHost = {
    stop: stopReading,
    async play(question, fallback) {
      stopReading();
      const ticket = reading;
      const lines = [question.question, ...question.answers];
      const recordings = await Promise.all(lines.map(filename)).catch(() => []);
      if (ticket === reading && !document.hidden) return player.play({ recordings }, fallback);
    }
  };
  for (const button of [get("startButton"), get("playAgainButton"), get("repeatQuestion"), host]) {
    button.addEventListener("click", () => { context?.resume().catch(() => {}); });
  }
  function updateControls() {
    const on = host.getAttribute("aria-pressed") === "true";
    host.textContent = on ? "Voice on" : "Voice off";
    const answer = document.querySelector("#answerGrid button");
    get("repeatQuestion").disabled = !on || !answer || answer.disabled || get("voiceButton").classList.contains("listening");
    if (!on) get("voiceStatus").textContent = "Voice off";
    else if (get("voiceStatus").textContent === "Voice off") get("voiceStatus").textContent = labels.idle;
  }
  const observer = new MutationObserver(updateControls);
  observer.observe(host, { attributes: true, attributeFilter: ["aria-pressed"] });
  observer.observe(get("voiceButton"), { attributes: true, attributeFilter: ["class"] });
  observer.observe(get("answerGrid"), { subtree: true, childList: true, attributeFilter: ["disabled"] });
  function silence() {
    stopReading();
    window.speechSynthesis?.cancel();
  }
  window.addEventListener("pagehide", silence);
  document.addEventListener("visibilitychange", () => { if (document.hidden) silence(); });
  updateControls();
})();
