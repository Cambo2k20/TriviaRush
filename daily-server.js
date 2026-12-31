(() => {
  "use strict";

  window.createDailyServerChallenge = function ({ getContext, request, verify, discordName, renderReview, mastery }) {
    const membership = window.createServerMembership({ getContext, verify });
    const dialog = document.querySelector("#dailyServerDialog");
    const get = id => dialog.querySelector("#daily" + id);
    const message = get("Message");
    const action = get("Action");
    const options = get("Options");
    const board = get("Board");
    const recaps = get("Recaps");
    const dayFormat = new Intl.DateTimeFormat(undefined, {
      weekday: "short", day: "numeric", month: "short", timeZone: "UTC"
    });
    let view = null;
    let generation = 0;
    let busy = false;
    let rollover;
    let clock;
    let hintExpiry;
    const hint = document.getElementById("dailyEntryHint");
    const defaultHint = hint?.textContent;

    function refreshEntries() {
      const { sdk, user } = getContext();
      const enabled = Boolean(sdk?.guildId && user?.id && !user.is_anonymous);
      for (const entry of document.querySelectorAll("[data-open-daily]")) {
        entry.toggleAttribute("data-server-ready", enabled);
      }
    }

    // A label can reflect a view we have already received. Opening the entry
    // always asks the server again, including after a reload or a new UTC day.
    function updateHint(data, remaining) {
      if (!hint) return;
      window.clearTimeout(hintExpiry);
      hint.textContent = defaultHint;
      if (!(remaining > 0)) return;
      if (data.status === "complete") hint.textContent = "Completed · View results";
      else if (data.status === "playing" || data.status === "reveal") hint.textContent = "Resume today’s challenge";
      else return;
      hintExpiry = window.setTimeout(() => updateHint(), remaining);
    }

    function clear(keepVoice = false, keepMusic = false) {
      if (!keepVoice) window.TriviaRushVoice?.stop("daily");
      if (!keepMusic && dialog.open) window.TriviaRushAudio?.enter("daily");
      window.clearTimeout(rollover);
      window.clearTimeout(clock);
      get("Timer").hidden = get("Trail").hidden = get("Reveal").hidden = true;
      get("Review").open = false;
      get("Review").hidden = true;
      get("Reveal").replaceChildren();
      get("Trail").replaceChildren();
      get("ReviewList").replaceChildren();
      get("ShareText").hidden = true;
      get("ShareText").value = "";
      get("Points").textContent = "";
      window.renderRushReward?.(get("Reward"));
      mastery?.renderResult?.(get("Achievements"));
      view = null;
      get("Date").textContent = "";
      get("Play").hidden = get("Standings").hidden = get("Result").hidden = recaps.hidden = true;
      options.replaceChildren();
      board.replaceChildren();
      recaps.replaceChildren();
      get("Prompt").textContent = get("Score").textContent = get("Place").textContent = "";
      message.textContent = "";
      action.hidden = true;
    }

    function reset() {
      generation++;
      membership.reset();
      busy = false;
      clear();
      if (dialog.open) dialog.close();
      window.TriviaRushAudio?.screen();
    }

    function resetAccount() {
      reset();
      updateHint();
      refreshEntries();
    }

    function showAction(kind, label) {
      action.dataset.action = kind;
      action.textContent = label;
      action.hidden = false;
    }

    function enableControls(enabled) {
      action.disabled = get("Refresh").disabled = !enabled;
      const expired = !get("Timer").hidden && get("Timer").textContent === "0s";
      for (const button of options.children) button.disabled = !enabled || expired;
    }

    function textElement(tag, value) {
      const element = document.createElement(tag);
      element.textContent = value;
      return element;
    }

    function renderRecap(title, recap) {
      if (!recap) return;
      const article = document.createElement("article");
      article.append(textElement("h3", title));
      if (recap.misses === 0) {
        article.append(textElement("p", "Every finisher got all five right."));
      } else {
        article.append(textElement("p", recap.prompt),
          textElement("small", `${recap.misses} of ${recap.finishers} missed it · Answer: ${recap.answer}`));
      }
      recaps.hidden = false;
      recaps.append(article);
    }

    function renderStandings(rows) {
      get("Standings").hidden = false;
      get("BoardEmpty").hidden = rows.length > 0;
      for (const row of rows) {
        const item = document.createElement("li");
        if (row.is_you) item.setAttribute("aria-current", "true");
        const name = textElement("span", row.display_name + (row.is_you ? " (you)" : ""));
        const handle = discordName(row.discord_identity);
        if (handle) name.append(textElement("small", handle));
        const result = textElement("strong", row.score + "/5");
        if (view.timed) result.append(textElement("small", row.points + " pts · " + (row.elapsed_ms / 1000).toFixed(2) + "s"));
        item.append(textElement("span", "#" + row.place), name, result);
        board.append(item);
      }
    }

    function renderTrail(rows, current) {
      const trail = get("Trail");
      trail.hidden = false;
      for (let i = 0; i < 5; i++) {
        const row = rows[i];
        const dot = textElement("span", row ? (row.is_correct ? "✓" : "✕") : String(i + 1));
        dot.className = row ? (row.is_correct ? "hit" : "miss") : i + 1 === current ? "current" : "";
        dot.setAttribute("aria-label", "Question " + (i + 1) +
          (row ? (row.is_correct ? " correct" : " missed") : i + 1 === current ? " current" : " remaining"));
        trail.append(dot);
      }
    }

    function startClock(data) {
      const timer = get("Timer");
      const duration = Date.parse(data.deadline) - Date.parse(data.server_now);
      if (!Number.isFinite(duration)) return;
      timer.hidden = false;
      const end = Date.now() + duration;
      const tick = () => {
        if (!dialog.open || view !== data) return;
        const ms = Math.max(0, end - Date.now());
        timer.textContent = Math.ceil(ms / 1000) + "s";
        timer.style.setProperty("--remaining", (ms / 15000) * 360 + "deg");
        timer.classList.toggle("urgent", ms <= 4000);
        if (ms <= 0) {
          window.TriviaRushVoice?.stop("daily");
          enableControls(false);
          // Only the server closes this position. Re-read it instead of
          // inventing an answer or assuming a response was lost.
          clock = window.setTimeout(() => void load("view"), 50);
        } else {
          clock = window.setTimeout(tick, Math.min(ms, 100));
        }
      };
      tick();
    }

    function showReveal(row, timed) {
      if (!row) return;
      const box = get("Reveal");
      box.hidden = false;
      box.classList.toggle("hit", row.is_correct);
      const title = row.is_correct ? (timed ? `Correct! +${100 + row.bonus} points` : "Correct!") :
        row.choice == null ? "Time ran out" : "Incorrect";
      box.append(textElement("h3", title), textElement("p", row.prompt));
      if (!row.is_correct && row.choice != null) box.append(textElement("small", "You chose " + row.choice));
      box.append(textElement("strong", "✓ " + row.correct_answer));
      if (timed && row.is_correct && row.bonus) box.append(textElement("small", `Includes +${row.bonus} for speed`));
    }

    async function copyResult() {
      const data = view;
      if (data?.status !== "complete" || !data.review?.length) return;
      const grid = data.review.map(row => row.is_correct ? "🟩" : row.choice == null ? "⬛" : "🟥").join("");
      const points = data.timed ? ` · ${data.points} pts` : "";
      const text = `Trivia Rush · Daily · ${data.day}\n${grid} ${data.score}/5${points}`;
      try {
        await navigator.clipboard.writeText(text);
        if (view === data) message.textContent = "Result copied. No answers included.";
      } catch {
        if (view !== data) return;
        const field = get("ShareText");
        field.value = text;
        field.hidden = false;
        field.focus();
        field.select();
        message.textContent = "Copy the selected result to share it.";
      }
    }

    function render(data) {
      const previous = view;
      clear(data.status === "playing", true);
      view = data;
      window.TriviaRushAudio?.daily(previous, data);
      get("Date").dateTime = data.day;
      get("Date").textContent = dayFormat.format(new Date(data.day + "T12:00:00Z"));
      const remaining = Date.parse(data.resets_at) - Date.parse(data.server_now);
      updateHint(data, remaining);
      rollover = window.setTimeout(() => load("view"), Math.max(1000, remaining + 100));

      if (data.timed || data.review?.length) renderTrail(data.review || [], data.question?.position);
      if (data.status === "reveal") {
        showReveal(data.review.at(-1), true);
        showAction("next", "Next question");
        dialog.scrollTop = 0;
        return;
      }
      if (data.status === "playing") {
        startClock(data);
        const q = data.question;
        get("Play").hidden = false;
        get("Position").textContent = `Question ${q.position} of 5`;
        get("Category").textContent = q.category;
        get("Progress").hidden = !get("Trail").hidden;
        get("Progress").value = q.position - 1;
        get("Prompt").textContent = q.prompt;
        q.options.forEach((value, index) => {
          const button = document.createElement("button");
          button.type = "button";
          button.dataset.choice = index;
          const letter = textElement("span", "ABC"[index]);
          letter.setAttribute("aria-hidden", "true");
          button.append(letter, document.createTextNode(value));
          options.append(button);
        });
        if (previous?.question?.position !== q.position) {
          dialog.scrollTop = 0;
          get("Prompt").focus({ preventScroll: true });
        }
        if (get("Timer").hidden || get("Timer").textContent !== "0s") {
          window.TriviaRushVoice?.show("daily", [data.day, q.position], q.prompt, q.options);
        }
        return;
      }

      if (data.status === "complete") {
        get("Result").hidden = false;
        window.renderRushReward?.(get("Reward"), data.reward);
        mastery?.renderResult?.(get("Achievements"), data.achievements);
        get("Score").textContent = `${data.score} / 5`;
        const self = data.board.find(row => row.is_you);
        get("Place").textContent = self ? `#${self.place} on this server` : "";
        message.textContent = "Today's challenge complete.";
        if (data.timed) {
          get("Points").textContent = data.points + " points · " + (data.elapsed_ms / 1000).toFixed(2) + "s";
          if (previous?.status === "playing") showReveal(data.review?.at(-1), true);
        }
        get("Copy").hidden = !data.review?.length;
        if (data.review?.length && renderReview) {
          get("Review").hidden = false;
          renderReview(get("ReviewList"), data.review, data.timed);
        }
        dialog.scrollTop = 0;
        renderRecap("Today’s hardest question", data.recap);
      } else {
        message.textContent = previous && previous.day !== data.day
          ? "A new daily challenge is ready. Everyone starts fresh today."
          : data.timed
            ? "Five questions. One attempt. You have 15 seconds each. Get 100 points per correct answer and up to 20 for speed. Accuracy wins, then points, then fastest time."
            : "Play the same five questions as your server. One point per correct answer. Tied scores share a place.";
        showAction("start", "Start today’s five");
      }
      renderStandings(data.board);
      renderRecap("Yesterday’s hardest question", data.yesterday);
    }

    async function load(kind, choice) {
      if (!dialog.open || busy) return;
      if (kind === "answer") {
        window.TriviaRushVoice?.stop("daily");
        window.TriviaRushAudio?.cue("lock", .75);
      }
      const { sdk, user } = getContext();
      if (!sdk?.guildId || !user?.id || user.is_anonymous) {
        clear();
        message.textContent = !sdk?.guildId
          ? "Open Trivia Rush in a Discord server to play its daily challenge."
          : "Relaunch the Activity and sign in with Discord to play for your server.";
        return;
      }

      const ticket = ++generation;
      const guildId = sdk.guildId;
      const current = () => ticket === generation && dialog.open &&
        getContext().user?.id === user.id && getContext().sdk?.guildId === guildId;
      busy = true;
      enableControls(false);
      message.textContent = kind === "answer" ? "Saving your answer…" :
        kind === "verify" ? "Checking Discord membership…" : "Loading today’s challenge…";
      try {
        if (kind === "verify") {
          const verified = await membership.check(true);
          if (!current()) return;
          if (!verified) throw new Error("Membership check failed");
        }
        const params = { p_guild_id: guildId, p_action: kind === "verify" ? "view" : kind };
        if (["start", "answer", "next"].includes(kind)) params.p_day = view.day;
        if (kind === "next") params.p_position = view.position;
        if (kind === "answer") {
          params.p_position = view.question.position;
          params.p_choice = choice;
        }
        let response = await request(params);
        if (!current()) return;
        if (response?.error?.code === "PT403" && kind !== "verify" && await membership.check()) {
          if (!current()) return;
          // Position, day and the server's original deadline still apply.
          response = await request(params);
        }
        if (!current()) return;
        const { data, error } = response;
        if (error?.code === "PT403") {
          clear();
          message.textContent = "Verify your Discord membership to see this server’s daily challenge.";
          showAction("verify", "Verify server membership");
        } else if (error || !data) {
          throw error || new Error("Missing challenge");
        } else {
          render(data);
          if (data.status !== "complete") membership.renew(data);
        }
      } catch {
        if (!current()) return;
        clear();
        if (kind === "verify") {
          message.textContent = "Membership check didn’t finish. Allow Discord to verify your membership with the account you use for Trivia Rush.";
          showAction("verify", "Retry verification");
        } else {
          message.textContent = "Couldn’t load your progress. Refresh to see the last answer the server saved.";
          showAction("view", "Refresh challenge");
        }
      } finally {
        if (current()) {
          busy = false;
          enableControls(true);
          if (view?.status === "reveal") action.focus({ preventScroll: true });
        }
      }
    }

    document.addEventListener("click", event => {
      if (!event.target.closest("[data-open-daily]") || dialog.open) return;
      dialog.showModal();
      window.TriviaRushAudio?.enter("daily");
      void load("view");
    });
    action.addEventListener("click", () => void load(action.dataset.action));
    options.addEventListener("click", event => {
      const answer = event.target.closest("button[data-choice]");
      if (answer && !answer.disabled) void load("answer", Number(answer.dataset.choice));
    });
    get("Copy").addEventListener("click", () => void copyResult());
    get("Refresh").addEventListener("click", () => void load("view"));
    get("Close").addEventListener("click", reset);
    dialog.addEventListener("close", () => { if (!dialog.open) reset(); });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && dialog.open && view) void load("view");
    });
    refreshEntries();
    return { reset: resetAccount, refreshEntries };
  };
})();
