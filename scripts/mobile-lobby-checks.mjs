import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

// Use the release HTML, local fonts and real controls. Never call Discord,
// fetch player data or start a purchase to create comparison screenshots.
export async function checkMobileLobby(browser, url) {
  const shots = process.env.MOBILE_LOBBY_SHOTS;
  if (shots) await mkdir(shots, { recursive:true });
  const page = await browser.newPage({ viewport:{width:390,height:704}, locale:"en-GB",
    isMobile:true, hasTouch:true, deviceScaleFactor:2, reducedMotion:"reduce", serviceWorkers:"block" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", e=>errors.push(e.message));
  await page.route("**/*", route=>{
    const path = new URL(route.request().url());
    if (path.origin !== url) return route.abort();
    if (route.request().resourceType()==="script" &&
        !/^\/(match-audio|sound-controls|voice-player|leda-host|server-membership|shop|cosmetics|the-climb|party-(history|competition|social|rush))\.js$/.test(path.pathname)) {
      return route.fulfill({contentType:"application/javascript",body:""});
    }
    return route.continue();
  });
  await page.goto(url);
  await page.evaluate(()=>{
    document.body.classList.add("trivia-shell-ready");
    document.documentElement.dataset.discordHost="activity";
    document.documentElement.dataset.discordLayout="focused";
    const sdk = {guildId:"test",instanceId:"test",commands:{},subscribe(){}};
    const shop = window.createRushShop({rpc:async()=>({data:{
      spending:false,balance:205,items:[],equipped:{}
    }}),refreshWallet(){}});
    shop.setPlayer("test","Alex");
    const names=["Alex","Maya","Casey","Sam","Ari","River"];
    window.actions=[];
    window.invites=0;
    window.game=window.createPartyRush({
      shop, getContext:()=>({user:{id:"test"},sdk}),
      request:async({p_action,p_pick})=>{
        const d=window.state;
        if (p_action!=="v2:view") window.actions.push([p_action,p_pick]);
        if (p_action==="v2:mode") Object.assign(d,{vote:p_pick,votes:[1,1],mode:"climb"});
        if (p_action==="v2:watch" || p_action==="v2:play") {
          d.players[d.me-1].ready=p_action==="v2:play";
          d.host=2;
        }
        if (window.expired) return {error:{code:"PT410"}};
        return {data:structuredClone(d)};
      },
      social:async p=>{
        window.actions.push([p.p_action,p.p_seat]);
        window.state.players[p.p_seat-1].friend="friends";
        return {data:{friend:"friends"}};
      },
      competition:async()=>({data:{me:{},last_win:{names:["Maya"],score:1596},weekly:[],
        week_start:"2026-12-21T00:00:00Z",week_end:"2026-12-28T00:00:00Z"}}),
      history:async()=>({data:{games:[]}})
    });
    window.begin=({n=4,me=1,host=1,picker=2,invite=true,expandedText=false,duel=false,watch=false})=>{
      window.game.reset(false);
      window.expired=false;
      const root=document.documentElement.style;
      root.fontSize=expandedText?"125%":"100%";
      root.setProperty("--discord-safe-area-inset-top",expandedText?"48px":"0px");
      root.setProperty("--discord-safe-area-inset-bottom",expandedText?"34px":"0px");
      sdk.commands.openInviteDialog=invite ? ()=>{window.invites++;} : null;
      window.state={phase:"lobby",step:"lobby",mode:"rush",host,me,number:0,
        best_of_three:true,server_now:new Date().toISOString(),next_picker:picker,
        votes:[Math.max(1,n-1),n>2?1:0],vote:0,solo_stats:{},
        players:Array.from({length:n},(_,i)=>({
          name:names[i] || "Guest "+(i+1),seat:i+1,online:true,level:8,playing:false,
          ready:!(watch && i+1===me),friend:i+1===me?null:i===1?"incoming":"none",
          title:i===0?"Developer’s Nightmare":i===1?"Protector of the Realm":null,
          cosmetics:i===0?{banner:"aurora",frame:"royal_gold"}:i===1?
            {plate:"neon_rush",colour:"violet",frame:"starlight",banner:"galaxy"}:null
        }))};
      if (duel) window.state.invite={name:"River",seconds:60,code:"fixture"};
      window.game.open();
    };
    window.poll=()=>document.dispatchEvent(new Event("visibilitychange"));
  });
  const at=selector=>page.locator(selector);
  const start="[data-party=start]", dialog="#partyDialog", details="#partyDetails";
  const settle=()=>page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  const capture=async name=>{
    if (shots) await page.screenshot({path:shots+"/"+name+".png",scale:"css"});
  };
  async function begin(width,height,options={}) {
    await page.setViewportSize({width,height});
    await page.evaluate(opts=>window.begin(opts),options);
    await at(".shop-entry strong").waitFor();
    await settle();
  }
  async function hit(selector,min=44) {
    const report=await at(selector).evaluate(node=>{
      const r=node.getBoundingClientRect();
      const points=[[r.x+r.width/2,r.y+r.height/2],[r.x+8,r.y+8],[r.right-8,r.bottom-8],
        [r.right-8,r.y+8],[r.x+8,r.bottom-8]];
      return {width:r.width,height:r.height,top:r.top,bottom:r.bottom,
        clear:points.every(([x,y])=>node.contains(document.elementFromPoint(x,y)))};
    });
    assert.ok(report.width>=min && report.height>=min && report.clear,
      selector+" "+JSON.stringify(page.viewportSize())+" "+JSON.stringify(report));
    return report;
  }
  const within=()=>at(dialog).evaluate(d=>d.scrollWidth<=d.clientWidth && d.scrollTop===0);
  const focussed=selector=>at(selector).evaluate(el=>document.activeElement===el);
  for (const [w,h] of [[320,640],[390,704],[390,844]]) {
    for (const expandedText of [false,true]) {
      await begin(w,h,{expandedText});
      await capture("lobby-"+w+"x"+h+(expandedText?"-large":""));
      for (const selector of [".shop-entry","#partyLeave","[data-party=watch]","#partyInvite",details,
        ".pr-mode:first-child",".pr-mode:last-child"]) await hit(selector);
      const box=await hit(start);
      await hit("#partyCount",0);
      assert.equal(await at("#partyCount").textContent(),"4 ready");
      assert.equal(await at(".party-row:visible").count(),4);
      assert.equal(await at(".party-row .pr-title:visible").count(),0);
      for (let i=1;i<=4;i++) {
        const seat='.party-row[data-seat="'+i+'"]';
        await hit(seat+" .pr-inspect");
        const name=at(seat+" strong");
        if (w===390 && !expandedText) assert.ok(await name.evaluate(el=>el.scrollWidth<=el.clientWidth));
        assert.ok(await at(seat+" .pr-avatar").isVisible());
      }
      assert.equal(await at(".pr-host").textContent(),"Host");
      assert.equal(await at('[data-seat="2"] .pr-role').textContent(),"Picks first");
      assert.ok(await within());
      assert.ok(box.bottom<=h-(expandedText?34:0));
      console.log("PASS",w,h,expandedText?"125%":"100%","4 seats, Invite, votes, Start ends",Math.round(box.bottom));
      await at(start).tap();
      assert.deepEqual(await page.evaluate(()=>window.actions.at(-1)),["v2:start",0]);
      await begin(w,h,{expandedText,host:2,picker:3});
      await hit(".pr-hint",0);
      assert.match(await at(".pr-hint").textContent(),/Maya/);
      assert.ok(await within());
    }
  }
  await begin(320,640,{n:1,invite:false,expandedText:true});
  await capture("solo");
  assert.equal(await at("#partyInvite").isVisible(),false);
  assert.equal(await at(start).textContent(),"Start Party Rush solo");
  await hit(start);
  await at(start).tap();
  assert.deepEqual(await page.evaluate(()=>window.actions.at(-1)),["v2:solo",0]);
  await begin(390,704,{n:2});
  await capture("pair");
  await at("#partyInvite").tap();
  assert.equal(await page.evaluate(()=>window.invites),1);
  await at(".pr-mode:last-child").focus();
  await page.keyboard.press("Enter");
  await at('[data-party=start][data-pick="1"]').waitFor();
  assert.ok(await focussed(".pr-mode:last-child"));
  assert.match(await at(start).innerText(),/The Climb/);
  assert.equal(await at(".pr-mode:last-child small").innerText(),"UP NEXT");
  assert.deepEqual(await at(".pr-votes").allTextContents(),["1 vote","✓ You · 1 vote"]);
  assert.equal(await at(".pr-first").count(),0);
  await at("[data-party=watch]").tap();
  await at("[data-party=play]").waitFor();
  assert.equal(await at(".pr-mode:disabled").count(),2);
  await at("[data-party=play]").tap();
  await at(".pr-hint").filter({hasText:/Maya/}).waitFor();
  await page.evaluate(()=>{window.state.host=1;window.poll();});
  await at(start).waitFor();
  assert.ok(await within());
  console.log("PASS solo, invite availability, tie, focus, sit out, join and host transfer");

  await begin(320,640,{picker:1,expandedText:true});
  assert.match(await at(".pr-role.pr-host").innerText(),/Picks first/);
  await hit(start);
  await at(".pr-rules summary").tap();
  await at(".pr-rules summary").focus();
  const before=await at(dialog).evaluate(d=>d.scrollTop);
  await page.evaluate(()=>{window.state.votes=[2,2];window.poll();});
  await at(".pr-votes").first().filter({hasText:/2 votes/}).waitFor();
  assert.ok(await focussed(".pr-rules summary"));
  assert.equal(await at(".pr-rules[open]").count(),1);
  assert.equal(await at(dialog).evaluate(d=>d.scrollTop),before);
  console.log("PASS host picks first and rules keep focus and scroll during a poll");

  await begin(390,704,{n:6,me:6,host:5,picker:4,duel:true});
  assert.deepEqual(await at(".party-row:visible").evaluateAll(els=>els.map(el=>el.dataset.seat)),["1","4","5","6"]);
  assert.match(await at(details).textContent(),/\+2/);
  assert.match(await at(details).getAttribute("aria-label"),/Pending friend request/);
  await hit(".ps-invite button");
  await capture("six");
  await at(details).tap();
  assert.equal(await at(".party-row:visible").count(),6);
  await at(".ps-incoming").tap();
  await at(".ps-controls:visible .ps-challenge").focus();
  const scroll=await at(dialog).evaluate(d=>d.scrollTop);
  await page.evaluate(()=>{window.state.votes=[4,2];window.poll();});
  await at(".pr-votes").first().filter({hasText:/4 votes/}).waitFor();
  assert.ok(await focussed(".ps-controls:visible .ps-challenge"));
  assert.equal(await at(dialog).evaluate(d=>d.scrollTop),scroll);
  await page.keyboard.press("Escape");
  assert.ok(await focussed(".ps-incoming"));
  await at(".ps-incoming").tap();
  await page.getByRole("button",{name:"Accept",exact:true}).tap();
  await at("#partyNotice").getByText(/now friends/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.actions.at(-1)),["accept",2]);
  await at("#partyDetails.has-request").waitFor({state:"hidden"});
  await page.keyboard.press("Escape");
  assert.ok(await focussed(details));
  assert.ok(await at(dialog).isVisible());
  console.log("PASS six seats, pending duel, friend request, focus and scroll across a vote");

  await begin(320,640,{n:16,me:16,host:15,picker:14,expandedText:true});
  await capture("sixteen");
  await hit(details);
  await hit(".pr-hint",0);
  await page.evaluate(()=>{
    window.state.players[15].name="AlexandraTheUnstoppable";
    window.state.players[14].online=false;
    window.state.host=14;
    window.poll();
  });
  await at(".pr-hint").filter({hasText:/Guest 14/}).waitFor();
  await at(".party-row.self .pr-inspect").tap();
  assert.equal(await at(".party-row:visible").count(),16);
  assert.equal(await at(".ps-toggle:visible").count(),14);
  assert.equal(await at('[data-seat="15"] .ps-toggle').count(),0);
  assert.match(await at('[data-seat="15"] > b').innerText(),/Reconnecting/);
  assert.match(await at(".party-row.self strong").innerText(),/AlexandraTheUnstoppable/);
  assert.ok(await at(".party-row.self strong").evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.ok(await at(dialog).evaluate(d=>d.scrollWidth<=d.clientWidth));
  await at(".ps-toggle").last().tap();
  await at(".ps-challenge:visible").tap();
  await at(".ps-panel h2").waitFor();
  await page.keyboard.press("Escape");
  assert.ok(await focussed(".ps-toggle:focus"));
  assert.equal(await at("#partyStandings").count(),1);
  await page.keyboard.press("Escape");
  await page.setViewportSize({width:844,height:390});
  await at(".party-grid > #partyStandings").waitFor();
  assert.equal(await at(details).isVisible(),false);
  await page.setViewportSize({width:390,height:704});
  await at(details).waitFor();
  assert.equal(await at(".party-row:visible").count(),4);
  console.log("PASS 16 seats, long name, last menu, challenge, return to lobby and rotation");

  await begin(390,704,{n:17,me:17,watch:true});
  assert.equal(await at("[data-party=play]").isDisabled(),true);
  assert.equal(await at("[data-party=play]").innerText(),"Party full");
  await at(details).tap();
  await page.evaluate(()=>{
    const d=window.state;
    Object.assign(d,{phase:"question",step:"question",number:1,category:"Geography",
      question:{prompt:"Which river flows through Rome?",options:["Tiber","Seine","Thames"]}});
    for (const p of d.players) Object.assign(p,{playing:p.ready,score:0,hits:0,rounds_won:0,round_score:0});
    window.poll();
  });
  await at(".pr-option").first().waitFor();
  assert.equal(await at(".pr-option:disabled").count(),3);
  assert.equal(await at("#partyDialog .pr-title,.pr-inspect,.shop-entry,[data-rush-banner]").count(),0);
  assert.equal(await at(details).getAttribute("aria-expanded"),"false");
  assert.equal(await at("#partyDetails.has-request").count(),0);
  assert.equal(await at("#partyStage #partyStandings").count(),0);
  assert.match(await at("#partyStage").innerText(),/Watching/);
  await begin(390,704);
  await at(details).tap();
  await capture("expanded");
  await page.evaluate(()=>{window.expired=true;window.poll();});
  await at("[data-party=retry]").waitFor();
  assert.equal(await at(".party-row,.pr-inspect,.shop-entry").count(),0);
  await page.evaluate(()=>{window.expired=false;});
  await at("[data-party=retry]").tap();
  await at(details).waitFor();
  assert.equal(await at(".party-row:visible").count(),4);
  assert.deepEqual(errors,[]);
  console.log("PASS watching on game start, expired session cleanup and rejoin");
  await page.close();
}
