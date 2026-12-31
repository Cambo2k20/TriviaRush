// The built game runs unmodified. Only Discord, identity, ancillary reads and
// the network boundary are simulated. Every Party request uses the real SQL.
import assert from "node:assert/strict";
import {readFileSync, readdirSync, existsSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {chromium} from "playwright-core";

const read = path => readFileSync(path, "utf8");
const db = await PGlite.create();
const origin = "https://local-fixture.discordsays.com";
const room = "fullapp";
const guild = "99127000000";
const clients = [], failures = [];
let browser;
const single = async (sql, args=[]) => (await db.query(sql, args)).rows[0];
const advance = () => db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1", [room]);

async function connect(n, width) {
  const {player:id} = await single("select player from r7_test.players where n=$1", [n]);
  const page = await browser.newPage({viewport:{width,height:804}, hasTouch:width<500,
    reducedMotion:"reduce",serviceWorkers:"block"});
  const requests = [];
  const client = {page, requests, n};
  clients.push(client);
  page.setDefaultTimeout(10000);
  page.on("pageerror", e => failures.push(e.message));
  await page.routeWebSocket("**/*", socket => socket.close());
  const user = {id, is_anonymous:false, email:"fixture"+n+"@example.test", user_metadata:{}, app_metadata:{}, aud:"authenticated"};
  const profile = {id,display_name:"Player "+n,account_number:4200+n};
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    const reply = value => route.fulfill({json:value});
    if (url.origin!==origin) return route.abort();
    try {
      if (path==="/vendor/discord-embedded-app-sdk.js") {
        return route.fulfill({contentType:"application/javascript",body:`
          window.DiscordEmbeddedApp = {DiscordSDK:class {
            guildId="${guild}"; instanceId="${room}"; platform="desktop";
            commands={authorize:async()=>({code:"fixture"}),
              getInstanceConnectedParticipants:async()=>({participants:[{id:"1"},{id:"2"}]})};
            async ready(){} async subscribe(){} async unsubscribe(){}
          }};`});
      }
      if (path.endsWith("/discord-auth")) return reply({token_hash:"fixture"});
      if (path.endsWith("/auth/v1/verify")) return reply({access_token:"fixture-session-"+n,
        refresh_token:"fixture-refresh",expires_in:3600,token_type:"bearer",user});
      if (path.endsWith("/auth/v1/user")) return reply(user);
      if (path.endsWith("/rest/v1/profiles")) return reply([profile]);
      if (path.includes("/rest/v1/rpc/")) {
        const rpc = path.split("/").pop();
        if (rpc==="party_rush") {
          const p = req.postDataJSON();
          assert.equal(p.p_instance,room);
          assert.equal(p.p_guild,guild);
          assert.match(p.p_action,/^v2:/);
          assert.equal(req.headers().authorization, "Bearer fixture-session-"+n);
          const frame = await db.transaction(async tx => {
            await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [id]);
            await tx.exec("set local role authenticated");
            const result = await tx.query("select public.party_rush($1,$2,$3,$4,$5,$6) as frame",
              [p.p_guild,p.p_instance,p.p_client,p.p_action,p.p_step,p.p_pick]);
            return result.rows[0].frame;
          });
          const {phase,number,estimation} = frame;
          if (/^estimate_(question|guesses)$/.test(phase)) {
            assert.doesNotMatch(JSON.stringify(estimation),/"(answer|grades|review|explanation|source)":/);
          }
          requests.push({phase,number,action:p.p_action.slice(3),run:estimation?.run_id});
          return reply(frame);
        }
        if (rpc==="get_question_categories") return reply((await single("select public.get_question_categories() as topics")).topics);
        return reply(({get_game_recovery:{},get_unread_notification_count:0,
          get_my_player_card:{balance:0,appearance:{cosmetics:{}},progression:{level:1,total_xp:0}}})[rpc]??[]);
      }
      const file = "dist"+(path==="/"?"/index.html":path);
      if (req.method()==="GET" && existsSync(file)) return route.fulfill({path:file});
      return route.abort();
    } catch (error) {
      failures.push(path+" "+error.message);
      await route.abort().catch(()=>{});
    }
  });
  await page.goto(origin);
  await page.locator('#partyDialog[open] [data-party="mode"][data-pick="2"]').waitFor();
  assert.ok(await page.evaluate(()=>window.__discordSdk && window.r6Party &&
    document.documentElement.dataset.startupFailed!=="true" && window.R6.estimateReady() &&
    !!window.TriviaRushAudio && performance.getEntriesByType("resource").some(e=>e.name.includes("/app.js?"))));
  return client;
}
const together = fn => Promise.all(clients.map(fn));
async function both(phase, number) {
  const end = Date.now()+12000;
  while (Date.now()<end) {
    if (failures.length) throw Error(failures[0]);
    if (clients.every(({requests}) => requests.at(-1)?.phase===phase &&
        (number===undefined || requests.at(-1).number===number))) return;
    await new Promise(r=>setTimeout(r,40));
  }
  throw Error("Did not reach "+phase+" "+(number??""));
}

