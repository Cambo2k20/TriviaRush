import assert from "node:assert/strict";
import {test} from "node:test";
import {JSDOM} from "jsdom";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {root,source} from "./fixture.mjs";

test("daily front-end uses existing game components, resumes attempts and isolates account state",async()=>{
  const dom=new JSDOM(source,{url:"https://example.test",runScripts:"outside-only",pretendToBeVisual:true});
  const w=dom.window,d=w.document;
  w.structuredClone=structuredClone;
  w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
  w.ResizeObserver=class {observe(){}disconnect(){}};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event("close"));};
  w.HTMLElement.prototype.scrollIntoView=function(){};
  const restore=new Map();
  for(const [key,value] of Object.entries({window:w,document:d,matchMedia:w.matchMedia,ResizeObserver:w.ResizeObserver,
    requestAnimationFrame:w.requestAnimationFrame.bind(w),cancelAnimationFrame:w.cancelAnimationFrame.bind(w)})){
    restore.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
    Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
  }
  const evalFile=name=>w.eval(readFileSync(resolve(root,name),"utf8"));
  const scripts=[...d.querySelectorAll("script")];
  const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
  const $=selector=>d.querySelector(selector);
  const click=async selector=>{const el=$(selector);assert.ok(el,selector);assert.notEqual(el.disabled,true,selector+" disabled");el.click();await tick();await tick();};
  try{
    w.eval(scripts[0].textContent);
    const effects=[];
    w.RushPlayerIdentity={answerEffect:"answer_effect_tartan_stamp"};
    w.RushCosmetics={demo:(target,slot,id)=>effects.push([target,slot,id])};
    for(const name of ["r6-config.js","estimate.js","daily-hub.js","unified-shell.js","mode-navigation.js"])evalFile(name);
    for(const key of ["R6Config","EstimateStage","TriviaRushEstimates","EstimateReveal"]){
      restore.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
      Object.defineProperty(globalThis,key,{value:w[key],configurable:true,writable:true});
    }
    await import("../../r6-client.js");
    w.eval(scripts.at(-1).textContent);
    await tick();
    await click("#dailyHubModeButton");
    assert.equal($(".screen.active").id,"dailyHubScreen");
    assert.equal($("#dailyHubDialog").open,false);
    assert.equal($("#dailyHubModeButton").getAttribute("aria-current"),"page");
    assert.equal($("#dhCompleted").textContent,"0 / 2");
    await click('[data-dh-scope="global"]');
    assert.match($("#dhRanks").textContent,/Other player/);
    await click('[data-dh-scope="server"]');
    assert.match($("#dhRanks").textContent,/Discord server/);
    await click('[data-dh-scope="friends"]');
    assert.equal(d.querySelectorAll(".dh-card").length,2, JSON.stringify({body:$("#dhBody").textContent,open:$("#dailyHubDialog").open,active:$(".screen.active")?.id,calls:w.calls,other:[...d.querySelectorAll("dialog[open]")].map(x=>x.id)}));
    await click(".dh-trivia button");
    assert.equal(d.querySelectorAll(".dh-question .answer-button").length,3);
    assert.equal($("#gameScreen #questionText").textContent,"Question text");
    assert.equal(d.querySelectorAll("#questionText").length,1);
    for(let i=0;i<5;i++){
      await click('.dh-question .answer-button[data-index="1"]');
      assert.ok($(".dh-question .answer-button.correct"));
      await click(".dh-question .game-actions button");
    }
    assert.equal($(".dh-result h2").textContent,"500 points");
    assert.match($(".dh-result button:last-child").textContent,/Today’s rank #1/);
    await click(".dh-result button:last-child");
    assert.equal(w.rankingMode,"trivia");
    assert.equal(effects.length,5);
    assert.ok(effects.every(([el,slot,id])=>el.matches(".score-box")&&slot==="answer_effect"&&id===w.RushPlayerIdentity.answerEffect));
    await click(".dh-result button");
    assert.equal($(".dh-trivia button").textContent,"View results");
    assert.equal($("#dhStreakTitle").textContent,"1-day streak");
    assert.equal($("#dhCompleted").textContent,"1 / 2");
    assert.match($("#dhRanks").textContent,/500/);
    await click(".dh-estimate button");
    assert.ok($("#numeric").open);
    assert.equal(d.querySelectorAll("#gt-range").length,1);
    assert.equal($("#show .gt-mode").textContent,"Daily Give or Take");
    assert.match($("#gt-roster").textContent,/Thinking/);
    await click("#gt-plus");await click("#gt-minus");
    await click("#gt-lock");
    assert.ok($("#gt-next"));assert.match($("#gt-result").textContent,/51/);
    await click("#out");
    assert.equal($(".dh-estimate button").textContent,"Resume daily");
    await click(".dh-estimate button");
    assert.ok($("#gt-next"));
    await click("#gt-next");
    for(let i=1;i<5;i++){await click("#gt-lock");await click("#gt-next");}
    assert.equal($(".dh-result h2").textContent,"5,000 points");
    assert.equal(effects.length,10,"reopening the first estimate reveal does not replay an effect");
    assert.ok(effects.slice(5).every(([el])=>el.dataset.seat==="1"));
    await click(".dh-result button");
    assert.equal($(".dh-estimate button").textContent,"View results");
    assert.equal($("#dhStreakTitle").textContent,"1-day streak");
    assert.equal($("#dhCompleted").textContent,"2 / 2");
    assert.match($("#dhRanks").textContent,/5,000/);
    await click("#soloModeButton");
    assert.equal($(".screen.active").id,"startScreen");
    w.hub.reset();w.testUser={id:"bob",is_anonymous:false};
    await click("#dailyHubModeButton");
    assert.equal($(".dh-trivia button").textContent,"Play Daily Trivia");
    assert.equal($("#dhCompleted").textContent,"0 / 2");
    await click(".dh-trivia button");
    w.failRequest=true;
    await click(".dh-question .answer-button");
    assert.match($("#dhBody h2").textContent,/Couldn’t load/);
    await click("#dhBody button");assert.equal($(".dh-trivia button").textContent,"Resume daily");
    await click(".dh-estimate button");
    assert.ok($("#numeric").open);
    w.hub.reset();w.testUser={id:"guest",is_anonymous:true};
    assert.equal($("#numeric").open,false);
    await click("#dailyHubModeButton");
    assert.equal($(".dh-trivia button").textContent,"Sign in");
    assert.equal(w.calls.filter(c=>c.account==="alice"&&c.p_action==="start").length,2);
    assert.equal(w.calls.filter(c=>c.account==="guest").length,0);
    // No daily callback or personal result should survive a change of account.
    w.hub.reset();w.testUser={id:"charlie",is_anonymous:false};
    w.pauseRequest=true;
    $("#dailyHubModeButton").click();await tick();
    const unblock=w.resumeRequests;assert.equal(unblock.length,2);
    w.hub.reset();w.pauseRequest=false;w.testUser={id:"dana",is_anonymous:false};
    unblock.forEach(resolve=>resolve());
    await tick();
    assert.equal($("#dhBody").children.length,0);
  }finally{
    w.hub?.reset();dom.window.close();
    for(const [key,descriptor] of restore)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
  }
});

