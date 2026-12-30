import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const chrome = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser = await chromium.launch({
  ...(chrome ? { executablePath: chrome } : { channel: "chrome" }),
  headless: true, args: ["--disable-gpu", "--mute-audio", "--disable-background-networking"]
});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const html = readFileSync("index.html");
  await page.route("**/*", route => {
    const u = new URL(route.request().url());
    if (u.origin !== "https://wallet.test") return route.abort();
    if (u.pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
    if (u.pathname === "/wardrobe.html") return route.fulfill({ contentType: "text/html", body: "<body></body>" });
    return route.fulfill({ contentType: "application/javascript", body: "" });
  });
  await page.goto("https://wallet.test/");
  for (const file of ["wallet-ui.js", "shop.js", "collection-parent.js", "global-player.js"])
    await page.addScriptTag({ path: file });

  const results = await page.evaluate(async () => {
    const byId = id => document.getElementById(id);
    const account = byId("accountDialog");
    const party = byId("partyDialog");
    const collection = window.rushWardrobe;
    let balance = 1000, lost = false, defer;
    const transport = {
      async rpc(name, args) {
        if (name !== "rush_collection") throw Error("Unexpected call");
        if ((args.p_args || args).action === "buy") {
          if (defer) await new Promise(resolve => { defer.release = resolve; });
          else balance -= 100;
          if (lost) throw Error("Reply lost after commit");
        }
        return { data: { balance } };
      }
    };
    window.triviaRushSupabaseClient = transport;
    window.supabase = { createClient: () => transport };
    const rpc = async () => ({ data: { balance, transactions: [], pending: false } });
    const wallet = window.createRushWallet(rpc);
    let refreshes = 0;
    const shop = window.createRushShop({ rpc, refreshWallet() { refreshes++; wallet.refresh(); } });
    const bar = window.createGlobalPlayerIdentity({ rpc, openShop: () => shop.openGlobal() });
    wallet.setAvailable(true);
    shop.setPlayer("one", "Alex");
    bar.setPlayer("one", "Alex", 1);
    const button = shop.lobbyEntry();
    party.append(button);
    const buy = () => collection.request({ action: "buy" }, document.querySelector("dialog iframe").contentWindow);
    const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const check = async () => {
      await settle();
      const coins = byId("walletBalance").querySelector("strong").textContent;
      const expected = balance.toLocaleString("en-GB");
      if (coins !== expected || button.querySelector("strong")?.textContent !== expected ||
          byId("globalPlayerCoins").textContent !== expected) throw Error("Wallet mismatch for " + expected);
      return balance;
    };
    account.show();
    byId("accountWallet").open = true;
    const seen = [await check()];
    byId("walletShop").click();
    await buy();
    seen.push(await check());
    collection.close();
    byId("globalShopButton").click();
    await buy();
    seen.push(await check());
    collection.close();
    party.show();
    button.click();
    lost = true;
    await buy().then(() => { throw Error("Expected lost reply"); }, () => {});
    seen.push(await check());
    collection.close();
    lost = false;
    // A completed call may outlive the frame and even a change of player.
    button.click();
    defer = {};
    const late = buy().then(() => false, () => true);
    shop.setPlayer("two", "Blair");
    bar.setPlayer("two", "Blair", 2);
    const before = refreshes;
    defer.release();
    if (!await late || before !== refreshes) throw Error("Late purchase reached the wrong account");
    return seen;
  });
  assert.deepEqual(results, [1000, 900, 800, 700]);
  assert.deepEqual(errors, []);
  console.log("PASS", "Account, global Shop and Party", "wallet refresh, lost reply and account switch.");
} finally {
  await browser.close();
}