async function play() {
  await both("estimate_question",1);
  const run=clients[0].requests.at(-1).run;
  assert.ok(run);
  for(let q=1;q<=5;q++){
    await both("estimate_question",q);
    await together(async ({page})=>{
      assert.ok(await page.locator("#soloMusic").evaluate(el=>el.paused),"no Lounge over Give or Take");
      const input=page.locator("#gt-input");
      await input.fill("50");
      await page.locator("#gt-lock").click();
    });
    // Only shorten display phases once both real renderers have seen them.
    await both("estimate_guesses");
    await advance();
    await both("estimate_reveal");
    await advance();
  }
  await both("estimate_final");
  await together(async ({page})=>{
    await page.locator("#gt-again").waitFor();
    await page.waitForFunction(()=>!document.querySelector("#soloMusic").paused);
    assert.equal(await page.locator(".gt-review details").count(),5);
    assert.ok(await page.locator("#gt-again").isEnabled());
  });
  await db.query("select r7_test.check_run($1,2,2)",[run]);
  return run;
}
try {
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  for (const file of readdirSync("supabase/migrations").filter(f=>f.endsWith(".sql")&&!f.startsWith("20261128202202")).sort())
    await db.exec(read("supabase/migrations/"+file));
  await db.exec(read("supabase/seed.sql"));
  await db.exec(read("scripts/r7a/fixtures.sql"));
  browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {channel:"chrome"}),
    headless:true,args:["--mute-audio","--disable-background-networking","--disable-gpu"]
  });
  const host=await connect(1,1180);
  await connect(2,390);
  await together(({page})=>page.locator('[data-party="mode"][data-pick="2"]').click());
  await together(({page})=>page.waitForFunction(()=>!document.querySelector("#soloMusic").paused));
  await host.page.locator('[data-party="start"]').filter({hasText:"Give or Take"}).click();
  const first=await play();
  console.log("PASS full Activity startup, two authenticated fixtures, five questions and individual reviews");
  await together(({page})=>page.locator("#gt-again").click());
  const second=await play();
  assert.notEqual(first,second);
  for(const {requests} of clients) {
    assert.equal(requests.filter(r=>r.action==="again").length,1);
    assert.equal(requests.filter(r=>r.action==="estimate").length,10);
    assert.equal(requests.filter(r=>r.action==="join").length,1);
  }
  assert.deepEqual(failures,[]);
  console.log("PASS rematch, ten locks per player, two distinct final results and no premature answer data");
} catch (e) {
  for (const {n,requests,page} of clients) {
    console.error("Client",n,requests.slice(-2).map(r=>[r.action,r.phase,r.number]),(await page.locator("body").innerText().catch(()=>"")).slice(-240));
  }
  console.error(failures.slice(0,3),e.message,e.stack?.split("\n").slice(1,4));
  process.exitCode=1;
} finally {
  await browser?.close();
  await db.close();
}
