import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {localDatabase} from "./verify-packs.mjs";
import {trivia,estimate} from "./fixture-cards.mjs";

// Exercise the real RPCs over a local Playwright bridge. No external accounts or network.
export async function checkPractice(page){
  const db=await localDatabase();
  try{
    const id=randomUUID();
    await db.query("insert into auth.users(id,is_anonymous) values($1,false)",[id]);
    await db.query("insert into public.profiles(id,display_name) values($1,'Alex')",[id]);
    const today=(await db.query("select (now() at time zone 'UTC')::date::text as day")).rows[0].day;
    const date=n=>new Date(Date.parse(today)-n*86400000).toISOString().slice(0,10);
    const past=date(1);
    const insert=async(mode,day,cards)=>db.query("insert into trivia_private.daily_hub_packs(mode,pack_day,cards) values($1,$2,$3::jsonb)",[mode,day,JSON.stringify(cards)]);
    await insert("trivia",past,trivia);
    await insert("estimate",past,estimate);
    await insert("trivia",date(35),trivia.map((c,i)=>({...c,id:"daily-trivia-"+(400001+i),fact_key:c.fact_key+"-early",prompt:c.prompt+" earlier"})));
    await db.query(`insert into trivia_private.daily_hub_attempts(mode,pack_day,player_id,finished_at,answers)
      values('trivia',$1,$2,$1::date::timestamptz,'[{},{},{},{},{}]')`,[past,id]);
    await page.exposeFunction("practiceRpc",(name,a)=>db.transaction(async tx=>{
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);
      await tx.exec("set local role authenticated");
      const {rows}=name==="calendar"?
        await tx.query("select public.daily_hub_calendar($1) data",[a.p_month]):
        await tx.query("select public.daily_hub_practice($1,$2,$3,$4,$5,$6) data",
          [a.p_mode,a.p_day,a.p_action,a.p_run??null,a.p_position??null,a.p_pick??null]);
      return rows[0];
    }));
    await page.addInitScript(day=>{
      window.fixtureDay=day;
      window.practiceFixture={
        calendar:args=>window.practiceRpc("calendar",args),
        practice:args=>window.practiceRpc("practice",args)
      };
    },today);
    await page.setViewportSize({width:1538,height:920});
    await page.reload();
    await page.waitForFunction(()=>window.fixtureReady&&window.R6?.showDaily);
    await page.evaluate(()=>{
      document.body.classList.add("rush-global-player-active");
      const el=id=>document.getElementById(id);
      el("globalShopButton").hidden=el("globalPlayerBar").hidden=false;
      el("globalPlayerProfile").innerHTML='<span class="rush-player-look"><span class="rush-player-avatar">A</span><span class="rush-player-copy"><span class="rush-player-name">Alex</span><small class="rush-player-title">Quiz Master</small></span></span>';
      el("globalPlayerLevel").textContent="Level 8 · 3,640 XP";
      el("globalPlayerCoins").textContent="12,345";
      const bar=el("globalPlayerProgress").querySelector("progress");
      bar.hidden=false;bar.value=63;
      el("accountButtonText").textContent="Alex";
    });
    const capture=async name=>{
      if(process.env.DAILY_HUB_SCREENSHOTS)await page.screenshot({animations:"disabled",path:process.env.DAILY_HUB_SCREENSHOTS+"/practice-"+name+".png"});
    };
    const archive=page.locator("#dhArchive"),dialog=page.locator("#dailyHubDialog"),numeric=page.locator("#numeric");
    const cell=page.locator(`#dhDates [data-date="${past}"]`),go=mode=>archive.locator(`[data-mode="${mode}"]`);
    await page.locator("#dailyHubModeButton").click();
    await page.locator("#dhWeek .dh-day").first().waitFor();
    await page.locator("#dhArchiveOpen").waitFor();
    await capture("header");
    for(const width of [1538,1280,1024,1000,960,900,768,760]){
      await page.setViewportSize({width,height:920});
      const nav=await page.locator("#modeNavigation").boundingBox(),bar=await page.locator("#globalPlayerBar").boundingBox();
      assert.ok(nav.x+nav.width<=bar.x&&bar.x+bar.width<=width&&Math.abs((nav.y+nav.height/2)-(bar.y+bar.height/2))<5,
        JSON.stringify({width,bar,nav}));
    }
    await page.setViewportSize({width:1538,height:920});
    await page.locator("#dhArchiveOpen").click();
    await page.locator("#dhDates button").first().waitFor();
    if(past.slice(0,7)!==today.slice(0,7)&&!await cell.count())await page.locator("#dhEarlier").click();
    await cell.locator(".dh-ranked-mark").waitFor();
    assert.equal(await cell.locator(".dh-practice-mark").count(),0);
    await page.locator("#dhEarlier").click();
    await page.waitForFunction(month=>!document.querySelector(`#dhDates [data-date="${month}"]`),past);
    await page.locator("#dhLater").click();
    await cell.waitFor();
    await go("trivia").click();
    await dialog.locator(".answer-button").first().waitFor();
    assert.match(await dialog.locator(".dh-top .eyebrow").innerText(),/unranked practice/i);
    await page.locator("#dhClose").click();
    await archive.getByRole("button",{name:/Resume practice/}).click();
    for(let i=0;i<5;i++){
      await dialog.locator(".answer-button").nth(i%3).click();
      await dialog.locator(".answer-button.correct").waitFor();
      await dialog.getByRole("button",{name:i===4?"Results":"Next question",exact:true}).click();
    }
    await dialog.locator(".dh-unranked").waitFor();
    await dialog.getByText("Back to calendar").click();
    await cell.locator(".dh-practice-mark").waitFor();
    assert.equal(await cell.locator(".dh-ranked-mark").count(),1);
    await go("estimate").click();
    await numeric.locator("#gt-lock").waitFor();
    assert.equal(await numeric.locator(".gt-mode").textContent(),"Unranked practice");
    for(let i=0;i<5;i++){
      await numeric.locator("#gt-lock").click();
      await numeric.locator("#gt-next").click();
    }
    await dialog.locator(".dh-unranked").waitFor();
    await capture("result");
    await dialog.getByText("Back to calendar").click();
    await go("estimate").waitFor();
    assert.equal(await archive.locator(".dh-practice-result").count(),2);
    await capture("calendar");
    for(const width of [960,390,320]){
      await page.setViewportSize({width,height:width===320?568:844});
      assert.ok(await archive.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth));
      if(width===390)await capture("mobile");
    }
    await go("trivia").click();
    await dialog.locator(".answer-button").first().waitFor();
    await dialog.locator("#dhClose").click();
    await go("trivia").waitFor();
    assert.equal(await go("trivia").innerText(),"Resume practice");
    await page.locator("#dhArchiveClose").click();
    assert.equal(await page.locator("#dailyHubModeButton").getAttribute("data-ranked"),"0","practice cannot update ranked progress");
    assert.equal(await page.evaluate(()=>window.calls.every(c=>c.p_action==="view")),true);
    await page.evaluate(()=>{window.hub.reset();window.testUser={id:"guest",is_anonymous:true};});
    await page.locator("#dailyHubModeButton").click();
    await page.locator("#dailyHubScreen").getByRole("button",{name:/Sign in/}).first().waitFor();
    assert.equal(await page.locator("#dhArchiveOpen").isVisible(),false);
    assert.equal(await page.locator("#dhDates button").count(),0);
  }finally{await db.close();}
}
