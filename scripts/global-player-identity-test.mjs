import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { JSDOM } from "jsdom";
import { PGlite } from "@electric-sql/pglite";
const read = file => readFileSync(file, "utf8");
const dom = new JSDOM(read("index.html"), {runScripts:"outside-only",url:"https://triviarush.example/"});
const w = dom.window, d = w.document;
const tick = () => new Promise(r => setTimeout(r, 10));
w.R6Config = {portraits:[{id:"portrait_sir_waddles"}]};
w.eval(read("cosmetics.js"));
w.eval(read("global-player.js"));
const looks = {title:"Quiz Master",cosmetics:{portrait:"portrait_sir_waddles",plate:"arcade",banner:"aurora",frame:"bronze",colour:"mint",answer_effect:"answer_effect_tartan_stamp"}};
let delayed, reads = 0, shop = 0, wallet = 0, account = 0;
const model = w.createGlobalPlayerIdentity({
  rpc:async (name,args) => {
    if(name==="get_visible_player_looks")return {data:Object.fromEntries(args.p_accounts.map(n=>[n,looks]))};
    reads++;
    if(delayed)return new Promise(resolve=>delayed=resolve);
    return {data:{balance:20,appearance:looks,progression:{level:7,total_xp:1050,progress_percent:40}}};
  },openShop:()=>shop++,closeShop:()=>{},openAccount:()=>account++,openWallet:()=>wallet++
});
assert.equal(d.querySelector("#globalPlayerBar").hidden,true);
model.setPlayer("a","Cambo",123);
await tick();
assert.match(d.querySelector("#globalPlayerLevel").textContent,/Global Level 7 1,050 XP/);
assert.equal(d.querySelector("#globalPlayerCoins").textContent,"20");
assert.equal(model.answerEffect,"answer_effect_tartan_stamp");
assert.equal(model.badge.portrait,"portrait_sir_waddles");
assert.equal(model.badge.frame,"bronze");
assert.equal(d.querySelector("#globalPlayerProfile [data-portrait]").dataset.portrait,"portrait_sir_waddles");
d.querySelector("#globalShopButton").click(); d.querySelector("#globalPlayerWallet").click(); d.querySelector("#globalPlayerProfile").click();
assert.deepEqual([shop,wallet,account],[1,1,1]);
const row = d.createElement("div"), original = d.createElement("strong"); original.textContent="Friend"; row.append(original);d.body.append(row);
model.decorate(original,"Friend",456); await tick();
assert.ok(d.querySelector('#globalPlayerProfile [data-rush-banner="aurora"] [data-rush-plate="arcade"]'));
assert.equal(row.querySelector("[data-rush-banner],[data-rush-plate]"),null);
assert.ok(row.querySelector('[data-rush-frame="bronze"][data-portrait]'));
assert.ok(row.querySelector('[data-rush-colour="mint"]'));
assert.equal(original.hidden,true); assert.equal(row.querySelector(".rush-player-title").textContent,"Quiz Master");
model.decorate(original,"Friend",456); await tick(); assert.equal(row.querySelectorAll(".rush-player-decoration").length,1);
d.querySelector("#gameScreen").classList.add("active");model.sync();assert.equal(d.querySelector("#globalShopButton").hidden,true);
d.querySelector("#gameScreen").classList.remove("active");model.sync();
delayed=true; void model.refresh(true);await tick(); const resolve=delayed;
model.reset();assert.equal(original.hidden,false);assert.equal(d.querySelector("#globalPlayerBar").hidden,true);
resolve({data:{balance:999,appearance:looks,progression:{level:100}}});await tick();
assert.equal(d.querySelector("#globalPlayerCoins").textContent,"—");
assert.equal(model.answerEffect,undefined);
assert.equal(model.badge.portrait,undefined);
assert.equal(model.badge.frame,undefined);
assert(reads>=2);
let wardRefresh=0;
w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute("open","");};
w.HTMLDialogElement.prototype.close=function(){this.removeAttribute("open");};
w.triviaRushSupabaseClient={rpc:async()=>({data:{balance:20}})};
w.eval(read("collection-parent.js"));
let allowed=true;
w.rushWardrobe.open(null,()=>wardRefresh++,"shop",()=>allowed);
const frame=d.querySelector("#rushCollection iframe");
assert(frame.src.endsWith("#shop"));
assert.equal((await w.rushWardrobe.request({},frame.contentWindow)).balance,20);
allowed=false;
await assert.rejects(w.rushWardrobe.request({},frame.contentWindow));
w.rushWardrobe.closeGlobal();
assert.equal(wardRefresh,1);assert.equal(d.querySelector("#rushCollection"),null);
dom.window.close();
console.log("Shared player UI: authenticated reads, shop/wallet, appearance, timed state, account switching and stale replies passed.");

