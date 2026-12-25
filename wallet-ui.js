(() => {
  "use strict";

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
      const label = row.reason.replaceAll("_", " ");
      reason.textContent = label.charAt(0).toUpperCase() + label.slice(1);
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
      setAvailable(available) {
        if (!available) close();
        panel.hidden = !available;
      }
    };
  };
})();
