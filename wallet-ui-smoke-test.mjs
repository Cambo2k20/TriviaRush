import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { JSDOM } from "jsdom";

const html = readFileSync("index.html", "utf8");
const { window: w } = new JSDOM(html, {
  url: "https://example.test/", runScripts: "outside-only", pretendToBeVisual: true
});
const get = id => w.document.getElementById(id);
const panel = get("accountWallet");
const status = get("walletStatus");
const balance = get("walletBalance");
const refresh = get("walletRefresh");
const empty = { balance: 0, pending: false, transactions: [] };
const player = id => ({ id, email: id + "@example.test", is_anonymous: false });
const ok = data => ({ data, error: null });
const requests = [];
let authChanged;
w.scrollTo = () => {};
w.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
w.HTMLDialogElement.prototype.close ??= function () {
  this.open = false;
  this.dispatchEvent(new w.Event("close"));
};
w.TRIVIA_RUSH_CONFIG = { supabaseUrl: "https://example.test", supabasePublishableKey: "test" };
w.supabase = { createClient: () => ({
  auth: {
    getSession: async () => ok({ session: { user: player("first") } }),
    onAuthStateChange(fn) { authChanged = fn; return ok({ subscription: {} }); }
  },
  from: () => ({
    select() { return this; },
    eq(field, id) { this.id = id; return this; },
    async maybeSingle() { return ok({ id: this.id, display_name: this.id, account_number: 1 }); }
  }),
  async rpc(name, params) {
    if (name === "get_my_wallet") return new Promise(resolve => requests.push({ resolve, params }));
    if (name === "get_question_categories") return ok([{ category_id: "science", label: "Science", question_count: 100 }]);
    if (name === "get_game_recovery") return ok({});
    return ok([]);
  }
}) };

async function until(predicate) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return;
    await wait(5);
  }
  assert.fail("Timed out waiting for wallet state");
}

try {
  for (const script of ["wallet-ui.js", "app.js"]) w.eval(readFileSync(script, "utf8"));
  await until(() => !panel.hidden);
  get("accountButton").click();
  assert.equal(requests.length, 0, "Account does not automatically fetch private history");
  panel.querySelector("summary").click();
  await until(() => requests.length === 1);
  assert.equal(requests[0].params, undefined, "The server selects the owner");
  assert.ok(refresh.disabled && balance.hidden);
  requests[0].resolve(ok(empty));
  await until(() => !balance.hidden);
  assert.equal(balance.querySelector("strong").textContent, "0");
  assert.match(status.textContent, /No transactions/);

  refresh.click();
  refresh.click();
  assert.equal(requests.length, 2);
  requests[1].resolve(ok({
    balance: 1200, pending: true,
    transactions: [
      { id: "a", reason: "party_finish", amount: 25, created_at: "2026-12-25T01:30:00Z" },
      { id: "b", reason: "<img src=x>", amount: -5, created_at: "2026-12-24T00:00:00Z" }
    ]
  }));
  await until(() => !refresh.disabled);
  assert.equal(status.textContent, "Rewards pending");
  assert.equal(balance.querySelector("strong").textContent, "1,200");
  assert.equal(panel.querySelectorAll("li").length, 2);
  assert.match(panel.querySelector("li").textContent, /Party finish.*\+25/);
  assert.equal(panel.querySelector("li:last-child b").textContent, "-5");
  assert.equal(panel.querySelector("img"), null);

  refresh.click();
  requests[2].resolve({ error: { code: "PGRST202", message: "private backend detail" } });
  await until(() => !refresh.disabled);
  assert.ok(balance.hidden && !panel.querySelector("li"));
  assert.doesNotMatch(panel.textContent, /private backend detail|1,200/);
  assert.equal(refresh.textContent, "Try again");

  refresh.click();
  authChanged("SIGNED_IN", { user: player("second") });
  assert.ok(panel.hidden && !panel.open);
  await until(() => !panel.hidden);
  panel.open = true;
  await until(() => requests.length === 5);
  requests[4].resolve(ok({ ...empty, balance: 7 }));
  await until(() => !refresh.disabled);
  requests[3].resolve(ok({ ...empty, balance: 999 }));
  await wait(0);
  assert.equal(balance.querySelector("strong").textContent, "7", "Ignore the previous account’s late reply");

  for (const reply of [
    { error: { code: "PT401" } },
    ok({ ...empty, balance: -1 }),
    ok({ ...empty, transactions: [{ amount: 9, reason: "test", created_at: "invalid" }] })
  ]) {
    refresh.click();
    requests.at(-1).resolve(reply);
    await until(() => !refresh.disabled);
    assert.ok(balance.hidden && !panel.querySelector("li"));
    assert.equal(refresh.textContent, "Try again");
    if (reply.error) assert.match(status.textContent, /Sign in again/);
  }
  refresh.click();
  requests.at(-1).resolve(ok({ ...empty, balance: 7 }));
  await until(() => !balance.hidden);
  get("closeAccountDialogButton").click();
  await until(() => !panel.open && balance.hidden);
  assert.equal(balance.querySelector("strong").textContent, "");
  get("accountButton").click();
  panel.open = true;
  await until(() => refresh.disabled);
  authChanged("SIGNED_OUT", null);
  requests.at(-1).resolve(ok({ ...empty, balance: 123 }));
  await wait(0);
  assert.ok(panel.hidden && balance.hidden && !panel.open);
  assert.doesNotMatch(panel.textContent, /123/);
  authChanged("SIGNED_IN", { user: { id: "guest", is_anonymous: true } });
  await until(() => get("accountPlayerName").textContent === "guest");
  assert.ok(panel.hidden);
  console.log("Wallet UI passed with simulated private reads, pending rewards, retry, account switching and sign-out.");
} finally {
  w.close();
}
