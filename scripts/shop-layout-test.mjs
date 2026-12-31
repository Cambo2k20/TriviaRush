import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";

// Load the real shop, lobby, CSS and controls, with no remote SDK, API or player data.
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({ locale: "en-GB", reducedMotion: "reduce" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/art/scottish.webp") return route.fulfill({ path: "art/scottish.webp" });
    if (pathname === "/") return route.fulfill({ contentType: "text/html", body: readFileSync("index.html") });
    if (/^\/(?:[\w-]+\.css|vendor\/fonts\/[\w-]+\.woff2|icons\/[\w-]+\.png|(?:collection-art|r6-config|shop|cosmetics|wallet-ui|party-(?:rush|social|competition)|server-membership|the-climb)\.js)$/.test(pathname)) {
      return route.fulfill({ path: pathname.slice(1) });
    }
    return route.fulfill({ contentType: "application/javascript", body: "" });
  });
  await page.goto("https://example.test/");
  await page.evaluate(() => {
    document.body.classList.add("trivia-shell-ready");
    document.body.dataset.activeScreen = "startScreen";
    document.documentElement.dataset.discordHost = "activity";
    document.documentElement.dataset.discordLayout = "focused";
    const prices = {
      colour: { mint: 200, coral: 200, violet: 250, gold: 300 },
      banner: { midnight: 400, aurora: 550, galaxy: 800 },
      plate: { neon_rush: 500, arcade: 650 },
      frame: { bronze: 500, royal_gold: 750, starlight: 1000 }
    };
    const items = Object.entries(prices).flatMap(([slot, group]) => Object.entries(group).map(([id, price]) => ({
      id, slot, price, name: id.split("_").map(w => w[0].toUpperCase() + w.slice(1)).join(" "),
      asset: id, owned: ["aurora","royal_gold","arcade"].includes(id), available: true
    })));
    const equipped = { banner: "aurora", frame: "royal_gold", plate: "arcade" };
    const data = { items, equipped, spending: true, balance: 205 };
    const shop = window.createRushShop({ rpc: async () => ({ data }), refreshWallet() {} });
    shop.setPlayer("test", "Alex");
    const sdk = { guildId: "test", instanceId: "layout", commands: { openInviteDialog() {} } };
    const players = ["Alex","Maya","Casey","Nico","Sam","River"].map((name, i) => ({
      name, seat: i + 1, ready: true, level: i + 5, online: true, friend: i ? "none" : null,
      title: i === 1 ? "Protector of the Realm" : "Jedi Master",
      cosmetics: i ? { colour: "violet", banner: "galaxy", frame: "starlight", plate: "neon_rush" } : {
        ...equipped, portrait: "portrait_tartan_terror", frame: "frame_best_in_show", banner: "banner_highland_sunset"
      }
    }));
    const game = window.createPartyRush({
      shop, getContext: () => ({ user: { id: "test" }, sdk }),
      competition: async () => ({data:{}}),
      request: async ({p_action}) => {
        if (p_action === "v2:mode") window.voted = true;
        const phase = window.startGame ? "question" : "lobby";
        return { data: {
          phase, step: phase, players, me: 1, host: 1, number: 1, mode: "rush", picker: 1,
          votes: window.newVote ? [5,1] : [4,2], vote: window.voted ? 1 : 0, best_of_three: true,
          category: "Geography", server_now: new Date().toISOString(),
          question: { prompt: "Which river flows through Rome?", options: ["Tiber","Seine","Thames"], difficulty: "easy" }
        }};
      }
    });
    game.open();
  });
  const at = selector => page.locator(selector);
  await at(".shop-entry strong").waitFor();
  await page.evaluate(() => document.fonts.ready);
  const shot = async name => {
    if (process.env.SHOP_SCREENSHOTS) await page.screenshot({path: process.env.SHOP_SCREENSHOTS + "/" + name + ".png"});
  };
  const hit = async selector => {
    // A resized Activity can keep its previous dynamic viewport for a few
    // frames. Wait for the actual control to fit and receive a tap, without
    // scrolling it into view or relying on a fixed delay.
    await page.waitForFunction(target => {
      const node = document.querySelector(target);
      if (!node) return false;
      const box = node.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && box.top >= 0 && box.bottom <= innerHeight &&
        box.left >= 0 && box.right <= innerWidth &&
        node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }, selector).catch(() => assert.fail(selector + " covered at " + JSON.stringify(page.viewportSize())));
  };
  const checkStyle = async selector => {
    const names = at(selector + " [data-rush-plate]");
    assert.ok(await names.count(), selector);
    assert.ok(await names.evaluateAll(nodes => nodes.every(name => {
      const css = getComputedStyle(name);
      const accent = getComputedStyle(name, "::before");
      return css.backgroundImage === "none" && css.boxShadow === "none" && css.transform === "none"
        && css.borderTopStyle === "none" && accent.width === "3px" && accent.backgroundImage.startsWith("linear-gradient(")
        && getComputedStyle(name, "::after").content === "none";
    })), selector + " keeps the accent off the name");
  };
  assert.equal(await at(".party-row[data-rush-banner], .party-row [data-rush-plate]").count(), 0);
  assert.equal(await at(".party-row [data-rush-colour=violet]").count(), 5);
  assert.equal(await at(".party-row [data-rush-frame]").count(), 6);
  await at('[data-party="mode"][data-pick="1"]').click();
  await page.waitForFunction(() => window.voted);
  await at(".shop-entry").focus();
  await page.evaluate(() => {
    window.oldStage = document.querySelector(".pr-meta");
    window.newVote = true;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForFunction(() => !window.oldStage.isConnected);
  assert.ok(await at(".shop-entry").evaluate(node => node === document.activeElement));
  for (const [width,height] of [[1280,800],[1024,576],[844,390],[390,844],[390,704],[320,640]]) {
    await page.setViewportSize({width,height});
    await hit(".shop-entry");
    await hit('[data-party="start"]');
    const seat = at(".party-row.self");
    assert.ok(await seat.evaluate(row => {
      const badge = row.querySelector(".brass").getBoundingClientRect();
      const alias = row.querySelector(".pr-row-copy strong");
      const label = row.querySelector(".pr-inspect");
      const visible = label?.offsetWidth && getComputedStyle(label, "::after").content !== "none";
      return getComputedStyle(row).backgroundImage === "none" && badge.width >= 10
        && (visible ? badge.left > label.getBoundingClientRect().right - parseFloat(getComputedStyle(label, "::after").right)
          : badge.right < alias.getBoundingClientRect().left);
    }), "plain row and frame badge at " + width);
    await shot("lobby-" + width);
    await at(".shop-entry").focus();
    await page.keyboard.press("Enter");
    await at("#shopItems .shop-tile").first().waitFor();
    assert.equal(await at(".rush-swatch").count(), 12);
    await checkStyle("#shopLook");
    await shot("browse-" + width);
    for (const selector of ["#shopDialog", "#shopItems"]) {
      assert.ok(await at(selector).evaluate(node => node.scrollWidth <= node.clientWidth), selector + " overflow " + width);
    }
    await hit("#shopClose");
    await hit("#shopAction");
    await at("#shopAction").click();
    await hit("#shopConfirm");
    await hit("#shopCancel");
    await shot("confirm-" + width);
    await page.keyboard.press("Escape");
    assert.ok(await at("#shopAction").isVisible());
    await at('[data-id="starlight"]').click();
    await hit('[data-id="starlight"]');
    assert.equal(await at("#shopLook [data-rush-frame]").getAttribute("data-rush-frame"), "starlight");
    assert.ok(await at("#shopAction").isDisabled());
    await shot("frame-" + width);
    await at("#shopOwned").click();
    assert.equal(await at(".shop-tile").count(), 7);
    await at('[data-id="default_plate"]').click();
    assert.equal(await at("#shopLook [data-rush-plate]").count(), 0);
    await shot("collection-" + width);
    await at("#shopClose").click();
    assert.ok(await at(".shop-entry").evaluate(node => document.activeElement === node));
  }
  await at(".shop-entry").click();
  await page.evaluate(() => { document.documentElement.dataset.discordLayout = "pip"; });
  await at("#shopDialog").waitFor({ state: "hidden" });
  await page.evaluate(() => { document.documentElement.dataset.discordLayout = "focused"; });
  await at(".shop-entry").click();
  await at("#shopAction").click();
  await page.evaluate(() => { window.startGame = true; });
  await at("#shopDialog").waitFor({ state: "hidden" });
  assert.equal(await at(".shop-entry, #partyPlayers [data-rush-banner], #shopItems button").count(), 0);
  assert.equal(await at(".pr-option").count(), 3);
  assert.deepEqual(errors, []);
  console.log("PASS shop previews, six-player lobby, keyboard, six viewports, PiP and auto-close at game start");
} finally {
  await browser.close();
}
