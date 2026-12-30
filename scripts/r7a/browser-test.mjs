// Isolated Chromium and a disposable PostgreSQL database. Only local files
// are served. Discard responses on both sides of a committed RPC.
import {chromium} from "playwright-core";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync,readdirSync,existsSync} from "node:fs";
import assert from "node:assert/strict";

const read=path=>readFileSync(path,"utf8");
const db=await PGlite.create();
const browser=await chromium.launch({
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{channel:"chrome"}),
  headless:true,args:["--disable-gpu","--disable-background-networking","--mute-audio"]
});
const url="https://local.example.test";
const topics=JSON.parse(read("data/questions.json")).categories.filter(c=>c.status==="active")
  .map(c=>({category_id:c.id,label:c.label,icon_key:c.icon_key,color:c.color,question_count:120}));
const pageFor=async(block="")=>{
  const page=await browser.newPage({viewport:{width:390,height:704},hasTouch:true,isMobile:true,reducedMotion:"reduce",serviceWorkers:"block"});
  page.setDefaultTimeout(8500);
  await page.route("**/*",route=>{
    const {origin,pathname}=new URL(route.request().url());
    if(origin!==url||route.request().method()!=="GET"||pathname.includes(".."))return route.abort();
    if(block&&pathname==="/"+block)return route.abort();
    if(pathname==="/vendor/supabase.js"||(block&&pathname==="/app.js"))
      return route.fulfill({contentType:"application/javascript",body:""});
    const path="dist"+(pathname==="/" ? "/index.html" : pathname);
    return existsSync(path)?route.fulfill({path}):route.abort();
  });
  return page;
};

async function timedSolo(){
  const page=await pageFor(),errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  const user=(await db.query("select player from r7_test.players where n=1")).rows[0].player;
  const writes=[],reads=[];
  const run=async(sql,args)=>db.transaction(async tx=>{
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);
    await tx.exec("set local role authenticated");
    return (await tx.query("select "+sql+" as value",args)).rows[0].value;
  });
  let start;
  await page.exposeFunction("localRPC",async(method,p)=>{
    if(method==="start_solo_game"){
      start=await run("public.start_solo_game('rush_60','mythology')",[]);
      return {data:start};
    }
    if(method==="get_current_solo_question"){
      const data=await run("public.get_current_solo_question($1)",[p.p_run_id]);
      reads.push(data);
      return {data};
    }
    if(method==="submit_solo_answer"){
      writes.push(p);
      return {data:await run("public.submit_solo_answer($1,$2,$3,$4)",[p.p_run_id,p.p_position,p.p_selected_index,p.p_request_id])};
    }
  });
  await page.addInitScript(({topics,user})=>{
    const u={id:user,email:"player@example.test",is_anonymous:false};
    window.fault="lost";window.sent=[];window.views=0;
    window.supabase={createClient:()=>({
      auth:{getSession:async()=>({data:{session:{user:u}}}),onAuthStateChange:fn=>{window.authEvent=fn;return {data:{}}}},
      from:()=>({select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:user,display_name:"Player 1",account_number:1234}})}),
      channel:()=>({on(){return this},subscribe(){}}),removeChannel(){},
      rpc:async(method,p)=>{
        if(method==="submit_solo_answer"){
          window.sent.push(p);
          if(window.fault==="before"||window.fault==="switch")return {error:{message:"Offline"}};
          if(window.fault==="hang-before")return new Promise(()=>{});
          const reply=await window.localRPC(method,p);
          if(window.fault==="hang")return new Promise(()=>{});
          if(window.fault==="first"){window.fault="";return {error:{message:"Dropped"}};}
          if(window.fault==="lost")return {error:{message:"Dropped"}};
          return reply;
        }
        if(method==="get_current_solo_question"){
          window.views++;
          if(window.noRead)return new Promise(()=>{});
        }
        if(["start_solo_game","get_current_solo_question"].includes(method))return window.localRPC(method,p);
        return {data:({get_my_player_card:{balance:50,appearance:{cosmetics:{}},progression:{level:1,total_xp:0}},
          get_question_categories:topics,get_game_recovery:{},get_unread_notification_count:0})[method]??[]};
      }
    })};
  },{topics,user});
  await page.goto(url);
  await page.locator("#startButton:enabled").click();
  const waitFor=async n=>page.waitForFunction(n=>Number(document.querySelector("#questionNumber").textContent)===n &&
    document.querySelector("#answerGrid button:enabled"),n);
  const tap=async pick=>page.locator(pick===null?"#passButton":'#answerGrid [data-index="'+pick+'"]').tap();
  const fault=value=>page.evaluate(v=>window.fault=v,value);
  const answer=async n=>(await db.query("select ordinality-1 as i from public.game_run_questions q cross join lateral jsonb_array_elements_text(q.card->'options') with ordinality o(item,ordinality) where q.run_id=$1 and q.position=$2 and item=q.card->>'answer'",[start.run_id,n])).rows[0];
  await waitFor(1);
  const correct=Number((await answer(1)).i);
  await tap(correct);
  await page.evaluate(()=>{document.querySelector("#passButton").click();document.querySelector("#answerGrid button").click()});
  await waitFor(2);
  assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1]);
  assert.equal(reads.at(-1).questions_answered,1);
  assert.equal(reads.at(-1).correct_answers,1);
  assert.equal(Number(await page.locator("#scoreValue").textContent()),reads.at(-1).score);
  assert.equal(reads.at(-1).ends_at,start.ends_at);
  await tap(null);await waitFor(3);
  assert.equal(writes[2].p_selected_index,null);
  assert.deepEqual(writes[2],writes[3]);
  assert.equal(reads.at(-1).streak,0);
  await fault("first");await tap((Number((await answer(3)).i)+1)%3);await waitFor(4);
  assert.deepEqual(writes[4],writes[5]);
  assert.equal(reads.at(-1).questions_answered,3);
  assert.ok(reads.some(r=>r.status==="waiting"));
  await fault("before");await tap(0);await waitFor(4);
  await fault("hang");await tap(1);await waitFor(5);
  assert.deepEqual(writes[6],writes[7]);
  await fault("hang-before");await tap(null);
  await page.locator("#feedback button").waitFor();
  await fault("");await page.locator("#feedback button").tap();await waitFor(6);
  const req=await page.evaluate(()=>window.sent.filter(v=>v.p_position===5));
  assert.equal(req.length,3);assert.deepEqual(req[0],req[2]);
  await page.evaluate(()=>{window.noRead=true;window.fault="lost"});
  await tap(1);await page.locator("#feedback button").waitFor();
  await page.evaluate(()=>window.noRead=false);
  await page.locator("#feedback button").click();await waitFor(7);
  const records=(await db.query("select position,selected_index from public.game_run_answers where run_id=$1 order by position",[start.run_id])).rows;
  assert.equal(records.length,6);assert.equal(records[1].selected_index,null);
  assert.equal(records[3].selected_index,1);assert.equal(records[4].selected_index,null);
  await fault("switch");await tap(0);
  await page.evaluate(()=>window.authEvent("SIGNED_OUT",null));
  await page.waitForTimeout(350);
  assert.equal(await page.evaluate(()=>window.sent.filter(v=>v.p_position===7).length),1);
  assert.equal(await page.locator("#gameScreen.active").count(),0);
  assert.deepEqual(errors,[]);
  console.log("PASS timed Solo with SQL, answer/Pass, lost replies, rejected writes, hangs, read recovery, sign-out and unchanged deadline");
  await page.close();
}

