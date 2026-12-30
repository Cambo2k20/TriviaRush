(() => {
  "use strict";

  const reasons = new Map([
    ["rush_finish", "Party Rush finish"],
    ["rush_hit", "Correct answers"],
    ["rush_win", "Party Rush win"],
    ["first_win", "First win of the day"],
    ["daily_finish", "Daily challenge"],
    ["goal_play", "Daily goal · Play"],
    ["goal_knowledge", "Daily goal · Knowledge"],
    ["goal_together", "Daily goal · Together"],
    ["daily_perfect", "Perfect 5/5"],
    ["duel_win", "Duel win"],
    ["solo_finish", "Solo finish"]
  ]);
  const notices = new Map([
    ["left", "You left this run early. You can earn again next game."],
    ["participation", "Answer at least half the questions to earn coins."],
    ["solo_minimum", "Submit at least three answers. Passes don’t count."],
    ["already_paid", "You’ve already earned today’s Daily reward. It resets at midnight UTC across all servers."],
    ["voice_only", "Suggest an answer or take a captain action to earn coins. Voice chat alone doesn’t count."],
    ["no_checkpoint", "Clear step 4 to protect your first coins."],
    ["duel", "Win on points. Both players must answer at least half the questions."]
  ]);
  function rewardName(reason, units) {
    if (reason === "rush_hit" && Number.isSafeInteger(units)) return units + " correct";
    if (reason === "climb_12") return "The Climb · Summit";
    const step = /^climb_([1-9]|1[0-1])$/.exec(reason);
    if (step) return "The Climb · Step " + step[1];
    if (reason.startsWith("shop_")) {
      const item = reason.slice(5).split("_").map(word => word.charAt(0).toUpperCase() + word.slice(1));
      return "Shop · " + item.join(" ");
    }
    const words = reason.replaceAll("_", " ");
    return reasons.get(reason) ?? words.charAt(0).toUpperCase() + words.slice(1);
  }

  // Results already carry the signed-in player's receipt. Never infer coins
  // from scores, wait for a second request or add a total to a cached balance.
  window.renderRushReward = (slot, reward) => {
    if (!slot) return;
    slot.replaceChildren();
    slot.hidden = true;
    if (!reward || typeof reward.pending !== "boolean") return;
    const { pending, total, items } = reward;
    if (!pending && (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(items) ||
      items.some(item => typeof item?.reason !== "string" || !Number.isSafeInteger(item.amount) || item.amount <= 0))) return;
    const heading = document.createElement("strong");
    heading.textContent = pending ? "Rewards pending" : total ? "+" + total.toLocaleString("en-GB") + " Rush Coins" : "No Rush Coins this game";
    const mark = document.querySelector("#accountWallet summary svg");
    if (mark && total > 0 && !pending) heading.prepend(mark.cloneNode(true));
    slot.append(heading);
    const detail = pending ? "Check your wallet in Account." :
      total === 0 ? notices.get(reward.notice) :
      items.map(item => rewardName(item.reason, item.units) +
        (items.length > 1 ? " +" + item.amount.toLocaleString("en-GB") : "")).join(" · ");
    if (detail) {
      const breakdown = document.createElement("span");
      breakdown.textContent = detail;
      slot.append(breakdown);
    }
    slot.hidden = false;
    if (!pending) window.dispatchEvent(new Event("trivia-rush:reward-rendered"));
  };

  window.createRushWallet = readWallet => {
    const dialog = document.getElementById("accountDialog");
    const panel = document.getElementById("accountWallet");
    const balance = document.getElementById("walletBalance");
    const amount = balance.querySelector("strong");
    const status = document.getElementById("walletStatus");
    const activity = document.getElementById("walletTransactions");
    const refresh = document.getElementById("walletRefresh");
    const delta = new Intl.NumberFormat("en-GB", { signDisplay: "always" });
    const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });
    let request = 0;

    function clear() {
      request++;
      amount.textContent = "";
      balance.hidden = true;
      status.textContent = "";
      activity.replaceChildren();
      refresh.disabled = false;
      refresh.textContent = "Refresh";
    }

    function close() {
      panel.open = false;
      clear();
    }

    function transaction(row) {
      if (!Number.isSafeInteger(row.amount) || typeof row.reason !== "string" ||
          typeof row.created_at !== "string") throw new Error("Invalid transaction");
      const li = document.createElement("li");
      const reason = document.createElement("div");
      reason.textContent = rewardName(row.reason);
      const date = document.createElement("time");
      date.dateTime = row.created_at;
      date.textContent = when.format(new Date(row.created_at));
      reason.append(date);
      const change = document.createElement("b");
      change.textContent = delta.format(row.amount);
      li.append(reason, change);
      return li;
    }

    async function load() {
      if (panel.hidden || !panel.open || !dialog.open || refresh.disabled) return;
      clear();
      const ticket = request;
      const current = () => request === ticket && panel.open && dialog.open && !panel.hidden;
      refresh.disabled = true;
      status.textContent = "Loading wallet…";
      try {
        const { data, error } = await readWallet();
        if (!current()) return;
        if (error) throw error;
        if (!Number.isSafeInteger(data?.balance) || data.balance < 0 ||
            typeof data.pending !== "boolean" || !Array.isArray(data.transactions)) {
          throw new Error("Wallet unavailable");
        }
        activity.replaceChildren(...data.transactions.map(transaction));
        amount.textContent = data.balance.toLocaleString("en-GB");
        balance.hidden = false;
        status.textContent = data.pending ? "Rewards pending" :
          data.transactions.length ? "Recent transactions" : "No transactions yet.";
      } catch (error) {
        if (!current()) return;
        status.textContent = ["PT401", "PGRST301", "PGRST303"].includes(error?.code)
          ? "Sign in again to check your wallet."
          : "Couldn’t load your wallet.";
        refresh.textContent = "Try again";
      } finally {
        if (current()) refresh.disabled = false;
      }
    }

    panel.addEventListener("toggle", () => panel.open ? load() : clear());
    refresh.addEventListener("click", load);
    dialog.addEventListener("close", close);
    window.addEventListener("pagehide", close);

    return {
      refresh() {
        if (panel.open && dialog.open && !panel.hidden) {
          clear();
          void load();
        }
      },
      setAvailable(available) {
        if (!available) close();
        panel.hidden = !available;
      }
    };
  };
})();
