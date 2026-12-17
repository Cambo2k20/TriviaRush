(() => {
  "use strict";

  window.createPlayerPrivacy = ({ player, rpc }) => {
    const el = id => document.getElementById(id);
    const dialog = el("privacyDialog");
    const controls = el("privacyControls");
    const status = el("privacyStatus");
    let version = 0;
    let prefs = null;

    function reset() {
      version++;
      prefs = null;
      controls.hidden = true;
      controls.disabled = true;
      for (const form of dialog.querySelectorAll("form")) form.reset();
      for (const details of dialog.querySelectorAll("details")) details.open = false;
      for (const id of ["handleNotice", "toggleHandle", "blockedPlayers", "requestReceipt", "actionWarning"]) {
        el(id).replaceChildren();
      }
      status.textContent = "";
      updateReportTarget();
      if (dialog.open) dialog.close();
    }

    function message(value) {
      status.textContent = value;
      if (value) dialog.scrollTop = 0;
    }

    function render(data) {
      prefs = data;
      controls.hidden = false;
      el("privacyIdentity").hidden = !data.linked;
      el("blockPanel").hidden = Boolean(player()?.is_anonymous);
      el("handleNotice").textContent = !data.handle
        ? "Sign in through Discord to refresh your username."
        : data.shared
          ? "@" + data.handle + " is visible on public and daily server leaderboards."
          : "Sharing will show @" + data.handle + " next to your scores, including to visitors outside Discord.";
      el("toggleHandle").textContent = data.shared ? "Hide my Discord username" : "Share my Discord username";
      el("toggleHandle").hidden = !data.handle || Boolean(data.request);
      el("unlinkOption").disabled = !data.linked;
      el("pendingRequest").hidden = !data.request;
      el("requestForm").hidden = Boolean(data.request);
      el("requestReceipt").textContent = data.request
        ? (data.request === "delete" ? "Account deletion" : "Discord unlink") + " awaiting review · " + data.reference
        : "";
      const blocked = el("blockedPlayers");
      blocked.replaceChildren();
      for (const number of data.blocked || []) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary-button";
        button.textContent = "Unblock #" + number;
        button.addEventListener("click", () => block(number, false));
        blocked.append(button);
      }
      if (!blocked.childElementCount) blocked.textContent = "No blocked players";
    }

    async function run(name, params, confirmation) {
      const current = ++version;
      const owner = player()?.id;
      const active = () => version === current && owner === player()?.id && dialog.open;
      controls.disabled = true;
      message(name ? "Saving…" : "Loading settings…");
      let saved = false;
      try {
        let feedback = "";
        if (name) {
          const result = await rpc(name, params);
          if (!active()) return;
          if (result.error) throw result.error;
          saved = true;
          feedback = confirmation(result.data);
        }
        const { data, error } = await rpc("get_player_privacy", {});
        if (!active()) return;
        if (error || !data || typeof data.linked !== "boolean") throw error || new Error();
        render(data);
        message(feedback);
      } catch (error) {
        if (!active()) return;
        if (saved || !prefs) controls.hidden = true;
        message(saved ? "Saved. Reopen this panel to refresh your settings."
          : error?.code === "PT429" ? "Report limit reached. Use the support email below."
          : name ? "Couldn’t save that change. Check the details or reopen this panel."
          : "Settings unavailable. Please reopen this panel or use the email below.");
      } finally {
        if (active()) controls.disabled = false;
      }
    }

    function numberFrom(id) {
      const raw = el(id).value.trim().replace(/^#/, "");
      const n = Number(raw);
      if (/^[0-9]+$/.test(raw) && Number.isSafeInteger(n) && n > 0) return n;
      message("Enter a player number, for example #1234.");
      return null;
    }

    function updateReportTarget() {
      const bug = el("reportKind").value === "bug";
      el("reportNumberLabel").hidden = bug;
      el("reportNumber").disabled = bug;
    }

    function block(number, enabled) {
      void run("set_player_block", { p_number: number, p_block: enabled }, () => {
        el("blockForm").reset();
        return "Player #" + number + (enabled ? " blocked." : " unblocked.");
      });
    }

    el("privacyButton").addEventListener("click", () => {
      reset();
      dialog.showModal();
      void run();
    });
    el("privacyClose").addEventListener("click", reset);
    dialog.addEventListener("cancel", reset);
    el("toggleHandle").addEventListener("click", () => {
      const handle = prefs.shared ? null : prefs.handle;
      void run("set_discord_visibility", { p_handle: handle }, () =>
        handle ? "Discord username shared. Refresh open leaderboards to see the change."
          : "Discord username hidden. Already open leaderboards may need refreshing.");
    });
    el("blockForm").addEventListener("submit", event => {
      event.preventDefault();
      const number = numberFrom("blockNumber");
      if (number) block(number, true);
    });
    el("reportKind").addEventListener("change", updateReportTarget);
    el("reportForm").addEventListener("submit", event => {
      event.preventDefault();
      const kind = el("reportKind").value;
      const number = kind === "bug" ? null : numberFrom("reportNumber");
      if (kind !== "bug" && !number) return;
      const details = el("reportDetails").value.trim();
      if (details.length < 5) return message("Add a few details so we can investigate.");
      void run("report_player_issue", { p_kind: kind, p_number: number, p_details: details }, id => {
        el("reportForm").reset();
        updateReportTarget();
        return "Report received · " + id;
      });
    });
    el("requestAction").addEventListener("change", () => {
      el("requestConfirm").checked = false;
      el("actionWarning").textContent = ({
        delete: "After verification we’ll permanently remove your game account and progress. Opponents keep their results without your name. Your Discord account stays intact.",
        unlink: "You’ll need a separate verified login to keep your progress. Unlinking removes daily server results. Launching with Discord again can create a new game profile."
      })[el("requestAction").value] || "";
    });
    function request(action) {
      void run("request_account_action", { p_action: action }, () => {
        el("requestForm").reset();
        el("actionWarning").textContent = "";
        return action === "cancel" ? "Request cancelled." : "Request recorded. Email the team with the reference below to verify ownership.";
      });
    }
    el("requestForm").addEventListener("submit", event => {
      event.preventDefault();
      if (el("requestConfirm").checked && el("requestAction").value) request(el("requestAction").value);
    });
    el("cancelRequest").addEventListener("click", () => request("cancel"));
    return { reset };
  };
})();
