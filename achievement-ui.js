(() => {
  "use strict";

  const el = (tag, name, text) => {
    const node = document.createElement(tag);
    if (name) node.className = name;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const text = s => typeof s === "string" && s.trim().length > 0;
  const progress = row => Number.isSafeInteger(row?.current) && row.current >= 0 &&
    Number.isSafeInteger(row.target) && row.target > 0;
  const title = t => text(t?.id) && text(t.name);

  // Older clients can still display a future title by name. Only request known artwork.
  const trophies = new Set([
    "ach_rookie", "ach_mountaineer", "ach_banker", "ach_roller", "ach_king",
    "ach_clean", "ach_safe", "ach_near", "ach_unstoppable", "ach_conqueror",
    "ach_quick", "ach_comeback", "ach_perfect", "ach_roll", "ach_enemy", "ach_boss",
    "ach_google", "ach_double", "ach_jack", "ach_wiki"
  ]);

  function badge(id) {
    if (!trophies.has(id)) return null;
    const image = el("img", "achievement-badge");
    image.alt = "";
    image.addEventListener("error", () => {
      // The native, labelled title picker stays available if artwork fails to load.
      const picker = image.closest("#achievementPicker");
      if (picker) picker.hidden = true;
      image.remove();
    }, { once: true });
    image.src = "icons/achievements/" + id + ".svg?v=1";
    return image;
  }

  function addToCollection(titles, achievements) {
    for (const entry of achievements) {
      if (!title(entry) || !text(entry.group) || !text(entry.description) || !progress(entry) ||
          typeof entry.unlocked !== "boolean" || titles.has(entry.id)) throw new Error("Invalid achievement");
      titles.set(entry.id, entry);
    }
  }

  // This is a server snapshot. A result from yesterday may still be open.
  // Keep historical receipts readable. An unknown or revised goal keeps the
  // server wording. Progress, eligibility and payments remain server-owned.
  const groupGoals = new Map([
    ["Finish two multiplayer lobby games", "Finish two games of multiplayer Party Rush or team Climb"],
    ["Play a group race and a team Climb", "Finish multiplayer Party Rush and team Climb once each"],
    ["Answer six in multiplayer lobby games", "Answer six questions in multiplayer Party Rush or team Climb"]
  ]);

  // Never infer a payment from the progress bar or add it to the wallet total.
  function board(data, account = false) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data?.day) || typeof data.payouts !== "boolean" ||
        !Array.isArray(data.goals) || !data.goals.length || !data.goals.every(g =>
          progress(g) && text(g.label) && Number.isSafeInteger(g.coins) && g.coins >= 0 &&
          ["open", "complete", "paid", "pending"].includes(g.status))) return null;
    const details = el("details", "goal-board");
    const count = data.goals.filter(g => g.status !== "open").length;
    const summary = el("summary", "", account ? "Daily goals" : "Goal progress");
    summary.append(el("b", "", count + " / " + data.goals.length));
    details.append(summary);
    const date = new Date(data.day + "T00:00:00Z");
    if (!Number.isFinite(date.valueOf())) return null;
    const day = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    details.append(el("div", "goal-date", day + " · Resets at midnight UTC" +
      (data.payouts ? "" : " · Preview only, no bonus coins")));
    for (const g of data.goals) {
      const row = el("div", "goal-line");
      const meter = el("progress");
      meter.setAttribute("aria-hidden", "true");
      meter.max = g.target;
      meter.value = g.current;
      const state = { complete: "Done", paid: "Paid", pending: "Pending" }[g.status];
      row.append(el("b", "", groupGoals.get(g.label) ?? g.label), el("b", "goal-coins", data.payouts ? "+" + g.coins : ""),
        meter, el("small", "", state || g.current + " / " + g.target));
      details.append(row);
    }
    return details;
  }

  function celebration(titles, equip) {
    const card = el("div", "new-awards");
    const status = el("div", "award-status");
    status.setAttribute("role", "status");
    const heading = el("div", "award-kicker", titles.length === 1 ? "New title" : "New titles");
    card.append(heading);
    const buttons = [];
    const item = entry => {
      const row = el("div", "new-award");
      const trophy = badge(entry.id);
      if (trophy) row.append(trophy);
      const button = el("button", "", "Equip title");
      button.type = "button";
      button.setAttribute("aria-label", "Equip " + entry.name);
      buttons.push(button);
      button.addEventListener("click", async () => {
        if (button.getAttribute("aria-disabled") === "true") return;
        for (const action of buttons) action.setAttribute("aria-disabled", "true");
        status.textContent = "Saving title.";
        try {
          const result = await equip(entry.id);
          if (!card.isConnected) return;
          if (result?.error || result?.data?.equippedId !== entry.id) throw new Error("Unconfirmed");
          for (const action of buttons) action.textContent = action === button ? "Equipped" : "Equip title";
          status.textContent = entry.name + " equipped.";
        } catch {
          if (!card.isConnected) return;
          status.textContent = "Couldn’t confirm this change. Check Titles in Account.";
          for (const action of buttons) action.textContent = "Equip title";
        } finally {
          for (const action of buttons) {
            if (action.textContent !== "Equipped") action.removeAttribute("aria-disabled");
          }
        }
      });
      row.append(el("b", "", entry.name), button);
      return row;
    };
    card.append(item(titles[0]));
    if (titles.length > 1) {
      const more = el("details");
      more.append(el("summary", "", "View all (" + titles.length + ")"), ...titles.slice(1).map(item));
      card.append(more);
    }
    card.append(status);
    return card;
  }

  // Reuse a party result when another seat votes or the receipt settles.
  // A replacement page must never receive a delayed equip response.
  function result(slot, data, equip) {
    if (!slot) return;
    slot.hidden = true;
    slot.replaceChildren();
    if (!data || !equip) return;
    if (Array.isArray(data.titles) && data.titles.length && data.titles.every(title)) {
      slot.append(celebration(data.titles, equip));
    }
    const goals = board(data.goals);
    if (goals) slot.append(goals);
    slot.hidden = !slot.childElementCount;
  }

  window.TriviaRushAchievements = { addToCollection, badge, board, result };
})();
