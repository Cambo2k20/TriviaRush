(() => {
  "use strict";

  // The server selects an asset. Only this client's own artwork can render.
  const artwork = {
    colour: ["mint", "coral", "violet", "gold"],
    banner: ["midnight", "aurora", "galaxy"],
    plate: ["neon_rush", "arcade"],
    frame: ["bronze", "royal_gold", "starlight"]
  };

  artwork.portrait = (window.R6Config?.portraits || []).map(p => p.id);
  for (const item of window.rushArt?.goods || []) (artwork[item.slot] ??= []).push(item.id);
  const demo = (node, slot, id) => window.rushArt?.effect(node, slot, id);

  function supports(slot, asset) {
    return typeof slot === "string" && Object.hasOwn(artwork, slot) && artwork[slot].includes(asset);
  }

  function set(node, slot, asset) {
    const attribute = "data-rush-" + slot;
    if (supports(slot, asset)) {
      node.setAttribute(attribute, asset);
      if (slot === "portrait") node.dataset.portrait = asset;
      window.rushArt?.decorate(node, slot, asset);
    }
    else node.removeAttribute(attribute);
  }

  // Public rows keep the player's identity without drawing a second card.
  function applyRow(alias, avatar, styles) {
    set(alias, "colour", styles?.colour);
    if (styles?.portrait) set(avatar, "portrait", styles.portrait);
    set(avatar, "frame", styles?.frame);
  }

  function applyProfile(row, alias, avatar, styles) {
    applyRow(alias, avatar, styles);
    set(row, "banner", styles?.banner);
    set(alias, "plate", styles?.plate);
  }

  function swatch(slot, asset) {
    const tile = document.createElement("span");
    tile.className = "rush-swatch";
    tile.setAttribute("aria-hidden", "true");
    if (slot === "banner") {
      set(tile, slot, asset);
    } else {
      const sample = document.createElement("span");
      sample.textContent = slot === "frame" ? "R" : slot === "plate" ? "TR" : "Aa";
      if (slot === "frame") sample.className = "rush-sample-avatar";
      if (supports(slot, asset)) set(sample, slot, asset);
      tile.append(sample);
    }
    return tile;
  }

  window.RushCosmetics = Object.freeze({ supports, applyRow, applyProfile, swatch, demo });
})();