test("calendar handles the first release, UTC year boundary, retry and account changes",async()=>{
  const dom=new JSDOM(source,{runScripts:"outside-only"});
  const w=dom.window,$=id=>w.document.getElementById("dh"+id);
  const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  try{
    w.eval(readFileSync(resolve(root,"daily-practice.js"),"utf8"));
    let today="2026-12-30",fail=false,changed=0;
    const entry={day:"2026-12-31",mode:"trivia",ranked:false,practised:true,score:450,run_no:1};
    const read=async({p_month})=>fail?{error:true}:{data:{
      first_day:"2026-12-30",today,month:p_month??today.slice(0,7)+"-01",
      entries:today>entry.day?[entry]:[]
    }};
    const create=reader=>w.TriviaRushPractice.create({
      today:()=>today,canPlay:()=>true,read:reader,refresh:()=>changed++,play:()=>assert.fail("No run requested")
    });
    const calendar=create(read);
    await calendar.sync();
    $("ArchiveOpen").click();
    assert.match($("SelectedDay").textContent,/tomorrow at 00:00 UTC/);
    assert.equal($("SelectedDay").querySelector("[data-mode]"),null);
    assert.equal($("Dates").querySelector('[data-date="2026-12-31"]').disabled,true);
    assert.ok($("Earlier").disabled&&$("Later").disabled);
    calendar.reset();
    today="2027-01-01";
    await calendar.sync();
    const yesterday=$("Week").querySelector(".dh-practice-mark").closest("button");
    assert.equal(yesterday.querySelector(".dh-ranked-mark"),null);
    assert.equal(yesterday.disabled,false);
    fail=true;
    yesterday.click();await tick();
    assert.match($("ArchiveNotice").textContent,/Retry/);
    fail=false;
    $("ArchiveNotice").querySelector("button").click();await tick();
    assert.equal($("MonthTitle").textContent,"December 2026");
    assert.match($("SelectedDay").textContent,/Last practice · 450 pts/);
    assert.equal($("SelectedDay").querySelectorAll("[data-mode]").length,1);
    $("Later").click();await tick();
    assert.equal($("MonthTitle").textContent,"January 2027");
    assert.equal($("SelectedDay").querySelector("[data-mode]"),null);
    calendar.reset();
    let finish;
    const pending=create(()=>new Promise(resolve=>{finish=resolve;}));
    const waiting=pending.sync(entry.day);
    pending.reset();
    finish(await read({p_month:null}));
    await waiting;
    assert.equal($("Archive").open,false);
    assert.equal($("Dates").childElementCount,0);
    assert.equal($("ArchiveOpen").hidden,true);
    assert.equal(changed,0);
  }finally{w.close();}
});
