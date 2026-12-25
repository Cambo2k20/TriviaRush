(() => {
  "use strict";

  // The server selects an asset. Only this client's own artwork can render.
  const artwork = {
    colour: ["mint", "coral", "violet", "gold"],
    banner: ["midnight", "aurora", "galaxy"],
    plate: ["neon_rush", "arcade"],
    frame: ["bronze", "royal_gold", "starlight"]
  };

  function supports(slot, asset) {
    return typeof slot === "string" && Object.hasOwn(artwork, slot) && artwork[slot].includes(asset);
  }

  function set(node, slot, asset) {
    const attribute = "data-rush-" + slot;
    if (supports(slot, asset)) node.setAttribute(attribute, asset);
    else node.removeAttribute(attribute);
  }

  function apply(row, alias, avatar, styles) {
    set(row, "banner", styles?.banner);
    set(alias, "colour", styles?.colour);
    set(alias, "plate", styles?.plate);
    set(avatar, "frame", styles?.frame);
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

  window.RushCosmetics = Object.freeze({ supports, apply, swatch });
})();
