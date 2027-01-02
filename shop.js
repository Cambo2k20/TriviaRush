(() => {
  "use strict";

  const slots = new Map([
    ["colour", ["Name colour", "Name colours"]],
    ["banner", ["Profile banner", "Profile banners"]],
    ["plate", ["Nameplate", "Nameplates"]],
    ["frame", ["Avatar frame", "Avatar frames"]]
  ]);
  const coins = n => n.toLocaleString("en-GB");
  const validAmount = n => Number.isSafeInteger(n) && n >= 0;
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const mark = () => document.querySelector("#accountWallet summary svg").cloneNode(true);
  const authError = error => ["PT401", "PT403", "PGRST301", "PGRST303"].includes(error?.code);

  // A newer server can add art before an older client has it. Never offer
  // an unknown preview for purchase. The roster also validates each slot.
  function catalogue(data) {
    if (!validAmount(data?.balance) || typeof data.spending !== "boolean" ||
        !Array.isArray(data.items) || !data.equipped || typeof data.equipped !== "object") {
      throw new Error("Invalid shop");
    }
    const items = data.items.filter(item => slots.has(item?.slot) &&
      typeof item.name === "string" && typeof item.id === "string" &&
      validAmount(item.price) && item.price > 0 && typeof item.owned === "boolean" &&
      (item.owned || item.available === true) && window.RushCosmetics?.supports(item.slot, item.asset));
    return { ...data, items };
  }

  window.createRushShop = ({ rpc, refreshWallet }) => {
    const account = document.getElementById("walletShop");
    const dialog = element("dialog", "rush-shop");
    dialog.id = "shopDialog";
    dialog.setAttribute("aria-labelledby", "shopTitle");
    dialog.innerHTML = `
      <header class="shop-head">
        <h2 id="shopTitle">Rush <span>Shop</span></h2>
        <span class="shop-funds" hidden><strong id="shopBalance"></strong></span>
        <button type="button" id="shopClose" aria-label="Close shop" autofocus>×</button>
      </header>
      <div class="shop-body" hidden>
        <div class="shop-tabs" role="group" aria-label="Browse cosmetics">
          <button type="button" id="shopBrowse">Shop</button>
          <button type="button" id="shopOwned">Collection <span></span></button>
        </div>
        <div class="shop-preview">
          <h3>Lobby preview</h3>
          <div id="shopLook"></div>
        </div>
        <div id="shopItems" role="region" aria-label="Cosmetics"></div>
      </div>
      <div class="shop-footer">
        <div class="shop-summary">
          <strong id="shopSelection"></strong>
          <span id="shopStatus" role="status" aria-atomic="true"></span>
        </div>
        <div class="shop-actions">
          <button type="button" id="shopConfirm" hidden></button>
          <button type="button" id="shopCancel" hidden>Cancel</button>
          <button type="button" id="shopAction" hidden></button>
        </div>
      </div>`;
    document.body.append(dialog);
    const byId = id => dialog.querySelector("#shop" + id);
    const body = dialog.querySelector(".shop-body");
    const browse = byId("Browse"), owned = byId("Owned"), list = byId("Items");
    const action = byId("Action"), confirm = byId("Confirm"), cancel = byId("Cancel");
    const balance = byId("Balance"), status = byId("Status"), look = byId("Look");
    const selection = byId("Selection");
    balance.before(mark());
    let player, alias, session, lobby, entryRequest = 0;

    function current(s) {
      return session === s && dialog.open && s.parent.open && player === s.player;
    }
    function clearDetails() {
      body.hidden = balance.parentElement.hidden = true;
      balance.parentElement.removeAttribute("aria-label");
      list.replaceChildren();
      look.replaceChildren();
      balance.textContent = selection.textContent = status.textContent = "";
      owned.querySelector("span").textContent = "";
      buttons();
    }
    function close() {
      window.rushWardrobe?.close();
      session = null;
      if (dialog.open) dialog.close();
      clearDetails();
    }
    function buttons(label, disabled = false) {
      action.hidden = !label;
      action.disabled = disabled;
      action.textContent = label || "";
      confirm.hidden = cancel.hidden = true;
      confirm.textContent = "";
    }
    function updateEntry(value) {
      if (!lobby) return;
      lobby.replaceChildren(mark(), "Collection");
      if (validAmount(value)) lobby.append(element("strong", "", coins(value)));
      lobby.setAttribute("aria-label", validAmount(value) ? "Collection, " + coins(value) + " Rush Coins" : "Collection");
    }
    async function refreshEntry() {
      const button = lobby;
      if (!button) return;
      const ticket = ++entryRequest;
      try {
        const { data, error } = await rpc("get_my_shop");
        if (lobby === button && !session && ticket === entryRequest) updateEntry(error ? null : data?.balance);
      } catch {
        if (lobby === button && !session && ticket === entryRequest) updateEntry(null);
      }
    }
    function open(parent) {
      if (player && parent?.open && window.rushWardrobe && document.documentElement.dataset.discordLayout !== "pip") {
        const owner = player;
        window.rushWardrobe.open(parent, () => {
          if (player !== owner) return;
          refreshWallet();
          void refreshEntry();
        });
        return;
      }
      if (!player || !parent?.open || dialog.open || document.documentElement.dataset.discordLayout === "pip") return;
      entryRequest++;
      const s = session = { parent, player, collection: false };
      dialog.showModal();
      void read(s);
    }

    function preview(s) {
      const item = s.selected;
      const style = { ...s.data.equipped, [item.slot]: item.asset };
      const avatar = element("span", "shop-avatar", [...alias.replace(/^@/, "")].slice(0, 2).join("").toUpperCase());
      avatar.setAttribute("aria-hidden", "true");
      const name = element("strong", "shop-alias", alias);
      const row = element("div", "shop-row");
      row.append(avatar, name);
      window.RushCosmetics?.applyProfile(row, name, avatar, style);
      look.replaceChildren(row);
    }
    function equipped(s, item) {
      return (s.data.equipped[item.slot] ?? null) === item.asset;
    }
    function choose(s, item, message) {
      s.selected = item;
      s.confirming = false;
      for (const button of list.querySelectorAll("button")) {
        button.setAttribute("aria-pressed", button.dataset.id === item.id);
      }
      preview(s);
      selection.textContent = item.name + " · " + slots.get(item.slot)[0];
      const short = item.price - s.data.balance;
      if (item.owned) {
        const active = equipped(s, item);
        status.textContent = active ? "Showing in the lobby" : "Free to change";
        buttons(active ? "Equipped" : item.asset ? "Equip now" : "Use default", active);
      } else if (!s.data.spending) {
        status.textContent = "Purchases paused. You can still preview styles.";
        buttons("Refresh");
      } else if (short > 0) {
        status.textContent = "Earn " + coins(short) + " more Rush Coins";
        buttons("Need " + coins(item.price), true);
      } else {
        status.textContent = "Yours to keep";
        buttons("Buy · " + coins(item.price));
      }
      if (message) status.textContent = message;
    }

    function render(s, message) {
      s.busy = false;
      s.request = null;
      const { items, balance: total } = s.data;
      balance.textContent = coins(total);
      balance.parentElement.setAttribute("aria-label", coins(total) + " Rush Coins");
      balance.parentElement.hidden = body.hidden = false;
      updateEntry(total);
      browse.setAttribute("aria-pressed", !s.collection);
      owned.setAttribute("aria-pressed", s.collection);
      owned.querySelector("span").textContent = items.filter(i => i.owned).length;
      const scroll = list.scrollTop;
      list.replaceChildren();
      const options = [];
      for (const [slot, labels] of slots) {
        const group = items.filter(i => i.slot === slot && (s.collection ? i.owned : i.available));
        if (s.collection) group.unshift({
          name: "Default", slot, id: "default_" + slot, asset: null, price: 0, owned: true
        });
        if (!group.length) continue;
        list.append(element("h3", "", labels[1]));
        for (const item of group) {
          options.push(item);
          const button = element("button", "shop-tile");
          button.type = "button";
          button.dataset.id = item.id;
          const label = element("span", "shop-label", item.name);
          const detail = element("small", item.owned ? "shop-mine" : "shop-price",
            equipped(s, item) ? "Equipped" : item.owned ? (item.asset ? "Owned" : "Free") : coins(item.price));
          if (!item.owned) detail.prepend(mark());
          label.append(detail);
          const swatch = item.asset ? window.RushCosmetics.swatch(slot, item.asset) : element("span", "shop-default", "↺");
          swatch.setAttribute("aria-hidden", "true");
          button.append(swatch, label);
          button.setAttribute("aria-label", [item.name, labels[0], detail.textContent + (item.owned ? "" : " coins")].join(", "));
          button.addEventListener("click", () => { if (current(s) && !s.busy) choose(s, item); });
          list.append(button);
        }
      }
      list.scrollTop = scroll;
      const item = options.find(i => i.id === s.selected?.id) ??
        options.find(i => s.collection ? i.asset : !i.owned) ?? options[0];
      if (item) {
        choose(s, item, message);
        // A keyboard action can remove the focused confirmation or submit
        // control. Return to the same item, without stealing focus on open.
        if (message && !dialog.contains(document.activeElement)) {
          const target = action.disabled ? list.querySelector('[aria-pressed="true"]') : action;
          target?.focus({ preventScroll: true });
        }
      } else {
        s.selected = null;
        look.replaceChildren();
        selection.textContent = "No items available";
        status.textContent = "Try your collection.";
        buttons("Refresh");
      }
    }
    function busy(s, message) {
      s.busy = true;
      s.confirming = false;
      body.inert = true;
      buttons();
      status.textContent = message;
    }
    function failed(s, error) {
      s.busy = false;
      s.data = null;
      s.selected = null;
      clearDetails();
      updateEntry(null);
      status.textContent = authError(error) ? "Sign in again to use the shop." : "Couldn’t refresh your collection.";
      buttons("Try again");
    }
    async function read(s, message) {
      busy(s, "Checking your collection…");
      try {
        const { data, error } = await rpc("get_my_shop");
        if (!current(s)) return;
        if (error) throw error;
        s.data = catalogue(data);
        body.inert = false;
        render(s, message);
      } catch (error) {
        if (current(s)) failed(s, error);
      }
    }
    async function buy(s) {
      const item = s.selected;
      // Keep the exact quote and request ID on an uncertain result. Never
      // subtract locally or turn a lost response into another purchase.
      s.request ??= { p_item_id: item.id, p_price: item.price, p_request_id: crypto.randomUUID() };
      busy(s, "Checking purchase…");
      try {
        const { data, error } = await rpc("buy_shop_item", s.request);
        if (player === s.player) refreshWallet();
        if (!current(s)) {
          if (s.player === player) void refreshEntry();
          return;
        }
        if (error) throw error;
        if (!data?.receipt_id || data.item_id !== item.id || data.price !== item.price) throw new Error("Unconfirmed");
        s.request = null;
        await read(s, item.name + " purchased · " + coins(item.price) + " coins");
      } catch (error) {
        if (!current(s)) return;
        if (authError(error)) {
          s.request = null;
          failed(s, error);
        } else if (["PT400", "PT409"].includes(error?.code)) {
          s.request = null;
          const messages = new Map([
            ["Price changed", "Price changed. Check the new price before buying."],
            ["Already owned", "Already in your collection."],
            ["Item unavailable", "That item is no longer for sale."],
            ["Insufficient Rush Coins", "Your balance changed. Check it before buying."],
            ["Spending paused", "Purchases are paused."]
          ]);
          await read(s, messages.get(error.message) || "Purchase declined. Check your collection.");
        } else {
          s.busy = false;
          status.textContent = "Purchase unconfirmed. Retry the same request safely.";
          buttons("Retry purchase");
        }
      }
    }
    async function equip(s) {
      const item = s.selected;
      busy(s, "Saving your look…");
      try {
        const { data, error } = await rpc("equip_shop_item", { p_slot: item.slot, p_item_id: item.asset ? item.id : null });
        if (!current(s)) return;
        if (error) throw error;
        s.data = catalogue(data);
        body.inert = false;
        render(s, item.asset ? item.name + " equipped" : "Default restored");
      } catch (error) {
        if (current(s)) failed(s, error);
      }
    }

    for (const tab of [browse, owned]) tab.addEventListener("click", () => {
      const s = session;
      if (!s || s.busy || s.request || s.collection === (tab === owned)) return;
      s.collection = tab === owned;
      list.scrollTop = 0;
      render(s);
    });
    action.addEventListener("click", () => {
      const s = session;
      if (!s || !current(s) || s.busy || action.disabled || action.hidden) return;
      if (s.request) return void buy(s);
      if (body.hidden || !s.selected) return void read(s);
      const item = s.selected;
      if (item.owned) return void equip(s);
      if (!s.data.spending) return void read(s);
      if (s.data.balance < item.price) return;
      s.confirming = true;
      buttons();
      selection.textContent = "Buy " + item.name + " for " + coins(item.price) + " Rush Coins?";
      status.textContent = coins(s.data.balance - item.price) + " coins left after purchase";
      confirm.hidden = cancel.hidden = false;
      confirm.textContent = "Confirm · " + coins(item.price);
      cancel.focus({ preventScroll: true });
    });
    cancel.addEventListener("click", () => {
      if (!session?.confirming) return;
      choose(session, session.selected);
      action.focus({ preventScroll: true });
    });
    confirm.addEventListener("click", () => {
      const s = session;
      if (s?.confirming && current(s) && !s.busy) void buy(s);
    });
    dialog.addEventListener("cancel", e => {
      if (session?.confirming) { e.preventDefault(); cancel.click(); }
    });
    dialog.addEventListener("close", () => { if (!dialog.open) close(); });
    byId("Close").addEventListener("click", close);
    account.addEventListener("click", () => open(account.closest("dialog")));
    document.getElementById("accountDialog").addEventListener("close", () => {
      if (session?.parent.id === "accountDialog" || window.rushWardrobe?.parent()?.id === "accountDialog") close();
    });
    window.addEventListener("pagehide", close);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return;
      const s = session;
      if (!s) void refreshEntry();
      else if (current(s) && !s.busy && !s.request && !s.confirming) void read(s);
    });
    new MutationObserver(() => {
      if ((dialog.open || window.rushWardrobe?.isOpen()) && document.documentElement.dataset.discordLayout === "pip") close();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-discord-layout"] });

    function endLobby() {
      if (window.rushWardrobe?.parent()?.id === "partyDialog") window.rushWardrobe.close();
      if (session?.parent.id === "partyDialog") close();
      lobby?.remove();
      lobby = null;
    }
    const shortcuts = window.createSoloChampions?.(rpc, openGlobal);
    function openGlobal(championTarget) {
      const lobbyPage = document.querySelector("#partyDialog.party-page[open][data-phase=lobby]");
      if (lobbyPage && !championTarget) return open(lobbyPage);
      const owner = player;
      const allowed = () => !!owner && player === owner &&
        document.documentElement.dataset.discordLayout !== "pip" &&
        !document.querySelector("#gameScreen.active,#countdownScreen.active,#duelGameScreen.active,#duelWaitingScreen.active,#partyDialog[open],#dailyServerDialog[open]");
      if (allowed()) window.rushWardrobe?.open(null, () => {
        if (player !== owner) return;
        refreshWallet();
        void refreshEntry();
      }, championTarget ? "champions" : "look", allowed, null, championTarget);
    }
    return {
      setPlayer(id, name) {
        if (!id || player !== id) {
          close();
          endLobby();
        }
        player = id;
        shortcuts?.setPlayer(id);
        alias = name || "Player";
        account.hidden = !id;
      },
      openGlobal: () => openGlobal(),
      closeGlobal() { window.rushWardrobe?.closeGlobal(); },
      lobbyEntry() {
        if (!player) return null;
        if (!lobby) {
          lobby = element("button", "shop-entry");
          lobby.type = "button";
          lobby.setAttribute("aria-haspopup", "dialog");
          lobby.addEventListener("click", () => open(document.getElementById("partyDialog")));
          updateEntry(null);
          void refreshEntry();
        }
        lobby.disabled = false;
        return lobby;
      },
      endLobby
    };
  };
})();
