(() => {
  "use strict";

  const achievements = window.TriviaRushAchievements;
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
    const awards = data.achievements ?? [];
    if (!Array.isArray(awards)) throw new Error("Invalid achievements");
    if (awards.length) achievements.addToCollection(titles, awards);
    const equipped = titles.get(data.equippedId);
    if (data.equippedId !== null && !equipped?.unlocked) throw new Error("Invalid selection");
    return { titles, groups, equipped, awards };
  }

  function option(title, equipped, symbol) {
    const row = document.createElement("label");
    row.innerHTML = `<input type="radio" name="masteryTitle"><small></small><b></b>
      ${equipped ? "<em>Equipped</em>" : title.unlocked ? tick : lock}`;
    const radio = row.querySelector("input");
    radio.value = title.id;
    const badge = document.createElement("span");
    badge.dataset.masteryTier = title.level;
    badge.setAttribute("aria-hidden", "true");
    badge.append(symbol.cloneNode());
    radio.after(badge);
    const state = equipped ? "equipped" : title.unlocked ? "unlocked" : "locked";
    const requirement = title.unlocked ? "" : `, ${number(title.requiredXp)} category XP required`;
    radio.setAttribute("aria-label", `Level ${title.level}, ${title.name}, ${state}${requirement}`);
    row.querySelector("small").textContent = "LV " + title.level;
    row.querySelector("b").textContent = title.name;
    row.classList.toggle("locked", !title.unlocked);
    return row;
  }

  window.createMasteryTitles = ({ read, equip, readAll, equipAll, awards, readTracking }) => {
    let combined = !!(achievements && readAll && equipAll);
    const get = id => document.getElementById(id);
    const dialog = get("accountDialog");
    const panel = get("accountMastery");
    panel.innerHTML = `
      <summary>${medal} ${combined ? "Titles &amp; goals" : "Mastery titles"} <small id="masteryCount"></small></summary>
      <div id="masteryEditor" hidden>
        <div id="goalSlot"></div>
        <div id="titleModes" role="group" aria-label="Title type" hidden>
          <button id="masteryTab" type="button">Mastery<small></small></button>
          <button id="achievementTab" type="button">Achievements<small></small></button>
        </div>
        <fieldset id="achievementPicker" hidden></fieldset>
        <div class="mastery-picker">
          <div id="masteryTopic" aria-hidden="true"></div>
          <select id="masteryCategory" aria-label="Title category"></select>
        </div>
        <div id="achievementDescription" hidden></div>
        <div id="masteryProgress"></div>
        <progress aria-hidden="true"></progress>
        <fieldset id="masteryOptions" aria-label="Choose a title to preview"></fieldset>
        <div class="mastery-preview">
          <span id="masteryBadge" aria-hidden="true"></span>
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
    const modes = get("titleModes");
    const masteryTab = get("masteryTab");
    const achievementTab = get("achievementTab");
    const goals = get("goalSlot");
    const description = get("achievementDescription");
    const picker = get("achievementPicker");
    const previewPanel = editor.querySelector(".mastery-preview");
    const bar = editor.querySelector(":scope > progress");
    const retry = get("masteryRetry");
    const status = get("masteryStatus");
    let owner, inventory, preview, saving, rollover;
    let request = 0;

    function clearAchievements() {
      picker.hidden = true;
      picker.replaceChildren();
      previewPanel.querySelector(".achievement-badge")?.remove();
    }

    function clear() {
      request++;
      inventory = preview = null;
      window.clearTimeout(rollover);
      masteryTab.querySelector("small").textContent = achievementTab.querySelector("small").textContent = "";
      editor.hidden = retry.hidden = true;
      select.disabled = rows.disabled = picker.disabled = false;
      select.replaceChildren();
      modes.hidden = description.hidden = true;
      clearAchievements();
      description.replaceChildren();
      goals.replaceChildren();
      rows.hidden = false;
      select.setAttribute("aria-label", "Title category");
      rows.replaceChildren();
      editor.style.removeProperty("--category-accent");
      action.removeAttribute("aria-disabled");
      action.classList.remove("remove");
      action.disabled = false;
      bar.removeAttribute("value");
      bar.removeAttribute("max");
      for (const id of ["masteryCount", "masteryTopic", "masteryProgress", "masteryCaption",
        "masteryBadge", "masteryAlias", "masteryName", "masteryAction", "masteryPrivacy", "masteryStatus"]) get(id).replaceChildren();
    }

    function close() {
      panel.open = false;
      clear();
    }

    function showPreview(title) {
      preview = title;
      const active = preview === inventory.equipped;
      const badge = rows.querySelector("input:checked + [data-mastery-tier]");
      get("masteryBadge").replaceChildren(...(badge ? [badge.cloneNode(true)] : []));
      get("masteryCaption").textContent = active ? "Equipped" : "Preview";
      get("masteryName").textContent = title.name;
      get("masteryAlias").textContent = get("accountPlayerName").textContent;
      get("masteryPrivacy").textContent = !active && inventory.equipped
        ? `Only your equipped title, ${inventory.equipped.name}, appears beside your name in party games.`
        : "Only your equipped title appears beside your name in party games.";
      action.disabled = !title.unlocked;
      action.classList.toggle("remove", active);
      action.textContent = active ? "Remove" : title.unlocked ? "Equip" : title.group ? "Locked" :
        number(Math.max(0, title.requiredXp - title.currentXp)) + " XP to unlock";
      status.textContent = "";
    }

    function showCategory(id, preferred) {
      const group = inventory.groups.get(id);
      const { categoryName, currentLevel, currentXp } = group[0];
      const next = group.find(title => !title.unlocked);
      const topic = get("masteryTopic");
      topic.textContent = categoryName;
      const category = [...get("categorySelect").options].find(item => item.value === id);
      const symbol = document.createElement("span");
      symbol.dataset.categoryIcon = category?.dataset.iconKey || "brain";
      topic.prepend(symbol);
      const accent = category?.dataset.color;
      editor.style.setProperty("--category-accent", /^#[0-9a-f]{6}$/i.test(accent) ? accent : "#7C83FF");
      select.value = id;
      get("masteryProgress").textContent = `Category level ${currentLevel} · ${number(currentXp)} XP · ` +
        (next ? `${number(Math.max(0, next.requiredXp - currentXp))} XP to LV ${next.level} · ${next.name}` : "All titles earned");
      bar.max = next?.requiredXp ?? 1;
      bar.value = next ? currentXp : 1;
      const chosen = preferred || group.find(title => title === inventory.equipped) ||
        group.findLast(title => title.unlocked) || group[0];
      rows.replaceChildren(...group.map(title => option(title, title === inventory.equipped, symbol)));
      rows.elements[group.indexOf(chosen)].checked = true;
      showPreview(chosen);
    }

    const count = items => items.filter(t => t.unlocked).length;

    function showGroup(group) {
      picker.hidden = true;
      picker.replaceChildren();
      const entries = inventory.awards.filter(t => t.group === group);
      const legend = document.createElement("legend");
      const total = document.createElement("small");
      total.textContent = count(entries) + " / " + entries.length + " unlocked";
      legend.append(group, total);
      const grid = document.createElement("div");
      grid.dataset.count = entries.length;
      for (const entry of entries) {
        const trophy = achievements.badge(entry.id);
        if (!trophy) return;
        const row = document.createElement("label");
        const active = entry === inventory.equipped;
        const state = active ? "equipped" : entry.unlocked ? "unlocked" : "locked";
        row.className = state;
        row.title = entry.name;
        row.innerHTML = `<input type="radio" name="achievementTitle">${active ? tick : entry.unlocked ? "" : lock}`;
        const radio = row.querySelector("input");
        radio.value = entry.id;
        radio.setAttribute("aria-label", entry.name + ", " + state);
        radio.setAttribute("aria-describedby", "achievementDescription masteryProgress");
        row.append(trophy);
        grid.append(row);
      }
      picker.append(legend, grid);
      picker.hidden = false;
    }

    function showAchievement(entry) {
      // Keep the focused radio when moving within a group with the arrow keys.
      if (picker.hidden || preview?.group !== entry.group) showGroup(entry.group);
      for (const radio of picker.elements) radio.checked = radio.value === entry.id;
      previewPanel.querySelector(".achievement-badge")?.remove();
      const trophy = achievements.badge(entry.id);
      if (trophy) previewPanel.prepend(trophy);
      select.value = entry.id;
      get("masteryTopic").textContent = entry.name;
      description.textContent = entry.description;
      get("masteryProgress").textContent = entry.group + " · " +
        (entry.unlocked ? "Unlocked" : number(entry.current) + " / " + number(entry.target));
      bar.max = entry.target;
      bar.value = entry.unlocked ? entry.target : entry.current;
      showPreview(entry);
    }

    function chooseMode(showAwards, preferred) {
      const { groups, equipped, awards } = inventory;
      clearAchievements();
      masteryTab.setAttribute("aria-pressed", String(!showAwards));
      achievementTab.setAttribute("aria-pressed", String(showAwards));
      description.hidden = !showAwards;
      rows.hidden = showAwards;
      select.setAttribute("aria-label", showAwards ? "Choose an achievement" : "Title category");
      if (showAwards) {
        const options = new Map();
        for (const entry of awards) {
          if (!options.has(entry.group)) {
            const section = document.createElement("optgroup");
            section.label = entry.group;
            options.set(entry.group, section);
          }
          const label = entry === equipped ? "Equipped" : entry.unlocked ? "Unlocked" :
            entry.current + "/" + entry.target;
          options.get(entry.group).append(new Option(entry.name + " · " + label, entry.id));
        }
        select.replaceChildren(...options.values());
        rows.replaceChildren();
        const nearest = awards.filter(t => !t.unlocked)
          .sort((a, b) => b.current / b.target - a.current / a.target)[0];
        showAchievement(preferred || awards.find(t => t === equipped) || nearest || awards[0]);
        return;
      }
      const strongest = [...groups.values()].map(items => items[0]).reduce((a, b) =>
        a.currentXp >= b.currentXp ? a : b);
      const category = preferred?.categoryId ?? equipped?.categoryId ?? strongest.categoryId;
      select.replaceChildren(...Array.from(groups, ([id, group]) =>
        new Option(`${group[0].categoryName} · ${count(group)}/${group.length}` +
          (equipped?.categoryId === id ? " · Equipped" : ""), id)));
      showCategory(category, preferred);
    }

    function render(data, preferredId) {
      inventory = collection(data);
      const { awards, titles, equipped } = inventory;
      get("masteryCount").textContent = count([...titles.values()]) + " / " + titles.size;
      modes.hidden = !awards.length;
      masteryTab.querySelector("small").textContent = count(data.titles) + " / " + data.titles.length;
      achievementTab.querySelector("small").textContent = count(awards) + " / " + awards.length;
      const summary = achievements?.board(data.goals, true);
      window.clearTimeout(rollover);
      if (summary) {
        summary.open = !!goals.querySelector("[open]");
        // If Account stays open overnight, request a fresh board. Only the
        // server chooses today's rotation, eligibility and credit status.
        rollover = window.setTimeout(() => refresh(), 86401000 - Date.now() % 86400000);
      }
      goals.replaceChildren(...(summary ? [summary] : []));
      const preferred = titles.get(preferredId) || equipped;
      const requested = panel.dataset.collectionTab;
      delete panel.dataset.collectionTab;
      if (requested) chooseMode(requested === "achievements" && !!awards.length);
      else chooseMode(!!preferred?.group, preferred);
      editor.hidden = false;
    }

    async function load(current) {
      if (combined) {
        const reply = await readAll();
        if (!current() || reply?.error?.code !== "PGRST202") return reply;
        // A new client may reach the previous database during rollout.
        combined = false;
      }
      return read();
    }

    async function saveFromResult(id) {
      if (!owner || saving || !combined) return;
      const player = owner;
      const reply = saving = equipAll(id);
      try {
        const result = await reply;
        if (player === owner) return result;
      } finally {
        if (saving === reply) saving = null;
      }
    }

    // A write can finish after closing Account. On a quick reopen, wait for
    // that write before reading again. Always discard an old owner's reply.
    async function refresh(id) {
      if (panel.hidden || !panel.open || !dialog.open || select.disabled) return;
      const write = id !== undefined;
      const initial = editor.hidden;
      const ticket = ++request;
      const current = () => ticket === request && !panel.hidden && panel.open && dialog.open;
      retry.hidden = true;
      select.disabled = rows.disabled = picker.disabled = true;
      action.setAttribute("aria-disabled", "true");
      status.textContent = write ? "Saving title…" : "Loading titles…";
      let reply;
      try {
        if (saving) await saving.catch(() => {});
        if (!current()) return;
        reply = write ? (combined ? equipAll(id) : equip(id)) : load(current);
        if (write) saving = reply;
        const { data, error } = await reply;
        if (!current()) return;
        if (error) throw error;
        if (write && data?.equippedId !== id) throw new Error("Unconfirmed selection");
        render(data, preview?.id);
        if (write) status.textContent = id === null ? "Title removed." : `${preview.name} equipped.`;
        else if (initial && panel.scrollIntoView && panel.getBoundingClientRect().bottom > dialog.getBoundingClientRect().bottom) {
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
          select.disabled = rows.disabled = picker.disabled = false;
          action.removeAttribute("aria-disabled");
        }
      }
    }

    // A native toggle event can arrive after the next paint or be coalesced
    // across a fast close and reopen. Clear the old selection before paint.
    new MutationObserver(() => {
      clear();
      if (panel.open) void refresh();
      else delete panel.dataset.collectionTab;
    }).observe(panel, { attributes: true, attributeFilter: ["open"] });
    dialog.addEventListener("close", close);
    window.addEventListener("pagehide", close);
    masteryTab.addEventListener("click", () => {
      if (!select.disabled) chooseMode(false);
    });
    achievementTab.addEventListener("click", () => {
      if (!select.disabled) chooseMode(true);
    });
    select.addEventListener("change", () => {
      if (rows.hidden) showAchievement(inventory.titles.get(select.value));
      else showCategory(select.value);
    });
    rows.addEventListener("change", event => showPreview(inventory.titles.get(event.target.value)));
    picker.addEventListener("change", event => showAchievement(inventory.titles.get(event.target.value)));
    action.addEventListener("click", () => {
      if (preview?.unlocked) void refresh(preview === inventory.equipped ? null : preview.id);
    });
    retry.addEventListener("click", () => refresh());

    return {
      renderResult(slot, data, source, categories) {
        achievements?.result(slot, data, owner && combined ? saveFromResult : null);
        if (!awards || !slot) return;
        if (categories) achievements.mastered(slot, source, categories);
        const player = owner;
        achievements.review(slot, data, source, player && (data || source) ? async () => {
          const [all, result] = await Promise.all([readAll(), readTracking()]);
          if (owner !== player || all.error) throw Error("Stale awards");
          return { inventory: all.data, tracked: result.data?.track };
        } : null);
      },
      setAvailable(available, userId) {
        if (!available || owner !== userId) {
          close();
          saving = null;
          document.querySelectorAll(".achievement-result").forEach(slot => {
            achievements?.review(slot);
            achievements?.result(slot);
          });
        }
        owner = available ? userId : null;
        // Keep the earlier account picker only for shells without player profiles.
        panel.hidden = !available || !!awards;
        if (!editor.hidden) get("masteryAlias").textContent = get("accountPlayerName").textContent;
      }
    };
  };
})();
