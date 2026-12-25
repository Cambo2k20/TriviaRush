(() => {
  "use strict";

  const number = value => value.toLocaleString("en-GB");
  const icon = path => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="${path}"/></svg>`;
  const medal = icon("M7 14 5 22l7-4 7 4-2-8 M19 9a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M9 9l2 2 4-4");
  const tick = icon("M5 12l5 5L20 7");
  const lock = icon("M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3");

  function collection(data) {
    const titles = new Map();
    const groups = new Map();
    if (!Array.isArray(data?.titles) || !data.titles.length) throw new Error("No titles");
    for (const title of data.titles) {
      if (![title.id, title.name, title.categoryId, title.categoryName].every(s => typeof s === "string" && s) ||
          ![title.level, title.currentLevel, title.requiredXp].every(n => Number.isSafeInteger(n) && n > 0) ||
          !Number.isSafeInteger(title.currentXp) || title.currentXp < 0 ||
          typeof title.unlocked !== "boolean" || titles.has(title.id)) throw new Error("Invalid title");
      titles.set(title.id, title);
      if (!groups.has(title.categoryId)) groups.set(title.categoryId, []);
      groups.get(title.categoryId).push(title);
    }
    for (const group of groups.values()) group.sort((a, b) => a.level - b.level);
    const equipped = titles.get(data.equippedId);
    if (data.equippedId !== null && !equipped?.unlocked) throw new Error("Invalid selection");
    return { titles, groups, equipped };
  }

  function option(title, equipped) {
    const row = document.createElement("label");
    row.innerHTML = `<input type="radio" name="masteryTitle"><small></small><b></b>
      ${equipped ? "<em>Equipped</em>" : title.unlocked ? tick : lock}`;
    const radio = row.querySelector("input");
    radio.value = title.id;
    const state = equipped ? "equipped" : title.unlocked ? "unlocked" : "locked";
    const requirement = title.unlocked ? "" : `, ${number(title.requiredXp)} category XP required`;
    radio.setAttribute("aria-label", `Level ${title.level}, ${title.name}, ${state}${requirement}`);
    row.querySelector("small").textContent = "LV " + title.level;
    row.querySelector("b").textContent = title.name;
    row.classList.toggle("locked", !title.unlocked);
    return row;
  }

  window.createMasteryTitles = ({ read, equip }) => {
    const get = id => document.getElementById(id);
    const dialog = get("accountDialog");
    const panel = get("accountMastery");
    panel.innerHTML = `
      <summary>${medal} Mastery titles <small id="masteryCount"></small></summary>
      <div id="masteryEditor" hidden>
        <div class="mastery-picker">
          <div id="masteryTopic" aria-hidden="true"></div>
          <select id="masteryCategory" aria-label="Title category"></select>
        </div>
        <div id="masteryProgress"></div>
        <progress aria-hidden="true"></progress>
        <fieldset id="masteryOptions" aria-label="Choose a title to preview"></fieldset>
        <div class="mastery-preview">
          <div>
            <span id="masteryCaption"></span>
            <strong id="masteryAlias"></strong>
            <div id="masteryName"></div>
          </div>
          <button type="button" id="masteryAction" aria-describedby="masteryName masteryPrivacy"></button>
        </div>
        <div id="masteryPrivacy"></div>
      </div>
      <div id="masteryStatus" role="status" aria-atomic="true"></div>
      <button id="masteryRetry" type="button" class="text-button" hidden>Try again</button>`;

    const editor = get("masteryEditor");
    const select = get("masteryCategory");
    const rows = get("masteryOptions");
    const action = get("masteryAction");
    const retry = get("masteryRetry");
    const status = get("masteryStatus");
    let owner, inventory, preview, saving;
    let request = 0;

    function clear() {
      request++;
      inventory = preview = null;
      editor.hidden = retry.hidden = true;
      select.disabled = rows.disabled = false;
      select.replaceChildren();
      rows.replaceChildren();
      action.removeAttribute("aria-disabled");
      action.classList.remove("remove");
      action.disabled = false;
      get("masteryTopic").style.removeProperty("--category-accent");
      panel.querySelector("progress").removeAttribute("value");
      panel.querySelector("progress").removeAttribute("max");
      for (const id of ["masteryCount", "masteryTopic", "masteryProgress", "masteryCaption",
        "masteryAlias", "masteryName", "masteryAction", "masteryPrivacy", "masteryStatus"]) get(id).replaceChildren();
    }

    function close() {
      panel.open = false;
      clear();
    }

    function showPreview(title) {
      preview = title;
      const active = preview === inventory.equipped;
      get("masteryCaption").textContent = active ? "Equipped" : "Preview";
      get("masteryName").textContent = title.name;
      get("masteryAlias").textContent = get("accountPlayerName").textContent;
      get("masteryPrivacy").textContent = !active && inventory.equipped
        ? `Only your equipped title, ${inventory.equipped.name}, appears beside your name in party games.`
        : "Only your equipped title appears beside your name in party games.";
      action.disabled = !title.unlocked;
      action.classList.toggle("remove", active);
      action.textContent = active ? "Remove" : title.unlocked ? "Equip" :
        number(Math.max(0, title.requiredXp - title.currentXp)) + " XP to unlock";
      status.textContent = "";
    }

    function showCategory(id, preferred) {
      const group = inventory.groups.get(id);
      const { categoryName, currentLevel, currentXp } = group[0];
      const next = group.find(title => !title.unlocked);
      const topic = get("masteryTopic");
      topic.textContent = categoryName;
      const card = [...document.querySelectorAll(".home-category-card")].find(c => c.dataset.categoryId === id);
      const symbol = card?.querySelector(".home-category-icon svg");
      if (symbol) topic.prepend(symbol.cloneNode(true));
      topic.style.setProperty("--category-accent", card?.style.getPropertyValue("--category-accent") || "var(--cyan)");
      select.value = id;
      get("masteryProgress").textContent = `LV ${currentLevel} · ${number(currentXp)} XP · ` +
        (next ? `${number(Math.max(0, next.requiredXp - currentXp))} XP to LV ${next.level}` : "All titles earned");
      const bar = panel.querySelector("progress");
      bar.max = next?.requiredXp ?? 1;
      bar.value = next ? currentXp : 1;
      const chosen = preferred || group.find(title => title === inventory.equipped) ||
        group.findLast(title => title.unlocked) || group[0];
      rows.replaceChildren(...group.map(title => option(title, title === inventory.equipped)));
      rows.elements[group.indexOf(chosen)].checked = true;
      showPreview(chosen);
    }

    function render(data, preferredId) {
      inventory = collection(data);
      const { groups, titles, equipped } = inventory;
      const count = items => items.filter(t => t.unlocked).length;
      get("masteryCount").textContent = `${count(data.titles)} / ${titles.size}`;
      select.replaceChildren(...Array.from(groups, ([id, group]) =>
        new Option(`${group[0].categoryName} · ${count(group)}/${group.length}` +
          (equipped?.categoryId === id ? " · Equipped" : ""), id)));
      const preferred = titles.get(preferredId) || equipped;
      const strongest = data.titles.reduce((a, b) => a.currentXp >= b.currentXp ? a : b);
      showCategory((preferred || strongest).categoryId, preferred);
      editor.hidden = false;
    }

    // A write can finish after closing Account. On a quick reopen, wait for
    // that write before reading again. Always discard an old owner's reply.
    async function refresh(id) {
      if (panel.hidden || !panel.open || !dialog.open || select.disabled) return;
      const write = id !== undefined;
      const ticket = ++request;
      const current = () => ticket === request && !panel.hidden && panel.open && dialog.open;
      retry.hidden = true;
      select.disabled = rows.disabled = true;
      action.setAttribute("aria-disabled", "true");
      status.textContent = write ? "Saving title…" : "Loading titles…";
      let reply;
      try {
        if (saving) await saving.catch(() => {});
        if (!current()) return;
        reply = write ? equip(id) : read();
        if (write) saving = reply;
        const { data, error } = await reply;
        if (!current()) return;
        if (error) throw error;
        if (write && data?.equippedId !== id) throw new Error("Unconfirmed selection");
        render(data, preview?.id);
        if (write) status.textContent = id === null ? "Title removed." : `${preview.name} equipped.`;
        else if (panel.scrollIntoView && panel.getBoundingClientRect().bottom > dialog.getBoundingClientRect().bottom) {
          panel.scrollIntoView({ block: panel.offsetHeight > dialog.clientHeight ? "start" : "center", behavior: "instant" });
        }
      } catch (error) {
        if (!current()) return;
        clear();
        if (error?.code === "PT403" && error.message === "Choose one of your unlocked titles") {
          status.textContent = "Choose one of your unlocked titles.";
        } else if (["PT401", "PT403", "PGRST301", "PGRST303"].includes(error?.code)) {
          status.textContent = "Sign in again to see your titles.";
        } else {
          status.textContent = write ? "Couldn’t confirm your change." : "Couldn’t load your titles.";
        }
        retry.textContent = write ? "Check titles" : "Try again";
        retry.hidden = false;
      } finally {
        if (saving === reply) saving = null;
        if (current()) {
          select.disabled = rows.disabled = false;
          action.removeAttribute("aria-disabled");
        }
      }
    }

    // A native toggle event can arrive after the next paint or be coalesced
    // across a fast close and reopen. Clear the old selection before paint.
    new MutationObserver(() => {
      clear();
      if (panel.open) void refresh();
    }).observe(panel, { attributes: true, attributeFilter: ["open"] });
    dialog.addEventListener("close", close);
    window.addEventListener("pagehide", close);
    select.addEventListener("change", () => showCategory(select.value));
    rows.addEventListener("change", event => showPreview(inventory.titles.get(event.target.value)));
    action.addEventListener("click", () => {
      if (preview?.unlocked) void refresh(preview === inventory.equipped ? null : preview.id);
    });
    retry.addEventListener("click", () => refresh());

    return {
      setAvailable(available, userId) {
        if (!available || owner !== userId) {
          close();
          saving = null;
        }
        owner = available ? userId : null;
        panel.hidden = !available;
        if (!editor.hidden) get("masteryAlias").textContent = get("accountPlayerName").textContent;
      }
    };
  };
})();
