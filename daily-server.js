(() => {
  "use strict";

  window.createDailyServerChallenge = function ({ getContext, request, verify, discordName }) {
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

    function clear() {
      window.clearTimeout(rollover);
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
      busy = false;
      clear();
      if (dialog.open) dialog.close();
    }

    function showAction(kind, label) {
      action.dataset.action = kind;
      action.textContent = label;
      action.hidden = false;
    }

    function enableControls(enabled) {
      action.disabled = get("Refresh").disabled = !enabled;
      for (const button of options.children) button.disabled = !enabled;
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
        item.append(textElement("span", "#" + row.place), name, textElement("strong", row.score + "/5"));
        board.append(item);
      }
    }

    function render(data) {
      const previous = view;
      clear();
      view = data;
      get("Date").dateTime = data.day;
      get("Date").textContent = dayFormat.format(new Date(data.day + "T12:00:00Z"));
      const remaining = Date.parse(data.resets_at) - Date.parse(data.server_now);
      rollover = window.setTimeout(() => load("view"), Math.max(1000, remaining + 100));

      if (data.status === "playing") {
        const q = data.question;
        get("Play").hidden = false;
        get("Position").textContent = `Question ${q.position} of 5`;
        get("Category").textContent = q.category;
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
        if (previous?.question?.position !== q.position) get("Prompt").focus();
        return;
      }

      if (data.status === "complete") {
        get("Result").hidden = false;
        get("Score").textContent = `${data.score} / 5`;
        const self = data.board.find(row => row.is_you);
        get("Place").textContent = self ? `#${self.place} on this server` : "";
        message.textContent = "Today’s challenge complete.";
        renderRecap("Today’s hardest question", data.recap);
      } else {
        message.textContent = previous && previous.day !== data.day
          ? "A new daily challenge is ready. Everyone starts fresh today."
          : "Play the same five questions as your server. One point per correct answer. Tied scores share a place.";
        showAction("start", "Start today’s five");
      }
      renderStandings(data.board);
      renderRecap("Yesterday’s hardest question", data.yesterday);
    }

    async function load(kind, choice) {
      if (!dialog.open || busy) return;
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
          const { code } = await sdk.commands.authorize({
            client_id: sdk.clientId, response_type: "code", scope: ["identify", "guilds.members.read"]
          });
          if (!current()) return;
          const verified = await verify(code, guildId);
          if (!current()) return;
          if (!verified.data?.verified || verified.error) throw new Error("Membership check failed");
        }
        const params = { p_guild_id: guildId, p_action: kind === "verify" ? "view" : kind };
        if (kind === "start" || kind === "answer") params.p_day = view.day;
        if (kind === "answer") {
          params.p_position = view.question.position;
          params.p_choice = choice;
        }
        const { data, error } = await request(params);
        if (!current()) return;
        if (error?.code === "PT403") {
          clear();
          message.textContent = "Verify your Discord membership to see this server’s daily challenge.";
          showAction("verify", "Verify server membership");
        } else if (error || !data) {
          throw error || new Error("Missing challenge");
        } else {
          render(data);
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
        }
      }
    }

    document.addEventListener("click", event => {
      if (!event.target.closest("[data-open-daily]") || dialog.open) return;
      dialog.showModal();
      void load("view");
    });
    action.addEventListener("click", () => void load(action.dataset.action));
    options.addEventListener("click", event => {
      const answer = event.target.closest("button[data-choice]");
      if (answer && !answer.disabled) void load("answer", Number(answer.dataset.choice));
    });
    get("Refresh").addEventListener("click", () => void load("view"));
    get("Close").addEventListener("click", reset);
    dialog.addEventListener("close", () => { if (!dialog.open) reset(); });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && dialog.open && view) void load("view");
    });
    return { reset };
  };
})();