async function brokenStage(){
  for(const block of ["r6-client.js","estimate.js","r6-player.js","render"]){
    const page=await pageFor(block);
    await page.clock.install({time:new Date("2026-01-01T12:00:00Z")});
    await page.goto(url);
    await page.clock.pauseAt(new Date("2026-01-01T12:01:00Z"));
    const start=await page.evaluate(b=>{
      const sdk={guildId:"99127000000",instanceId:"example",commands:{},subscribe(){}};
      const user={id:"one",is_anonymous:false};
      window.requests=[];
      const request=async p=>{
        const n=window.requests.push([p.p_action,p.p_pick,Date.now()]);
        if(n>10)throw Error("Runaway poll");
        if(b!=="render" && p.p_pick!==-701)return {error:{code:"PT410",message:"Give or Take requires an updated player"}};
        return {data:{phase:"estimate_question",step:"step-"+n,estimation:{},me:1,players:[{seat:1,playing:true}],
          server_now:new Date().toISOString(),deadline:new Date(Date.now()+10000).toISOString()}};
      };
      if(b==="render"){
        window.R6.show=()=>{throw Error("stage unavailable")};
      }
      window.r6Party=window.createPartyRush({getContext:()=>({sdk,user}),request});
      const started=Date.now();
      window.r6Party.open();
      return started;
    },block);
    for(const [i,ms] of [1000,2000,4000,24000].entries()){
      await page.evaluate(i=>{
        window.dispatchEvent(new Event("online"));
        document.dispatchEvent(new Event("visibilitychange"));
        if(window.R6)window.R6.show=()=>[0,-1,NaN,Infinity][i];
      },i);
      await page.clock.runFor(ms);
    }
    const stopped=await page.evaluate(()=>window.requests);
    assert.deepEqual(stopped.map(c=>c[2]-start),block==="render"?[0,1000,3000,7000]:[0]);
    assert.equal(stopped[0][1],block==="render"?-701:null);
    assert.match(await page.locator("#partyNotice").innerText(),/Automatic retries stopped/);
    await page.evaluate(()=>{
      window.R6={estimateReady:()=>true,show:s=>{window.recovered=s.data.step;return 400},clock(){},hide(){},reset(){}};
      const retry=document.querySelector("#partyNotice button");
      retry.click();retry.click();
    });
    const [calls,step]=await page.evaluate(()=>[window.requests,window.recovered]);
    assert.equal(calls.length,stopped.length+1);
    assert.ok(calls.every(c=>["v2:join","v2:view"].includes(c[0])));
    assert.equal(step,"step-"+calls.length);
    await page.close();
  }
  console.log("PASS blocked modules, throwing renderer, invalid delays, wake storms, 31-second retry budget and manual recovery");
}

try{
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  for(const name of readdirSync("supabase/migrations").sort()){
    if(name.endsWith(".sql")&&!name.startsWith("20261128202202"))await db.exec(read("supabase/migrations/"+name));
  }
  await db.exec(read("supabase/seed.sql"));
  await db.exec(read("scripts/r7a/fixtures.sql"));
  await brokenStage();
  await timedSolo();
} catch(e) {
  console.error(e.message,e.where??"",e.stack?.split("\n").slice(1,5));
  for(const p of browser.contexts().flatMap(c=>c.pages()))console.error((await p.locator("body").innerText()).slice(-290));
  process.exitCode=1;
} finally {
  await browser.close();
  await db.close();
}
