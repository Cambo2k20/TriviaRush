import assert from "node:assert/strict";

export async function checkFriends(browser, installFixture, origin) {
  const page = await browser.newPage({viewport:{width:1366,height:900},reducedMotion:"reduce",serviceWorkers:"block"});
  await installFixture(page);
  await page.addInitScript(() => {
    const names=["CopperSky","River","Skye","Finn","Willow","Highlander","Pine","Iona","Max","Atlas","Atlas","Lumi"];
    const titles=["Quiz Master","On a Roll","Rising Star","Trivia Titan","Streak Seeker","Quiz Master","Speed Demon","Fast Thinker","Mastermind","The Explorer","Trivia Titan","On a Roll"];
    const portraits=["sir_waddles","dj_capybara","medusa","anubis","raccoon_bandit","sharky","cyber_ronin","the_void","aurora","dj_capybara","poseidon","galaxy"];
    const ids=[1234,1233,1229,1576,1236,1235,1237,3142,7231,8217,4806,9108];
    const people=ids.map((n,i)=>({display_name:names[i],title:titles[i],account_number:n,player_id:"fixture"+i,level:18+i,
      friendship_id:"friend"+i,presence_status:i<4?"Online":i===4?"In a game":"Offline",
      cosmetics:{portrait:"portrait_"+portraits[i],banner:"aurora"}}));
    const me=people[0], list=people.slice(1,7), incoming=[people[7]], outgoing=[people[8]];
    const ok=data=>({data,error:null});
    const link="1c9a65ae-f8f2-4c54-a919-4d51fe370982";
    let searchable=null, invitations=[{id:crypto.randomUUID(),mode:"rush",sender:people[2],players:2,expires:new Date(Date.now()+600000).toISOString()}];
    const quiet = location.search === "?quiet";
    if (quiet) {
      list.splice(3);
      for (const p of list) Object.assign(p,{presence_status:"Offline",title:null,cosmetics:{}});
      incoming.length=outgoing.length=invitations.length=0;
    }
    window.friendCalls=[];
    window.fixtureAwards=(method,args)=>{
      if(method==="get_duel_invitations")return ok(quiet?[]:[{match_id:crypto.randomUUID(),host_display_name:"River",host_account_number:1233,duration_seconds:60,room_code:"TEST"}]);
      if(method==="get_notifications")return ok([]);
      if(method==="respond_friend_request"){
        const [p]=incoming.splice(incoming.findIndex(p=>p.friendship_id===args.p_friendship_id),1);
        if(args.p_accept)list.push(p);
        return ok(true);
      }
      if(method==="send_friend_request"){
        window.friendCalls.push(args);
        outgoing.push(people.find(p=>p.account_number===args.p_account_number));return ok("sent");
      }
      if(method!=="friends_hub")return;
      const {p_action:key,p_args:a}=args;
      window.friendCalls.push({key,...a});
      if(key==="dashboard")return ok({me,friends:list,incoming,outgoing,link,invites:invitations,searchable:!!searchable});
      if(key==="inbox")return ok(invitations);
      if(key==="settings"){
        const ask=searchable===null&&a.choice==="first";
        if(a.choice!=="first"||ask)searchable=a.choice==="yes";
        return ok({ask,searchable});
      }
      if(key==="recent")return ok([1,8,9,10].map(i=>({...people[i],played:new Date().toISOString(),mode:"rush"})));
      if(key==="search")return ok(a.kind==="link"?[people[11]]:people.filter(p=>p.display_name===a.query||String(p.account_number)===a.query.replace("#","")));
      if(key==="withdraw"){outgoing.splice(outgoing.findIndex(p=>p.friendship_id===a.id),1);return ok({ok:true})}
      if(key==="decline"){invitations=[];return ok({ok:true})}
      if(key==="invite")return ok({status:"unavailable"});
      return ok([]);
    };
  });
  const click=act=>page.locator('[data-act="'+act+'"]:visible').last().click();
  const view=width=>page.setViewportSize({width,height:width>900?960:844});
  const visible=s=>page.locator(s).first().isVisible();
  const wait=s=>page.locator(s).first().waitFor();
  const check=async label=>{
    await page.evaluate(async()=>document.fonts.ready);
    const bad=await page.evaluate(()=>[...document.querySelectorAll(".tr-friends,.tr-friends *")].filter(el=>el.offsetWidth>0&&el.clientWidth>0&&el.scrollWidth>el.clientWidth+3&&!el.matches("input,svg,svg *")).map(el=>[el.className,el.clientWidth,el.scrollWidth]).slice(0,5));
    assert.deepEqual(bad,[],label);
  };
  const capture=async name=>{
    if(process.env.TR_FRIENDS_CAPTURE)await page.screenshot({path:"artifacts/"+name+".jpg",quality:88});
  };
  try {
    await page.goto(origin);
    await wait("#globalPlayerProfile .rush-player-title");
    await page.locator("#notificationButton").click();
    await wait("#friendsPage .name-consent");
    for(const w of [1366,820,736,390,320]){
      await view(w);await page.waitForTimeout(200);await capture("friends-page-"+w);await check("overview "+w);
    }
    await view(1366);
    await click("choice:yes");
    await wait(".name-saved");await click("manage");
    assert.equal(await page.locator(".ff-toggle").getAttribute("aria-checked"),"true");
    await click("privacy");await click("close");
    await page.locator("#soloModeButton").click();await page.locator("#notificationButton").click();
    await wait("#friendsPage .roster");assert.equal(await visible(".name-consent"),false);
    await click("add");
    assert.equal(await page.locator(".ff-toggle").getAttribute("aria-checked"),"false");
    const field=page.locator("[name=friendSearch]");
    await field.fill("Atlas");await wait("#ffResults .ff-result");
    assert.equal(await page.locator("#ffResults .ff-result").count(),2);
    await capture("friends-find");
    await field.fill("#8217");
    await wait('#ffResults [data-card="8217"]');
    await click("inspect:8217");await click("send:8217");
    await wait('[data-act="withdraw:8217"]');await click("withdraw:8217");
    await click("accept:3142");await wait('#friendsPage .person[data-card="3142"]');
    await click("section:share");await wait(".ff-qr svg");
    const link=await page.locator("[name=shareLink]").inputValue();
    await capture("friends-share");
    await view(320);await check("share 320");await click("section:recent");await wait(".ff-recent");
    await capture("friends-recent-320");await check("recent 320");
    await click("section:requests");await check("requests 320");await click("close");
    await click("pick");await click("select:1229");await click("select:1233");
    await capture("friends-select-320");await check("picker 320");
    await click("invite");await wait("#friendsDialog [data-feedback]:visible");
    assert.deepEqual(await page.evaluate(()=>window.friendCalls.find(c=>c.key==="invite").accounts),[1229,1233]);
    await click("close");await click("tab:notices");await wait(".invite");
    await page.locator("#friendsPage [data-act^='decline:']").first().click();await page.locator("#friendsPage .invite").waitFor({state:"detached"});
    await view(1366);await click("tab:list");await click("live:1576");await wait("#duelConfigDialog[open]");
    assert.equal(await page.locator("#duelInviteAccount").inputValue(),"1576");
    await page.goto(link);await wait("#friendsDialog[open] .hero");
    assert.match(await page.locator("#friendsDialog").innerText(),/Lumi/);
    assert.equal(await page.evaluate(()=>window.friendCalls.some(c=>c.p_account_number)),false);
    await page.clock.install();
    await page.goto(origin);
    await wait("#globalPlayerProfile .rush-player-title");
    await page.locator("#notificationButton").click();
    await wait("#friendsPage .invite");
    await page.clock.fastForward(601_000);
    await page.locator("#friendsPage .invite").waitFor({state:"detached"});
    assert.equal(await page.locator('#friendsPage [data-act^="join:"]').count(),0);
    // Three offline friends with no inbox items used to shrink to a centred card.
    await page.setViewportSize({width:2400,height:1150});
    await page.goto(origin+"?quiet");
    await wait("#globalPlayerProfile .rush-player-title");
    await page.evaluate(()=>document.documentElement.style.fontSize="25px");
    await page.locator("#notificationButton").click();
    await wait("#friendsPage .name-consent");
    await page.evaluate(async()=>document.fonts.ready);
    await capture("friends-offline");
    const verifyRoster=async()=>{
      await wait("#friendsPage .roster");
      assert.equal(await page.locator("#friendsPage .person").count(),3);
      const failures=await page.evaluate(()=>{
        const issues=[];
        const box=sel=>document.querySelector(sel).getBoundingClientRect();
        const header=box(".topbar"), roster=box("#friendsPage .roster");
        const labels=document.querySelectorAll(".topbar :is(.header-action-label,.mode-navigation-label)");
        if([...labels].some(el=>el.offsetWidth))issues.push("extra header labels");
        if(box(".brand").right>box(".header-actions").left+1)issues.push("overlapping logo");
        if(Math.abs(header.left-roster.left)>1||roster.width<header.width*.55)issues.push("narrow or detached roster");
        return issues;
      });
      assert.deepEqual(failures,[]);
    };
    await verifyRoster();
    await click("choice:no");
    await wait(".name-saved");
    await verifyRoster();
    await page.locator("#soloModeButton").click();
    await page.locator("#notificationButton").click();
    await verifyRoster();
    await capture("friends-returning");
    await page.locator('#friendsPage [data-act="section:share"]').click();
    await wait("#friendsDialog .ff-qr svg");
    await click("close");
    await page.locator('#friendsPage [data-act="section:recent"]').click();
    await wait("#friendsDialog .ff-recent");
    await click("close");
    await click("manage");
    assert.equal(await page.locator(".ff-toggle").getAttribute("aria-checked"),"false");
    await click("close");
    await page.evaluate(()=>document.documentElement.style.fontSize="16px");
    for(const w of [1366,820,736,390,320]){
      await view(w);await check("offline "+w);
      if(w>=820)await verifyRoster();
    }
    console.log("PASS Friends screens, consent, requests, invitations, expiry, duel and link preview");
  } finally {await page.close()}
}