const db = await PGlite.create();
try {
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  for (const name of readdirSync("supabase/migrations").sort()) {
    if(name.endsWith(".sql")&&!name.startsWith("20261128202202_"))await db.exec(read("supabase/migrations/"+name));
  }
  const ids=Array.from({length:5},()=>randomUUID());
  for(const [i,id] of ids.entries()){
    await db.query("insert into auth.users(id,is_anonymous,created_at,updated_at) values($1,$2,now(),now())",[id,i===2]);
    await db.query("insert into public.profiles(id,display_name) values($1,$2)",[id,"Player"+i]);
  }
  const nums=(await db.query("select id,account_number from public.profiles where id=any($1::uuid[])",[ids])).rows;
  const account=i=>Number(nums.find(n=>n.id===ids[i]).account_number);
  await db.query("insert into trivia_private.wallets(player_id,balance) values($1,42),($2,999)",[ids[0],ids[1]]);
  await db.query("insert into trivia_private.player_blocks(owner_id,blocked_id) values($1,$2)",[ids[0],ids[3]]);
  await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1",[ids[4]]);
  const call=(i,sql,args=[])=>db.transaction(async tx=>{
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[ids[i]]);
    await tx.exec("set local role authenticated");
    return (await tx.query("select "+sql+" as result",args)).rows[0].result;
  });
  await db.query("insert into trivia_private.collection_progress(player,portrait,earned) values($1,$2,array[$2])",[ids[1],"portrait_sir_waddles"]);
  const own=await call(0,"public.get_my_player_card()");
  assert.equal(Number(own.balance),42);assert.equal(Number(own.progression.level),1);
  assert.equal(Number((await call(1,"public.get_my_player_card()")).balance),999);
  const visible=await call(0,"public.get_visible_player_looks($1::bigint[])",[ids.map((_,i)=>account(i))]);
  assert.deepEqual(Object.keys(visible).sort(),[String(account(0)),String(account(1))].sort());
  assert.equal(visible[String(account(1))].cosmetics.portrait,"portrait_sir_waddles");
  assert(!JSON.stringify(visible).includes("balance"));assert(!JSON.stringify(visible).includes("progression"));
  await assert.rejects(call(2,"public.get_my_player_card()"),/permanent/);
  await assert.rejects(call(2,"public.get_visible_player_looks($1::bigint[])",[[account(0)]]),/permanent/);
  await assert.rejects(call(0,"public.get_visible_player_looks($1::bigint[])",[Array(51).fill(account(0))]),/At most 50/);
  await assert.rejects(db.transaction(async tx=>{await tx.exec("set local role anon");await tx.query("select public.get_my_player_card()");}),/permission denied/);
  assert.equal(Number((await db.query("select balance from trivia_private.wallets where player_id=$1",[ids[0]])).rows[0].balance),42);
  console.log("Database player cards: migration, private wallet, permission, blocked/guest/banned exclusion and batch cap passed.");
} finally {await db.close();}
