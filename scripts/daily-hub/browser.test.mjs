import assert from "node:assert/strict";
import {test} from "node:test";
import {createServer} from "node:http";
import {readFileSync,existsSync} from "node:fs";
import {resolve,extname,sep} from "node:path";
import {chromium} from "playwright-core";
import {spawnSync} from "node:child_process";
import {root,source} from "./fixture.mjs";
import {checkPractice} from "./practice-browser.mjs";
const usable=path=>existsSync(path)&&spawnSync(path,["--version"],{timeout:5000,windowsHide:true}).status===0;
const executable=[process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,"/usr/bin/google-chrome","/usr/bin/chromium"].filter(Boolean).find(usable);
const available=Boolean(executable);
const mime={".html":"text/html",".css":"text/css",".js":"text/javascript",".svg":"image/svg+xml",".woff2":"font/woff2",".png":"image/png"};
test("real Daily Hub, shared Solo card and Give or Take stage (local browser and synthetic server)",{timeout:90000,skip:!available&&"Usable Chromium unavailable"},async()=>{
  const server=createServer((req,res)=>{
    const pathname=decodeURIComponent(new URL(req.url,"http://localhost").pathname);
    if(pathname==="/"){res.writeHead(200,{"Content-Type":"text/html"});res.end(source);return;}
    const file=resolve(root,"."+pathname);
    if(!file.startsWith(root+sep)||!existsSync(file)||!mime[extname(file)]){res.writeHead(404);res.end();return;}
    res.writeHead(200,{"Content-Type":mime[extname(file)]});res.end(readFileSync(file));
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:executable,headless:true,args:["--disable-gpu","--mute-audio","--disable-background-networking"]});
    const page=await browser.newPage({viewport:{width:1440,height:900},timezoneId:"America/Los_Angeles"});
    page.setDefaultTimeout(5000);
    const errors=[];page.on("pageerror",error=>errors.push(String(error)));
    await page.route("**/*",route=>route.request().url().startsWith("http://127.0.0.1:")?route.continue():route.abort());
    await page.goto("http://127.0.0.1:"+server.address().port);
    await page.waitForFunction(()=>window.fixtureReady&&window.R6?.showDaily);
    const nav=page.locator("#dailyHubModeButton"),dialog=page.locator("#dailyHubDialog"),hub=page.locator("#dailyHubScreen");
    await nav.click();await hub.getByRole("button",{name:"Play Daily Trivia"}).first().waitFor();
    assert.equal(await hub.locator(".dh-card").count(),2);
    assert.equal(await dialog.isVisible(),false);
    assert.equal(await nav.getAttribute("aria-current"),"page");
    assert.equal(await page.locator("#modeNavigation button").first().getAttribute("id"),"dailyHubModeButton");
    assert.equal(await nav.locator("time").getAttribute("datetime"),"2026-12-30");
    assert.equal(await nav.locator(".dh-nav-status").textContent(),"30 Dec");
    assert.equal(await hub.locator("#dhToday").innerText(),"Wednesday, 30 December 2026");
    async function checkTabs(){
      for(const width of [320,356,390,521,760,1024,1440]){
        await page.setViewportSize({width,height:840});
        await nav.waitFor({state:"visible"});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
        const layout=await nav.evaluate(el=>{
          const row=el.closest("#modeNavigation");
          const fits=()=>{
            const box=el.getBoundingClientRect(),icon=el.querySelector("time").getBoundingClientRect();
            const status=el.querySelector(".dh-nav-status").getBoundingClientRect();
            return icon.width>0&&icon.left>=box.left&&icon.right<=box.right&&status.right<=box.right&&
              [...row.querySelectorAll("button")].every(b=>b.scrollWidth<=b.clientWidth+1);
          };
          if(!fits())return false;
          if(innerWidth>356)return true;
          // Allow for a non-overlay scrollbar, even on headless browsers without one.
          const previous=row.style.maxWidth;
          row.style.maxWidth="calc(100% - 17px)";
          try{return fits();}finally{row.style.maxWidth=previous;}
        });
        assert.ok(layout,"Numbered calendar and status fit at "+width);
      }
      await page.setViewportSize({width:1440,height:900});
    }
    await checkTabs();
    assert.match(await page.locator("#dhCountdown").innerText(),/^\d\d:\d\d:\d\d$/);
    if(process.env.DAILY_HUB_SCREENSHOTS)await page.screenshot({animations:"disabled",path:process.env.DAILY_HUB_SCREENSHOTS+"/hub-desktop.png"});
    await hub.locator(".dh-trivia").getByRole("button",{name:/Play (Daily Trivia|Give or Take)/}).click();
    assert.equal(await dialog.locator(".answer-button").count(),3);
    assert.equal(await page.locator("#gameScreen #questionText").textContent(),"Question text");
    assert.equal(await page.locator("#questionText").count(),1);
    if(process.env.DAILY_HUB_SCREENSHOTS)await page.screenshot({animations:"disabled",path:process.env.DAILY_HUB_SCREENSHOTS+"/trivia-desktop.png"});
    for(let i=0;i<5;i++){
      await dialog.locator(".answer-button").nth(1).click();
      await dialog.locator(".answer-button.correct").waitFor();
      await dialog.getByRole("button",{name:i===4?"Results":"Next question",exact:true}).click();
    }
    await dialog.getByText("500 points",{exact:true}).waitFor();
    await dialog.locator(".dh-result button").click();
    await hub.locator(".dh-trivia").getByRole("button",{name:"View results"}).waitFor();
    assert.equal(await nav.locator(".dh-nav-status").innerText(),"1/2");
    await checkTabs();
    await hub.locator(".dh-estimate").getByRole("button",{name:/Play (Daily Trivia|Give or Take)/}).click();
    const numeric=page.locator("#numeric");
    await numeric.locator("#gt-lock").waitFor();
    assert.equal(await page.locator("#gt-range").count(),1);
    assert.equal(await numeric.locator(".gt-mode").textContent(),"Daily Give or Take");
    assert.match(await numeric.locator("#gt-roster").textContent(),/Thinking/);
    if(process.env.DAILY_HUB_SCREENSHOTS)await page.screenshot({animations:"disabled",path:process.env.DAILY_HUB_SCREENSHOTS+"/estimate-desktop.png"});
    await numeric.locator("#gt-plus").click();
    await numeric.locator("#gt-minus").click();
    await numeric.locator("#gt-lock").click();
    await numeric.locator("#gt-next").waitFor();
    assert.match(await numeric.locator("#gt-result").textContent(),/51/);
    await numeric.getByRole("button",{name:"Leave",exact:true}).click();
    await hub.locator(".dh-estimate").getByRole("button",{name:"Resume daily"}).waitFor();
    await hub.locator(".dh-estimate").getByRole("button",{name:"Resume daily"}).click();
    await numeric.locator("#gt-next").waitFor();
    await numeric.locator("#gt-next").click();
    await numeric.locator("#gt-lock").waitFor();
    for(let i=1;i<5;i++){
      await numeric.locator("#gt-lock").click();
      await numeric.locator("#gt-next").waitFor();
      await numeric.locator("#gt-next").click();
      if(i<4)await numeric.locator("#gt-lock").waitFor();
    }
    await dialog.getByText("5,000 points",{exact:true}).waitFor();
    await dialog.locator(".dh-result button").click();
    await hub.locator(".dh-estimate").getByRole("button",{name:"View results"}).waitFor();
    assert.equal(await nav.locator(".dh-nav-status").innerText(),"✓");
    await checkTabs();
    await page.locator("#soloModeButton").click();
    await page.locator("#startScreen.active").waitFor();
    assert.equal(await nav.getAttribute("data-ranked"),"2");
    assert.equal(await nav.getAttribute("aria-pressed"),"false");
    await page.evaluate(()=>{window.hub.reset();window.testUser={id:"bob",is_anonymous:false};});
    await page.setViewportSize({width:390,height:844});await nav.click();
    await hub.locator(".dh-trivia").getByRole("button",{name:/Play (Daily Trivia|Give or Take)/}).waitFor();
    if(process.env.DAILY_HUB_SCREENSHOTS)await page.screenshot({animations:"disabled",path:process.env.DAILY_HUB_SCREENSHOTS+"/hub-mobile.png"});
    assert.equal(await hub.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    assert.equal(await page.evaluate(()=>{
      const shell=document.querySelector(".app-shell");
      const dock=document.querySelector("body > .header-actions");
      return Boolean(dock)&&shell.getBoundingClientRect().bottom<=dock.getBoundingClientRect().top+1;
    }),true,"the scroll area must end above the mobile dock");
    await hub.locator(".dh-trivia").getByRole("button",{name:/Play (Daily Trivia|Give or Take)/}).click();
    await dialog.locator(".answer-button").first().waitFor();
    if(process.env.DAILY_HUB_SCREENSHOTS)await page.screenshot({animations:"disabled",path:process.env.DAILY_HUB_SCREENSHOTS+"/trivia-mobile.png"});
    assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    await page.evaluate(()=>{window.failRequest=true;});
    await dialog.locator(".answer-button").first().click();
    await dialog.getByRole("button",{name:"Refresh Dailies"}).click();
    await hub.locator(".dh-trivia").getByRole("button",{name:"Resume daily"}).waitFor();
    await page.locator("#soloModeButton").click();
    await nav.click();await hub.locator(".dh-estimate").getByRole("button",{name:/Play (Daily Trivia|Give or Take)/}).click();
    await numeric.locator("#gt-lock").waitFor();
    assert.equal(await numeric.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    if(process.env.DAILY_HUB_SCREENSHOTS)await page.screenshot({animations:"disabled",path:process.env.DAILY_HUB_SCREENSHOTS+"/estimate-mobile.png"});
    await page.evaluate(()=>{window.hub.reset();window.testUser={id:"guest",is_anonymous:true};});
    assert.equal(await numeric.evaluate(el=>el.open),false);
    await nav.click();await hub.getByRole("button",{name:/Sign in/}).first().waitFor();
    assert.equal(await nav.getAttribute("data-ranked"),"0");
    const all=await page.evaluate(()=>window.calls);
    assert.equal(all.filter(c=>c.p_action==="start"&&c.account==="alice").length,2);
    assert.equal(all.filter(c=>c.account==="guest").length,0);
    await checkPractice(page);
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
