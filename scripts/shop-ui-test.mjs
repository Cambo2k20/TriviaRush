import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { JSDOM } from "jsdom";

// Run Account against the migrated test database. Only the session, profile
// lookup and transport are simulated. The wallet and shop replies are SQL.
export async function testShopUI(db) {
  const { window: w } = new JSDOM(readFileSync("index.html","utf8"), {
    url: "https://example.test/", runScripts: "outside-only", pretendToBeVisual: true
  });
  const get = id => w.document.getElementById(id);
  const alias = id => id === a ? "Alex" : "Casey";
  const player = id => ({ id, email: id + "@example.test", is_anonymous: false });
  const [a,b] = [randomUUID(), randomUUID()];
  const ok = data => ({ data, error: null });
  let user = player(a), onAuthChange, loseReceipt = false, hold, expired = false;
  const buys = [];
  const pending = [];
  const calls = {
    get_my_wallet: () => ["get_my_wallet()", []],
    get_my_shop: () => ["get_my_shop()", []],
    buy_shop_item: params => {
      assert.deepEqual(Object.keys(params).sort(), ["p_item_id","p_price","p_request_id"]);
      buys.push({ ...params });
      return ["buy_shop_item($1,$2,$3)", [params.p_item_id,params.p_price,params.p_request_id]];
    },
    equip_shop_item: params => ["equip_shop_item($1,$2)", [params.p_slot,params.p_item_id]]
  };
  const rpc = async (name, params) => {
    if (name === "get_question_categories") return ok([{category_id:"science",label:"Science",question_count:100}]);
    if (name === "get_game_recovery") return ok({});
    if (!Object.hasOwn(calls, name)) return ok([]);
    if (expired) return { error: { code: "PGRST303", message: "Private error detail" } };
    if (name === hold) return new Promise(resolve => pending.push(resolve));
    const [statement, args] = calls[name](params);
    let data;
    try {
      const result = await db.query("select public." + statement + " as response", args);
      data = result.rows[0].response;
    } catch (error) {
      return { error };
    }
    if (name === "buy_shop_item" && loseReceipt) {
      loseReceipt = false;
      throw new Error("Response lost after commit");
    }
    return ok(data);
  };
  const until = async predicate => {
    for (let i=0; i<250; i++) {
      if (predicate()) return;
      await wait(5);
    }
    assert.fail("Timed out at " + get("shopStatus")?.textContent);
  };
  const openWallet = async () => {
    await until(() => !get("walletShop").hidden);
    if (!get("accountDialog").open) get("accountButton").click();
    get("accountWallet").open = true;
    await until(() => !get("walletBalance").hidden);
  };
  const selection = id => w.document.querySelector('#shopItems [data-id="' + id + '"]');
  const click = id => get("shop" + id).click();
  const signIn = async id => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    user = player(id);
    onAuthChange("SIGNED_IN", { user });
  };
  w.scrollTo = () => {};
  w.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  w.HTMLDialogElement.prototype.close ??= function () { this.open = false; this.dispatchEvent(new w.Event("close")); };
  w.TRIVIA_RUSH_CONFIG = { supabaseUrl: "https://example.test", supabasePublishableKey: "test" };
  w.supabase = { createClient: () => ({
    auth: {
      getSession: async () => ok({session:{user}}),
      onAuthStateChange(fn) { onAuthChange = fn; return ok({subscription:{}}); }
    },
    from: () => ({
      select() { return this; },
      eq(field,id) { this.id = id; return this; },
      async maybeSingle() { return ok({id:this.id,display_name:alias(this.id),account_number:1234}); }
    }),
    rpc
  }) };
  try {
    await db.query("insert into auth.users(id) values ($1),($2)", [a,b]);
    await db.query("insert into public.profiles(id,display_name) values ($1,'Alex'),($2,'Casey')", [a,b]);
    await db.query("select trivia_private.post_wallet_entry($1,'reward',gen_random_uuid(),'test_credit',205,1)", [a]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [a]);
    await db.exec("set role authenticated");
    for (const file of ["wallet-ui.js","cosmetics.js","shop.js","app.js"]) w.eval(readFileSync(file,"utf8"));
    const action = get("shopAction"), status = get("shopStatus"), modal = get("shopDialog");
    await openWallet();
    get("walletShop").click();
    await until(() => action.textContent === "Refresh");
    assert.match(status.textContent,/paused/);
    assert.equal(get("shopBalance").textContent,"205");
    assert.equal(w.document.querySelectorAll(".shop-tile").length,12);
    assert.equal(w.document.querySelector(".shop-alias").textContent,"Alex");
    await db.exec("reset role; update trivia_private.shop_settings set spending=true; set role authenticated");
    action.click();
    await until(() => action.textContent === "Buy · 200");
    selection("starlight").click();
    assert.ok(action.disabled);
    assert.match(status.textContent,/795 more/);
    selection("mint").click();
    assert.equal(w.document.querySelector(".shop-alias").dataset.rushColour,"mint");
    action.click();
    assert.equal(buys.length,0);
    assert.match(status.textContent,/5 coins left/);
    click("Cancel");
    assert.equal(buys.length,0);

    action.click();
    await db.exec("reset role; update trivia_private.shop_items set price=201 where id='mint'; set role authenticated");
    click("Confirm");
    await until(() => action.textContent === "Buy · 201");
    assert.match(status.textContent,/Price changed/);
    assert.equal(buys.length,1);
    await db.exec("reset role; update trivia_private.shop_items set price=200 where id='mint'; set role authenticated");
    click("Close");
    get("walletShop").click();
    await until(() => action.textContent === "Buy · 200");
    action.click();
    loseReceipt = true;
    click("Confirm");
    click("Confirm");
    await until(() => action.textContent === "Retry purchase");
    assert.equal(buys.length,2);
    action.click();
    await until(() => action.textContent === "Equip now");
    assert.deepEqual(buys[1],buys[2]);
    assert.notEqual(buys[0].p_request_id,buys[1].p_request_id);
    assert.equal(get("shopBalance").textContent,"5");
    await until(() => /Shop · Mint/.test(get("walletTransactions").textContent));
    assert.equal(get("walletBalance").querySelector("strong").textContent,"5");
    action.click();
    await until(() => action.textContent === "Equipped");
    click("Owned");
    assert.equal(w.document.querySelectorAll(".shop-tile").length,5);
    selection("default_colour").click();
    action.click();
    await until(() => /Default restored/.test(status.textContent));
    click("Close");

    expired = true;
    get("walletShop").click();
    await until(() => /Sign in again/.test(status.textContent));
    assert.doesNotMatch(modal.textContent, /Private error detail/);
    expired = false;
    action.click();
    await until(() => !get("shopItems").closest(".shop-body").hidden);
    selection("mint").click();
    hold = "equip_shop_item";
    action.click();
    await until(() => pending.length === 1);
    await signIn(b);
    assert.ok(!modal.open && get("walletShop").hidden);
    pending.shift()(ok({ balance: 987, items: [], equipped: {}, spending: true }));
    assert.equal(modal.querySelector(".shop-funds").getAttribute("aria-label"),null);
    assert.equal(get("shopItems").childElementCount,0);
    await openWallet();
    get("walletShop").click();
    await until(() => selection("mint"));
    assert.equal(get("shopBalance").textContent,"0");
    assert.doesNotMatch(modal.textContent,/Alex|987/);
    assert.ok(!selection("mint").textContent.includes("Owned"));
    click("Close");
    hold = "get_my_shop";
    get("walletShop").click();
    await until(() => pending.length === 1);
    hold = null;
    await signIn(a);
    pending.shift()(ok({ balance: 876, items: [], equipped: {}, spending: true }));
    await openWallet();
    get("walletShop").click();
    await until(() => selection("mint"));
    assert.equal(get("shopBalance").textContent,"5");
    assert.match(selection("mint").textContent,/Owned/);
    assert.equal(buys.length,3);
    onAuthChange("SIGNED_OUT",null);
    assert.ok(!modal.open && get("walletShop").hidden && !get("shopItems").childElementCount);
    assert.doesNotMatch(modal.textContent,/Alex|Casey/);
    console.log("PASS Account with migrated shop RPCs, changed quote, lost receipt, equip, free reset and account switching");
  } finally {
    w.close();
    await db.exec("reset role; reset request.jwt.claim.sub; update trivia_private.shop_settings set spending=false; update trivia_private.shop_items set price=200 where id='mint'");
    await db.query("delete from public.profiles where id in ($1,$2)", [a,b]);
    await db.query("delete from auth.users where id in ($1,$2)", [a,b]);
  }
}
