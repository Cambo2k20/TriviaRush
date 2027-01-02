// Local only. Run node scripts/r6-release-test.mjs [--browser] after build:cloudflare.
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";

const read = path => readFileSync(path, "utf8");
const db = await PGlite.create();
const guild = "971560000000";
const player = randomUUID();
let browser;
try {
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  for (const name of readdirSync("supabase/migrations").sort()) {
    if (name.endsWith(".sql") && !name.startsWith("20261128202202_")) await db.exec(read("supabase/migrations/"+name));
  }
  await db.exec(read("supabase/seed.sql"));
  const cards = Array.from({length:20}, (_,i) => ({
    id:"num-"+String(100001+i), revision:1, fact_key:"sample-"+i, category_id:"science",
    difficulty:"easy", prompt:"Example number "+i, unit:"count", precision:0, scale:"linear",
    min:"0", max:"100", step:"1", answer:"50", definition:"Internal only", verified_on:"2026-01-01",
    status:"active", score_version:1, source:{title:"Sample",url:"https://example.test/number"}, explanation:"Sample explanation"
  }));
  await db.query("insert into trivia_private.estimate_cards(card) select value from jsonb_array_elements($1::jsonb)",[JSON.stringify(cards)]);
  await db.exec(read("scripts/r6-check.sql"));
  console.log("Passed collection, spectator, solo and two- and four-player mode checks");
  await db.exec(`
    insert into auth.users(id,is_anonymous,created_at,updated_at) values ('${player}',false,now(),now());
    insert into public.profiles(id,display_name) values ('${player}','Test');
    insert into public.discord_links(user_id,discord_user_id,discord_username) values('${player}','9112000001','Test');
    select public.confirm_daily_server_member('${player}','9112000001','${guild}');
    select set_config('request.jwt.claim.sub','${player}',false);
  `);
  const rpc = async (name, p={}) => {
    const calls = {
      party_rush:[p.p_guild,p.p_instance,p.p_client,p.p_action,p.p_step,p.p_pick],
      rush_collection:[JSON.stringify(p.p_args)], get_my_shop:[], estimate_history:[guild,null]
    };
    const args = calls[name];
    if (!args) throw Error(name);
    return db.transaction(async tx => {
      await tx.exec("set local role authenticated");
      const sql = "select public."+name+"("+args.map((_,i)=>"$"+(i+1)).join(",")+") as data";
      return (await tx.query(sql,args)).rows[0];
    });
  };
  const client = randomUUID();
  let result;
  const turn = async (action, pick=null) => {
    result = (await rpc("party_rush",{p_guild:guild,p_instance:"solo",p_client:client,p_action:"v2:"+action,p_pick:["join","view"].includes(action)?-701:pick,p_step:result?.step??null})).data;
  };
  const advance = async () => {
    await db.exec("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id='solo'");
    await turn("view");
  };
  await turn("join");
  await turn("mode",2);
  await turn("solo",2);
  for (let i=1;i<=5;i++) {
    assert.equal(result.phase,"estimate_question");
    assert.equal(result.number,i);
    assert(!JSON.stringify(result).includes("Internal only"));
    await turn("estimate",50);
    assert.equal(result.phase,"estimate_guesses");
    await advance();
    assert.equal(result.phase,"estimate_reveal");
    await advance();
  }
  assert.equal(result.phase,"estimate_final");
  assert.equal(result.estimation.personal.games,1);
  assert.equal(result.estimation.personal.best,5000);
  const run = result.estimation.run_id;
  const readResult = async id => (await rpc("rush_collection",{p_args:{action:"results",run:id}})).data;
  const earned = await readResult(run);
  assert.ok(earned.rewards.includes("Sir Waddles"));
  assert.deepEqual((await readResult(run)).rewards,earned.rewards);
  assert.deepEqual((await readResult(randomUUID())).rewards,[]);
  const inventory = (await rpc("rush_collection",{p_args:{}})).data;
  assert.ok(inventory.owned.includes("portrait_sir_waddles"));
  assert.deepEqual(inventory.discovered,[]);
  assert.deepEqual((await readResult(run)).rewards,earned.rewards);
  console.log("PASS character saved at first result, no repeated unlock and original receipt replay");
  await rpc("estimate_history");
  const profile = (await rpc("rush_collection",{p_args:{action:"equip",changes:{portrait:"portrait_sir_waddles"}}})).data;
  assert.equal(profile.worn.portrait,"portrait_sir_waddles");
  console.log("Solo completion, score, history and earned portrait passed");

  if (process.argv.includes("--browser")) {
    await db.query("update trivia_private.collection_progress set earned=array_append(earned,'portrait_wee_nessie') where player=$1",[player]);
    browser = await chromium.launch({...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {channel:"chrome"}),headless:true,args:["--mute-audio","--disable-gpu"]});
    for (const [width,height] of [[1050,680],[390,740]]) {
      const page = await browser.newPage({viewport:{width,height},reducedMotion:"reduce"});
      page.setDefaultTimeout(6500);
      const errors = [];
      page.on("pageerror",e=>{ errors.push(e.message); console.error(e.stack); });
      await page.route("**/*", route => {
        const u = new URL(route.request().url());
        if (u.origin !== "https://example.test") return route.abort();
        if (route.request().resourceType()==="script" && !/^\/(r6-|collection-|wardrobe|estimate|cosmetics|shop|match-audio|sound-controls|voice-player|leda-host|server-membership|wallet-ui|category-progression-ui|the-climb|party-)/.test(u.pathname))
          return route.fulfill({contentType:"application/javascript",body:""});
        return route.fulfill({path:"dist"+(u.pathname==="/"?"/index.html":u.pathname)});
      });
      await page.exposeFunction("localRpc",rpc);
      await page.goto("https://example.test/");
      await page.evaluate(({guild,width})=>{
        window.triviaRushSupabaseClient={rpc:window.localRpc};
        const sdk={guildId:guild,instanceId:"layout"+width,commands:{openInviteDialog(){}},subscribe(){}};
        const shop=window.createRushShop({rpc:window.localRpc,refreshWallet(){}});
        shop.setPlayer("fixture","Test");
        window.r6Party=window.createPartyRush({getContext:()=>({sdk,user:{id:"fixture"}}),shop,
          request:args=>window.localRpc("party_rush",args)});
        window.r6Party.open();
      },{guild,width});
      await page.locator("#partyDialog .shop-entry").click();
      const frame = page.frameLocator("#rushCollection iframe");
      const press = action => frame.locator('[data-act="' + action + '"]:visible').last().click();
      const unlocked = ["Sir Waddles","Wee Nessie"];
      await frame.locator('.quickEditor').waitFor();
      assert.deepEqual((await frame.locator('.quickEditor .goodsTile strong').allTextContents()).slice(0,2),unlocked);
      await press("tab:discover");
      await press("browse:characters");
      const names = () => frame.locator(".albumWords b").allTextContents();
      const filter = frame.getByLabel("Filter characters");
      const group = frame.getByLabel("Character family");
      const featured = await names();
      assert.deepEqual(featured.slice(0,3),[...unlocked,"Tartan Terror"]);
      assert.equal(featured.length,30);
      await press("character:portrait_sir_waddles");
      await frame.locator('.stripWindow [aria-pressed=true]').press("ArrowRight");
      assert.equal(await frame.locator(".heroCaption h2").textContent(),"Wee Nessie");
      await press("albumBack");
      await frame.getByLabel("Find a character").click();
      const search = frame.getByLabel("Search characters, goals or pieces");
      await search.fill("nessie");
      assert.deepEqual(await names(),["Wee Nessie"]);
      await search.press("Escape");
      await filter.selectOption("near");
      assert.deepEqual((await names()).slice(0,2),unlocked);
      await filter.selectOption("name");
      assert.deepEqual(await names(),[...unlocked,...featured.slice(2).sort((a,b)=>a.localeCompare(b))]);
      await filter.selectOption("all");
      if (!(await group.isVisible())) await frame.getByLabel("Find a character").click();
      await group.selectOption("animals");
      assert.equal((await names())[0],"Sir Waddles");
      await group.selectOption("all");
      await filter.selectOption("owned");
      assert.deepEqual(await names(),unlocked);
      await filter.selectOption("locked");
      assert.deepEqual(await names(),featured.slice(2));
      await press("back");
      const voteArt = await page.locator("#partyDialog .pr-mode .pr-mark").evaluateAll(marks => marks.map(mark => {
        const src = getComputedStyle(mark).backgroundImage.match(/^url\("(.+)"\)$/)?.[1];
        return src && mark.offsetWidth && mark.offsetHeight ? new URL(src).pathname : null;
      }));
      assert.deepEqual(voteArt, ["/icons/modes/rush.svg", "/icons/modes/climb.svg", "/icons/modes/estimate.svg"]);
      await page.locator('#partyDialog [data-party="mode"][data-pick="2"]').click();
      await page.locator('[data-party="start"],[data-party="solo"]').filter({hasText:"Give or Take"}).first().click();
      await page.locator("#gt-range").waitFor();
      assert.match(await page.locator(".gt-mode .gt-mode-art").evaluate(el => getComputedStyle(el).backgroundImage),
        /\/icons\/modes\/estimate\.svg\b/);
      await page.locator("#gt-lock").click();
      await page.locator("#gt-lock").waitFor({state:"hidden"});
      assert.deepEqual(errors,[]);
      console.log("Chrome collection, lobby and slider passed at",width);
      await page.close();
    }
  }
} catch(e) {
  console.error(e.message,e.where??"",e.stack?.split("\n").slice(1,4));
  if (browser) console.error((await browser.contexts()[0]?.pages()[0]?.locator("body").innerText())?.slice(-300));
  process.exitCode=1;
} finally {
  await browser?.close();
  await db.close();
}
