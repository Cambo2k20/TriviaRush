import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";
import { startLocalServer } from "./serve-local.mjs";
import { checkClimbFocus } from "./climb-focus-checks.mjs";

// Local release build, fictional server responses and static Solo/duel states.
// No sign-in, sound playback, real scores or transactions.
const shots = process.env.MOBILE_PLAY_SHOTS;
if (shots) await mkdir(shots, { recursive:true });
process.env.TRIVIA_RUSH_LOCAL_SUPABASE_URL = "http://127.0.0.1:54321";
process.env.TRIVIA_RUSH_LOCAL_SUPABASE_KEY = "mobile-layout-only";
const { server, url } = await startLocalServer({port:0});
let browser;
try {
  browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {channel:"chrome"}),
    headless:true,args:["--mute-audio","--disable-gpu","--disable-background-networking"]
  });
  const page = await browser.newPage({viewport:{width:390,height:704},locale:"en-GB",
    isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:"reduce",serviceWorkers:"block"});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror",e=>errors.push(e.stack));
  await page.route("**/*",route=>{
    const path = new URL(route.request().url());
    if (path.origin !== url) return route.abort();
    if (route.request().resourceType()==="script" &&
        !/^\/(runtime-config|mode-navigation|leda-host|voice-player|match-audio|sound-controls|server-membership|progression-ui|category-progression-ui|wallet-ui|the-climb|party-(history|competition|social|rush)|daily-server|unified-shell)\.js$/.test(path.pathname)) {
      return route.fulfill({contentType:"application/javascript",body:""});
    }
    return route.continue();
  });
  await page.goto(url);
  await page.evaluate(()=>{
    document.documentElement.dataset.discordHost="activity";
    document.documentElement.dataset.discordLayout="focused";
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.copied=text;}}});
    const sdk={guildId:"test",instanceId:"test",commands:{},subscribe(){}};
    const getContext=()=>({user:{id:"test",is_anonymous:false},sdk});
    const question={prompt:"Which mountain range separates the Iberian Peninsula from the rest of Europe?",
      options:["The Alps","The Pyrenees","The Carpathians"],difficulty:"hard"};
    const reward={pending:false,total:72,items:[
      {reason:"rush_finish",amount:20},{reason:"rush_hit",amount:12,units:6},
      {reason:"rush_win",amount:15},{reason:"first_win",amount:25}]};
    const xp={status:"credited",source_kind:"party_rush",total_xp_awarded:100,
      categories:["Geography","Science","History"].map((label,i)=>({label,xp_awarded:i?30:40,
        level_before:1,level_after:2,unlocked_titles:i?[]:["World Traveller"]}))};
    window.game=window.createPartyRush({getContext,request:async({p_action,p_pick})=>{
      const d=window.state;
      // Render the joining state before a new question or a resumed result.
      if (p_action==="v2:join" && ["question","final"].includes(d.phase)) document.querySelector("#partyStage").getBoundingClientRect();
      if (p_action==="v2:view") window.views++;
      else window.actions.push([p_action,p_pick]);
      if (p_action==="v2:answer" || p_action==="v2:suggest") d.mine=p_pick;
      if (p_action==="v2:suggest") d.climb.suggestions[d.me]=p_pick;
      if (p_action==="v2:again" || p_action==="v2:withdraw") {
        d.rematch.mine=p_action==="v2:again";
        d.rematch.ready=d.rematch.mine?2:1;
      }
      return {data:structuredClone(d)};
    }});
    window.begin=({tie=false,mode="rush",phase="question",n=4,me=1,picker=1,watch=false,long=false,receipt="full"})=>{
      window.game.reset(false);
      window.actions=[];
      window.views=0;
      const climb=mode==="climb";
      const final=phase==="final";
      window.state={phase,mode,step:mode+phase,host:1,me,picker,number:final?9:7,
        best_of_three:!climb,category:"Geography",question:long?{...question,
          prompt:"Which of these very long example choices should remain readable when a category, question and all three answers need several lines on a narrow phone?",
          options:[0,1,2].map(i=>"Example "+(i+1)+" with multiple words and a long label that must wrap cleanly")} : question,
        server_now:new Date().toISOString(),deadline:new Date(Date.now()+(final?30000:climb?45000:15000)).toISOString(),
        players:Array.from({length:n},(_,i)=>({
          name:["Alex","Maya","Casey","Sam"][i]||"Guest "+(i+1),seat:i+1,online:true,level:8,
          playing:!(watch && me===i+1),ready:true,rank:i+1,rounds_won:i===0?2:i===1?1:0,
          round_score:450-i*15,score:1480-i*75,hits:6,streak:2,stats:{best:4,quick:1645},
          title:"Protector of the Realm",...(tie?{name:"Long player alias "+i,rank:1,score:1480,rounds_won:0}:{})})),
        ...(climb?{climb:{target:1000,points:500,safe:100,suggestions:{2:1,3:2},
          removed:[],used:[],checkpoints:[4,8],ladder:[10,20,50,100,250,500,1000,2000,5000,10000,50000,100000],
          result:final?"bank":null},coin_preview:{eligible:true,target:50,bank:40,safe:20}}:{}),
        ...(final?{rematch:{mine:false,ready:1,total:n},category_xp:xp,
          reward:({full:reward,pending:{pending:true},zero:{pending:false,total:0,items:[],notice:"participation"}})[receipt]}:{})};
      window.game.open();
    };
    window.daily=window.createDailyServerChallenge({getContext,request:async()=>({data:{
      status:"playing",day:"2026-12-25",timed:true,board:[],server_now:new Date().toISOString(),
      deadline:new Date(Date.now()+15000).toISOString(),resets_at:new Date(Date.now()+60000).toISOString(),
      question:{...question,category:"Geography",position:1}}})});
    const id=s=>document.getElementById(s);
    window.screenFixture=screen=>{
      document.querySelectorAll(".screen").forEach(node=>node.classList.toggle("active",node.id===screen));
      const card=id(screen);
      const setText=values=>Object.entries(values).forEach(([key,text])=>{id(key).textContent=text;});
      if (screen.endsWith("ameScreen")) {
        setText({questionText:question.prompt,categoryBadge:"Geography",scoreValue:"1,235",bestStreakTotal:"4",questionNumber:"8",
          streakValue:"3",timerValue:"19",duelSelfScore:"945",duelOpponentName:"Maya",
          duelOpponentScore:"870",duelTimerValue:"19",duelPhaseLabel:"LIVE",duelQuestionText:question.prompt,
          duelCategoryBadge:"Geography",duelQuestionNumber:"7"});
        id("leaveDuelButton").hidden=false;
        card.querySelector(".question-card").scrollTop=0;
        card.querySelector(".answer-grid").replaceChildren(...question.options.map((option,i)=>{
          const b=document.createElement("button");
          b.className="answer-button";
          const letter=document.createElement("span"), text=document.createElement("span");
          letter.className="answer-key";
          letter.textContent="ABC"[i];
          text.textContent=option;
          b.append(letter,text);
          return b;
        }));
      } else {
        setText({replayTarget:"Target: beat 1,340 points",resultTopic:"Geography · Solo Rush",finalScore:"1,340",resultComparison:"New personal best!",
          correctTotal:"8",incorrectTotal:"1",passedTotal:"1",resultXp:"+80 XP",playAgainButton:"Play Geography again",
          duelResultTitle:"You won!",duelResultMessage:"The match is complete.",duelFinalSelfScore:"1,340",
          duelFinalOpponentName:"Maya",duelFinalOpponentScore:"1,220"});
        card.querySelector(".review-link").hidden=false;
        (card.querySelector(".result-details") || card.querySelector(".result-card")).scrollTop=0;
        const receipt=screen==="resultsScreen" ? {pending:false,total:10,items:[{reason:"solo_finish",amount:10}]} :
          {pending:false,total:20,items:[{reason:"duel_win",amount:20}]};
        window.renderRushReward(card.querySelector(".wallet-result"),receipt);
      }
    };
  });
  const at=selector=>page.locator(selector);
  const settle=()=>page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  });
  const capture=async name=>{
    await settle();
    if (shots) await page.screenshot({path:shots+"/"+name+".png",scale:"css"});
  };
  async function begin(options={}) {
    await page.evaluate(opts=>window.begin(opts),options);
    await at("#partyStage .pr-body h2").waitFor();
    await settle();
  }
  async function size(width,height,scale=100,top=48,bottom=34) {
    await page.setViewportSize({width,height});
    await page.evaluate(({scale,top,bottom})=>{
      const root=document.documentElement.style;
      root.fontSize=scale+"%";
      root.setProperty("--discord-safe-area-inset-top",top+"px");
      root.setProperty("--discord-safe-area-inset-bottom",bottom+"px");
    },{scale,top,bottom});
    await settle();
  }
  // Playwright clicks scroll automatically. Hit-test before interacting so a
  // partly clipped button or sticky header cannot pass as a visible target.
  async function visible(selector,minHeight=44) {
    const report=await at(selector).evaluateAll((nodes,min)=>nodes.map(node=>{
      const b=node.getBoundingClientRect();
      const hit=(x,y)=>node.contains(document.elementFromPoint(x,y));
      const ok=b.width>0 && b.height>=min && b.x>=0 && b.y>=0 && b.right<=innerWidth+1 && b.bottom<=innerHeight+1 &&
        hit(b.x+b.width/2,b.y+b.height/2) && hit(b.x+b.width/2,b.bottom-3) && hit(b.x+b.width/2,b.top+3);
      return ok ? null : [node.textContent.trim(),b.x,b.y,b.width,b.height,innerWidth,innerHeight];
    }),minHeight);
    assert.ok(report.length && report.every(r=>r===null),selector+" "+JSON.stringify(report));
  }
  async function noOverflow(selector) {
    const bad=await at(selector).evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+1)
      .map(n=>[n.id||n.className,n.scrollWidth,n.clientWidth,innerWidth]));
    assert.deepEqual(bad,[],selector+" "+JSON.stringify(bad));
  }
  async function checkKeys() {
    assert.equal(await at(".screen.active .answer-button").count(),3);
    assert.ok(await at(".screen.active .answer-button").evaluateAll(nodes=>nodes.every(node=>
      node.firstElementChild.getBoundingClientRect().right+4 < node.lastElementChild.getBoundingClientRect().left)));
  }
  const partyControls="#partyDialog, #partyStage, #partyStage .pr-body, #partyStage button";
  const playControls=".screen.active, .screen.active .question-card, .screen.active .answer-button, .screen.active .game-actions";
  const partyClock="#partyStage .pr-time";
  const answers="#partyStage .pr-option";
  const again="[data-party=again]", back="[data-party=back]", bank="[data-party=bank]";
  const reset=()=>page.evaluate(()=>window.game.reset(false));
  const screen=async id=>{await page.evaluate(id=>window.screenFixture(id),id);await settle();};
  const daily=async()=>{
    await page.evaluate(()=>document.querySelector("[data-open-daily]").click());
    await at("#dailyOptions button").first().waitFor();
    await settle();
  };
  // Sample each new strip inside the mutation callback. By the time begin()
  // finishes waiting for fonts and frames, the initial overflow can be gone.
  async function checkFirstLayout(width,height,top,bottom,reducedMotion) {
    await size(width,height,100,top,bottom);
    const modes=Array.from({length:10},()=>["climb","rush"]).flat();
    const samples=await page.evaluateHandle(()=>{
      const dialog=document.querySelector("#partyDialog");
      const stage=document.querySelector("#partyStage");
      const layouts=[];
      let previous;
      const observer=new MutationObserver(()=>{
        const strip=stage.querySelector(".pr-meta");
        if (!strip || strip===previous || dialog.dataset.phase!=="question") return;
        previous=strip;
        const box=stage.getBoundingClientRect(), bar=strip.getBoundingClientRect();
        layouts.push({
          mode:dialog.dataset.mode, padding:getComputedStyle(stage).paddingInlineStart,
          margin:getComputedStyle(strip).marginInlineStart,
          visible:bar.width>0 && bar.height>0, left:bar.left-box.left, right:bar.right-box.right, top:bar.top,
          stage:stage.scrollWidth-stage.clientWidth, dialog:dialog.scrollWidth-dialog.clientWidth
        });
      });
      observer.observe(stage,{childList:true});
      return {observer,layouts};
    });
    const settledTops=[];
    for (const mode of modes) {
      await begin({mode});
      settledTops.push(await at("#partyStage .pr-meta").evaluate(strip=>strip.getBoundingClientRect().top));
    }
    const layouts=await samples.evaluate(({observer,layouts})=>{
      observer.disconnect();
      return layouts;
    });
    await samples.dispose();
    const frame=width+"×"+height+" "+reducedMotion;
    assert.deepEqual(layouts.map(row=>row.mode),modes,"One first layout per question "+frame);
    const failures=layouts.filter(row=>!row.visible || row.stage || row.dialog || row.left || row.right);
    assert.equal(failures.length,0,"First question strip "+frame+" "+JSON.stringify(failures.slice(0,2)));
    assert.deepEqual(layouts.map(row=>row.top),settledTops,"Question strip moved vertically "+frame);
    console.log("PASS 10 Climb to Rush switches, first layout",frame,browser.version());
    await reset();
  }
  for (const motion of ["no-preference","reduce"]) {
    await page.emulateMedia({reducedMotion:motion});
    await checkFirstLayout(390,704,48,34,motion);
    await checkFirstLayout(320,640,48,34,motion);
    await checkFirstLayout(844,390,0,20,motion);
  }
  // A direct rejoin into results can otherwise shift Play Again after the
  // first frame. Measure the tap target as it is inserted and once settled.
  for (const [width,height] of [[320,640],[390,704],[844,390]]) {
    await size(width,height,100,height===390?0:48,height===390?20:34);
    for (const mode of ["climb","rush"]) {
      const sample=await page.evaluateHandle(()=>{
        const stage=document.getElementById("partyStage");
        const position=button=>{
          const {x,y,width,height}=button.getBoundingClientRect();
          return [x,y,width,height];
        };
        const result={position};
        const observer=new MutationObserver(()=>{
          const button=stage.querySelector("[data-party=again]");
          if (!button) return;
          result.first=position(button);
          observer.disconnect();
        });
        observer.observe(stage,{childList:true});
        return result;
      });
      await begin({mode,phase:"final"});
      const [first,settled]=await sample.evaluate(({first,position})=>
        [first,position(document.querySelector("#partyStage [data-party=again]"))]);
      await sample.dispose();
      assert.deepEqual(first,settled,"Play Again moved after rejoin at "+width+" in "+mode);
      await reset();
    }
  }
  console.log("PASS stable first rematch position on direct rejoin in both modes");
  for (const [width,height] of [[320,640],[390,704],[390,844]]) {
    const suffix=width===320?"":"-"+height;
    await size(width,height);
    await begin({mode:"climb"});
    await capture("climb"+suffix);
    await visible(partyClock+", .pr-body h2, .cl-strip",1);
    await visible(answers+", [data-party=lock], "+bank+", .cl-lifelines button");
    assert.equal(await at(".cl-lifelines button").count(),3);
    assert.deepEqual(await at(".cl-strip .cl-coins").allTextContents(),["50 coins","40 coins","20 coins"]);
    await noOverflow(partyControls);
    await begin();
    await capture("rush"+suffix);
    await visible(answers);
    await visible(partyClock+", .pr-body h2",1);
    assert.equal(await at("#partyDialog .pr-title, #partyDialog .shop-entry").count(),0);
    await begin({phase:"final"});
    await capture("final"+suffix);
    await visible(again+", "+back);
    await noOverflow(partyControls);
    assert.ok((await at(back).boundingBox()).y<(await at("#partyStage .wallet-result").boundingBox()).y);
    await reset();
    for (const id of ["gameScreen","duelGameScreen","resultsScreen","duelResultsScreen"]) {
      await screen(id);
      await capture(id+suffix);
      if (id.endsWith("ameScreen")) {
        await visible(".screen.active .question-card h2, .screen.active :is(.timer-wrap,.duel-clock)",1);
        await visible(".screen.active .answer-button, .screen.active .game-actions button:not([hidden])");
        await checkKeys();
        await noOverflow(playControls);
        if (id==="gameScreen" && height===844) {
          const firstAnswer = at("#answerGrid .answer-button").first();
          const before = await firstAnswer.boundingBox();
          await at("#questionText").evaluate(n=>{n.textContent="Which city is in Spain?";});
          await settle();
          const after = await firstAnswer.boundingBox();
          assert.ok(Math.abs(before.y-after.y)<1, "a shorter question keeps the answer rows in position");
          assert.ok(after.y>height*.36, "use the available phone height");
        }
      } else {
        await visible(".screen.active .result-actions button");
        await noOverflow(".screen.active .result-card, .screen.active .result-details");
        const y=async selector=>(await at(".screen.active "+selector).boundingBox()).y;
        assert.ok(await y(".wallet-result")>await y(".result-actions"));
        const wallet = await at(".screen.active .wallet-result").innerText();
        assert.match(wallet,id==="resultsScreen" ? /\b10 Rush Coins/i : /\b20 Rush Coins/i);
        assert.doesNotMatch(wallet,/first win/i);
        if (id==="resultsScreen") assert.ok(await y("#resultXp")>await y(".result-actions"));
      }
    }
    await daily();
    await capture("daily"+suffix);
    await visible("#dailyTimer, #dailyPrompt",1);
    await visible("#dailyOptions button, #dailyClose");
    await noOverflow("#dailyServerDialog, #dailyOptions");
    await at("#dailyClose").tap();
  }
  const poll=async()=>{
    const before=await page.evaluate(()=>{
      const n=window.views;
      document.dispatchEvent(new Event("visibilitychange"));
      return n;
    });
    await page.waitForFunction(n=>window.views>n,before);
    await settle();
  };
  const actions=()=>page.evaluate(()=>window.actions.filter(([kind])=>kind!=="v2:join"));
  const tap=async selector=>{ await at(selector).tap(); await settle(); };
  await checkClimbFocus({page,begin,poll,actions,size});
  await size(320,640);
  await begin({n:2});
  // Two taps in one event loop. Only the first choice may reach the server.
  await at(answers).evaluateAll(buttons=>{ buttons[1].click(); buttons[2].click(); });
  await at(".pr-option.selected").waitFor();
  await poll();
  assert.equal(await at(".pr-option:disabled").count(),3);
  assert.deepEqual(await actions(),[["v2:answer",1]]);
  await page.evaluate(()=>{
    Object.assign(window.state,{phase:"reveal",step:"reveal"});
    window.state.question={...window.state.question,answer:"The Pyrenees"};
    Object.assign(window.state.players[0],{choice:1,points:145,ms:7851});
    Object.assign(window.state.players[1],{choice:0,points:0,ms:3542});
  });
  await poll();
  assert.match(await at(".pr-option.right").innerText(),/Pyrenees/);
  assert.match(await at("#partyStage [role=status]").innerText(),/145/);
  await capture("reveal");
  await begin({mode:"climb"});
  const positions=()=>at(answers).evaluateAll(bs=>bs.map(b=>b.getBoundingClientRect().y));
  const original=await positions();
  await tap(answers+":first-child");
  await tap(answers+":last-child");
  assert.deepEqual(await positions(),original);
  assert.match(await at("[data-party=lock]").innerText(),/Lock in C/);
  await capture("selected");
  for (const kind of ["bank","fifty","chance","swap"]) {
    await tap("[data-party="+kind+"]");
    await visible("[data-party=confirm], [data-party=cancel]");
    if (kind==="bank") {
      assert.match(await at("#partyStage [role=status]").innerText(),/40 Rush Coins/);
      await capture("bank");
    }
    await tap("[data-party=cancel]");
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.party),kind);
    await visible("[data-party="+kind+"]");
  }
  await tap("[data-party=lock]");
  assert.deepEqual(await actions(),[["v2:suggest",0],["v2:suggest",2],["v2:lock",2]]);
  await begin({mode:"climb",me:2});
  await tap(answers+":first-child");
  await tap(answers+":last-child");
  assert.equal(await at(".cl-lifelines button:disabled").count(),3);
  assert.equal(await at("[data-party=lock], "+bank).count(),0);
  assert.deepEqual(await actions(),[["v2:suggest",0],["v2:suggest",2]]);
  for (const mode of ["rush","climb"]) {
    await begin({mode,me:4,watch:true});
    assert.equal(await at(".pr-option:disabled").count(),3);
    assert.equal(await at(".cl-coins, "+bank+", [data-party=lock]").count(),0);
    await begin({mode,phase:"final",me:4,watch:true});
    assert.equal(await at("#partyStage .wallet-result, #partyStage .pr-mastery, "+again+", "+back).count(),0);
  }

  await begin({phase:"final",receipt:"pending"});
  const receipt="#partyStage .wallet-result";
  assert.match(await at(receipt).innerText(),/Rewards pending/);
  const location=await at(again).boundingBox();
  await page.evaluate(()=>{
    window.state.reward={pending:false,total:0,items:[],notice:"participation"};
  });
  await poll();
  assert.match(await at(receipt).innerText(),/No Rush Coins/);
  assert.deepEqual(await at(again).boundingBox(),location);
  await page.evaluate(()=>{delete window.state.reward;});
  await poll();
  assert.equal(await at(receipt).count(),0);
  assert.deepEqual(await at(again).boundingBox(),location);
  await begin({phase:"final"});
  await at(again).focus();
  await page.keyboard.press("Enter");
  const withdraw="[data-party=withdraw]";
  await at(withdraw).waitFor();
  await visible(withdraw+", "+back);
  assert.equal(await at(".pr-ready").innerText(),"2 / 4 ready");
  assert.ok(await at(withdraw).evaluate(b=>b===document.activeElement));
  await capture("withdraw");
  await tap(withdraw);
  assert.equal(await at(".pr-ready").innerText(),"1 / 4 ready");
  await tap(".pr-copy button");
  const copied=await page.evaluate(()=>window.copied);
  assert.match(copied,/Party Rush/);
  assert.doesNotMatch(copied,/Alex|Maya|XP|coins|Protector|Traveller|Pyrenees|Geography/i);
  await poll();
  assert.equal(await at(receipt).count(),1);
  assert.deepEqual(await actions(),[["v2:again",null],["v2:withdraw",null]]);
  await begin({phase:"final",tie:true,n:16});
  await visible(again+", "+back);
  assert.match(await at("#partyStage").innerText(),/Long player alias 15/);
  await noOverflow(partyControls);
  await begin({phase:"final",mode:"climb"});
  await visible(again+", "+back);
  await reset();

  // Reading a long card is allowed to take a scroll. The clock and last
  // available action must both be in view, including with enlarged text.
  const reach=async (selector,clock)=>{
    await at(selector).evaluate(b=>b.scrollIntoView({block:"nearest"}));
    await settle();
    await visible(selector);
    await visible(clock,1);
  };
  for (const [w,h] of [[320,640],[844,390]]) {
    await size(w,h,125,h===390?0:48,h===390?20:34);
    await begin({phase:"final"});
    await capture("replay-"+w);
    await visible(again+", "+back);
    await reset();
    for (const id of ["resultsScreen","duelResultsScreen"]) {
      await screen(id);
      await capture(id+"-large-"+w);
      await visible(".screen.active .result-actions button");
      const button=await at(".screen.active .result-actions").boundingBox();
      assert.ok(Math.abs(button.x+button.width/2-w/2)<2, id+" action group should be centred");
    }
    await begin({mode:"climb",long:true});
    await page.evaluate(()=>{
      Object.assign(window.state.climb,{points:50000,target:100000,safe:2000});
      Object.assign(window.state.coin_preview,{bank:85,target:150,safe:40});
    });
    await poll();
    await noOverflow(partyControls);
    await reach("[data-party=swap]",partyClock);
    await capture("long-"+w);
    await tap("[data-party=swap]");
    await visible("[data-party=cancel], [data-party=confirm]");
    await tap("[data-party=cancel]");
    await visible("[data-party=swap]");
    await tap(bank);
    await visible("[data-party=confirm], [data-party=cancel]");
    assert.match(await at("#partyStage [role=status]").innerText(),/85 Rush Coins/);
    await tap("[data-party=cancel]");
    await reset();
    for (const id of ["gameScreen","duelGameScreen"]) {
      await screen(id);
      await page.evaluate(()=>{
        const card=document.querySelector(".screen.active .question-card");
        card.querySelector("h2").textContent+=" Another line for an unusually long question with several clauses.";
        for (const answer of card.querySelectorAll(".answer-button")) answer.lastChild.textContent+=" with a much longer answer that needs to wrap";
      });
      await noOverflow(playControls);
      await capture(id+"-large-"+w);
      await checkKeys();
      await reach(".screen.active .answer-button:last-child",".screen.active :is(.timer-wrap,.duel-clock)");
    }
    await daily();
    await reach("#dailyOptions button:last-child","#dailyTimer");
    await noOverflow("#dailyServerDialog, #dailyOptions");
    await capture("daily-large-"+w);
    await page.evaluate(()=>window.daily.reset());
  }
  await size(390,704);
  await screen("resultsScreen");
  await page.evaluate(()=>{
    document.getElementById("retrySaveButton").hidden=false;
    document.getElementById("resultMessage").textContent="Score couldn’t be saved. Try again below.";
    document.getElementById("playAgainButton").textContent="Play Marvel Cinematic Universe again";
  });
  await visible("#retrySaveButton, #playAgainButton");
  await at("#playAgainButton").focus();
  for (const width of [760,1024,1280,759,390]) {
    await size(width,800,100,0,0);
    assert.equal(await at("#resultsScreen .result-details .result-actions").count(),Number(width<760));
    assert.equal(await at("#resultsScreen .result-actions, #duelResultsScreen .result-actions").count(),2);
    assert.equal(await page.evaluate(()=>document.activeElement.id),"playAgainButton");
    assert.equal(await at("#duelResultsScreen .duel-final-scores + .result-actions").count(),Number(width<760));
  }
  assert.deepEqual(errors,[]);
  console.log("PASS mobile play, timers, answer locks, captain controls, private results and replay");
} finally {
  await browser?.close();
  server.close();
}
