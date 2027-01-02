// Run against the built app with the local browser fixture in web-lobby-layout.mjs.
import assert from "node:assert/strict";
export async function checkCollection(browser, installFixture, origin) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
    locale: "en-GB",
  });
  await installFixture(page);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.stack));
  await page.goto(origin);
  await page.locator("#globalPlayerProfile .rush-player-title").waitFor();
  await page.evaluate(() => {
    const worn = {
      portrait: "portrait_tartan_terror",
      frame: "frame_best_in_show",
      banner: "banner_highland_sunset",
      plate: "neon_rush",
    };
    window.inventory = {
      alias: "River <b>x</b>",
      balance: 645,
      xp: {},
      counts: { portrait_solar_eclipse: 7 },
      owned: [...Object.values(worn), "portrait_sir_waddles", "portrait_dj_capybara"],
      worn,
      spending: true,
      track: "portrait_solar_eclipse",
      discovered: [],
      offers: {
        answer_effect_tartan_stamp: 25,
        entrance_off_the_lead: 50,
        banner_midnight_frequency: 75,
        mint: 200,
      },
    };
    window.calls = [];
    window.collectionRpc = async (args) => {
      const data = window.inventory;
      if (args.action) window.calls.push(args);
      if (args.action === "buy") {
        if (window.fail === "price") {
          data.offers.mint = 210;
          return { error: { code: "PT409" } };
        }
        if (
          !data.spending ||
          data.balance < args.total ||
          args.items.some(
            (id) => data.owned.includes(id) || !data.offers[id] || data.offers[id] !== args.prices?.[id],
          ) ||
          args.total !== args.items.reduce((n, id) => n + data.offers[id], 0)
        )
          return { error: { code: "PT409" } };
        data.balance -= args.total;
        data.owned.push(...args.items);
        if (window.fail === "lost") throw Error("Lost response");
      }
      if (args.action === "equip") {
        if (window.fail === "equip" || Object.values(args.changes).some((id) => id && !data.owned.includes(id)))
          return { error: { code: "PT403" } };
        Object.assign(data.worn, args.changes);
      }
      if (args.action === "track") data.track = args.item;
      return { data: structuredClone(data), error: null };
    };
  });
  const frame = page.frameLocator("#rushCollection iframe");
  const at = (key) => frame.locator('button[data-act="' + key + '"]:visible').last();
  const press = async (key) => at(key).click();
  const open = async () => {
    await page.locator("#globalShopButton").click();
    await frame.locator(".quickEditor,.curated").first().waitFor();
  };
  const state = () => page.evaluate(() => structuredClone(window.inventory));
  const shot = async (key) => {
    if (process.env.COLLECTION_SCREENSHOTS)
      await page.screenshot({
        path: process.env.COLLECTION_SCREENSHOTS + "/" + key + ".png",
        animations: "disabled",
      });
  };
  try {
    await open();
    assert.equal(await frame.locator(".fittingRoom .previewName").innerText(), "River <b>x</b>");
    await press("back");
    await page.evaluate(() => {
      window.inventory.alias = "River";
    });
    await open();
    assert.equal(await frame.locator(".fittingRoom .previewName").innerText(), "River");
    for (const [width, height] of [
      [1440, 900],
      [1024, 576],
      [320, 640],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await frame.locator(".quickKey").first().waitFor();
      await frame.locator("body").evaluate(() => document.fonts.ready);
      assert.equal(await frame.locator(".quickKey").count(), 9);
      if (width === 320) {
        const player = await frame.locator(".heroStrip").boundingBox();
        const level = await frame.locator(".xpBlock").boundingBox();
        assert.ok(level.y >= player.y + player.height, "Keep level and XP below the smallest profiles");
      }
      assert.ok(await frame.locator("body").evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot("look-" + width);
    }
    await press("slot:banner");
    await press("choose:banner_midnight_frequency");
    await press("compare");
    assert.equal(await page.evaluate(() => window.calls.length), 0);
    await press("discard");
    await press("tab:discover");
    await shot("discover");
    await press("visit:portrait_tartan_terror");
    const setTiles = frame.locator(".spotlightOpen .namedParts .partCell");
    assert.equal(await setTiles.count(), 4);
    const positions = await setTiles.evaluateAll((tiles) => tiles.map((tile) => tile.offsetTop));
    assert.equal(new Set(positions).size, 1, "All four matching pieces fit in a single row on phones");
    await shot("character");
    await press("previous");
    await press("finishPick:portrait_tartan_terror");
    await press("include:answer_effect_tartan_stamp");
    await shot("checkout");
    await press("pay:store");
    await frame.locator(".received").waitFor();
    assert.equal((await state()).balance, 595);
    assert.equal((await state()).worn.entrance, undefined);
    await press("finishPay");
    await press("finishPick:portrait_tartan_terror");
    await page.evaluate(() => (window.fail = "equip"));
    await press("pay:equip");
    await frame.locator(".revealEnd .payAlert").waitFor();
    assert.equal(await frame.locator(".setCell.acquired").count(), 1);
    assert.equal((await state()).balance, 570);
    await page.evaluate(() => (window.fail = null));
    await press("applyPaid");
    await at("clip:entrance").waitFor();
    await shot("complete");
    await press("clip:entrance");
    await press("clip:answer_effect");
    await press("finishPay");
    assert.equal((await state()).worn.answer_effect, "answer_effect_tartan_stamp");
    assert.equal(await page.evaluate(() => window.calls.filter((x) => x.action === "buy").length), 2);
    await press("tab:look");
    await press("tab:discover");
    assert.match(await frame.locator(".spotlightBox").innerText(), /DJ Capybara/);
    await press("visit:portrait_solar_eclipse");
    await press("track:portrait_solar_eclipse");
    await frame.locator('[data-act="track:portrait_solar_eclipse"][aria-pressed=false]').waitFor();
    assert.equal((await state()).track, null);
    await press("previous");
    await press("browse:items");
    assert.equal(await frame.locator(".marketItem").count(), 61);
    await shot("items");
    await press("inspectDiscovery:mint");
    await press("buyOne:mint");
    await page.evaluate(() => (window.fail = "price"));
    await press("pay:store");
    await frame.getByText("Check your collection", { exact: true }).waitFor();
    await press("close");
    assert.match(await at("buyOne:mint").innerText(), /210/);
    await page.evaluate(() => (window.fail = "lost"));
    await press("buyOne:mint");
    await press("pay:store");
    await frame.getByText("Check your collection", { exact: true }).waitFor();
    await press("close");
    assert.equal((await state()).balance, 360);
    assert.equal(await at("buyOne:mint").count(), 0);
    assert.equal(await page.evaluate(() => window.calls.filter((x) => x.action === "buy").length), 4);
    await press("back");
    await page.evaluate(() => {
      window.fail = null;
      window.inventory.spending = false;
    });
    await open();
    await press("tab:discover");
    await press("browse:items");
    await press("inspectDiscovery:banner_midnight_frequency");
    assert.equal(await at("buyOne:banner_midnight_frequency").count(), 0);
    await press("back");
    await page.evaluate(() =>
      Object.assign(window.inventory, { alias: "Hazel", worn: {}, track: null, owned: [], balance: 0 }),
    );
    await open();
    await at("playGoal:portrait_sir_waddles").waitFor();
    await shot("first");
    await press("playGoal:portrait_sir_waddles");
    await page.locator("#rushCollection").waitFor({ state: "detached" });
    assert.equal(await page.locator("#startButton").isVisible(), true);
    await page.evaluate(() =>
      Object.assign(window.inventory, { owned: ["portrait_sir_waddles"], discovered: ["portrait_sir_waddles"] }),
    );
    await open();
    await frame.locator(".earnedReward").waitFor();
    await press("wearGoal:portrait_sir_waddles");
    await frame.locator(".goalResult[open]").waitFor({ state: "detached" });
    assert.equal((await state()).worn.portrait, "portrait_sir_waddles");
    assert.deepEqual(errors, []);
    console.log(
      "PASS Collection navigation, partial purchase, equip retry, prices, lost replies, paused spending and unlocks",
    );
  } catch (err) {
    console.error(
      errors.slice(0, 2),
      await frame
        .locator("body")
        .innerText({ timeout: 750 })
        .catch(() => "Collection closed"),
    );
    throw err;
  } finally {
    await page.close();
  }
}
