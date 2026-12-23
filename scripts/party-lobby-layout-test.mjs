import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { startLocalServer } from "./serve-local.mjs";

// Render the shipped dialog and styles. No Discord session or remote API.
process.env.TRIVIA_RUSH_LOCAL_SUPABASE_URL = "http://127.0.0.1:54321";
process.env.TRIVIA_RUSH_LOCAL_SUPABASE_KEY = "layout-only";
const { server, url } = await startLocalServer({ port: 0 });
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true,
    args: ["--autoplay-policy=document-user-activation-required"] });
  const page = await browser.newPage({ viewport: { width: 1024, height: 576 }, locale: "en-GB" });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    const path = new URL(route.request().url());
    if (path.origin !== url) return route.abort();
    if (route.request().resourceType() === "script" &&
        !/^\/(match-audio|sound-controls|voice-player|leda-host|server-membership|the-climb|party-(history|competition|social|rush))\.js$/.test(path.pathname)) {
      return route.fulfill({ contentType: "application/javascript", body: "" });
    }
    return route.continue();
  });
  await page.goto(url);
  await page.evaluate(() => {
    const sdk = { guildId: "test", instanceId: "layout", commands: { openInviteDialog() {} },
      subscribe: (_, listener) => { window.updateRoster = listener; } };
    const players = ["Alex","Maya","Casey","Nico","Sam","River"].map((name,i) => ({
      seat:i+1, name, level:12+i, online:true, ready:i<4, playing:false,
      friend:[null,"incoming","outgoing","friends","none","none"][i]
    }));
    const results = players.slice(0,2).map((p,i) => ({
      ...p, playing:true, rank:i+1, you:i===0, rounds_won:2-i, hits:6-i, streak:2, score:1075+15*i,
      best:4, stats:{best:4,quick:1550+100*i}, awards:{}
    }));
    let final=false, again=false, single=false, mode=0;
    window.singlePlayer=()=>{ single=true; };
    const session = players.slice(0,4).map((p,i)=>({
      seat:p.seat, wins:3-i, games:6, best:7-i, accuracy:83-i*8
    }));
    const game = window.createPartyRush({
      getContext: () => ({user:{id:"fixture"},sdk}),
      request: async ({p_action,p_pick}) => {
        if (window.musicQuestion) {
          const q = window.musicQuestion;
          const climb = q.mode === "climb";
          q.deadline ??= new Date(Date.now() + (climb ? 38000 : 8000)).toISOString();
          if (["v2:answer","v2:suggest"].includes(p_action)) q.mine = p_pick;
          if (p_action === "v2:lock") window.musicQuestion = null;
          else return {data:{...q, phase:"question", step:q.mode, host:1, me:1, picker:1, number:1,
            players:results, category:"Geography", best_of_three:true, server_now:new Date().toISOString(),
            question:{prompt:"Which river flows through Rome?",options:["Tiber","Po","Arno"],difficulty:"easy"},
            climb:climb ? {suggestions:{},removed:[],used:[],checkpoints:[4,8],points:0,safe:0,target:10,
              ladder:[10,20,50,100,250,500,1000,2000,5000,10000,50000,100000]} : null}};
        }
        if (single) {
          if (p_action==="v2:mode") mode=p_pick;
          if (p_action==="v2:solo") final=true;
          if (p_action==="v2:back") final=false;
          const phase=final?"final":"lobby";
          return {data:{phase,step:phase,host:1,me:1,mode:mode?"climb":"rush",solo:final,
            players:[final?results[0]:players[0]],number:final?9:0,vote:mode,best_of_three:true,
            solo_stats:{rush:{games:2,best:1075,average:965,hits:12,accuracy:67,streak:4,record:final},
              climb:{games:1,best:2000,average:2000,cleared:8,banked:1,summits:0}},
            server_now:new Date().toISOString()}};
        }
        if (p_action==="v2:start") final=true;
        if (p_action==="v2:again") again=true;
        if (p_action==="v2:withdraw") again=false;
        if (p_action==="v2:back") final=false;
        if (p_action==="v2:view") players[3].level=20;
        const phase=final?"final":"lobby";
        return {data:{phase,step:phase,host:1,me:1,mode:"rush",number:final?9:0,best_of_three:true,
          players:final?results:players, votes:[3,1],vote:0,invite:{name:"River",seconds:60},
          next_picker:3,session:final?session.slice(0,2):session,
          rematch:final?{mine:again,ready:again?1:0,total:2}:null,
          server_now:new Date().toISOString()}};
      },
      competition: async () => ({data:{me:{},last_win:{names:["Maya"],score:1260},weekly:[],
        week_start:"2026-12-21T00:00:00Z",week_end:"2026-12-28T00:00:00Z"}}),
      history: async () => ({data:{games:[{players:results,mode:"rush",questions:9,finished_at:new Date().toISOString()}]}})
    });
    game.open();
  });
  const start = page.locator("[data-party=start]");
  await start.waitFor();
  await page.getByText(/Casey picks the first category/).waitFor();
  await page.evaluate(() => document.fonts.ready);
  const checkVisible = async selector => {
    const visible = await page.locator(selector).evaluate(node => {
      const r = node.getBoundingClientRect();
      return r.width>0 && r.height>0 && r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
        node.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-2));
    });
    assert.ok(visible, selector+" must fit without scrolling");
  };
  for (const selector of ["[data-party=start]",".ps-invite button",".pc-entry","#partyInvite",".party-row:last-child"]) {
    await checkVisible(selector);
  }
  assert.equal(await page.locator(".ps-toggle").count(),5);
  await checkVisible("#partyDialog [data-voice-host]");
  const sound = "#partyDialog [data-audio-settings]";
  const lounge = "#partyDialog [data-lounge]";
  await checkVisible(lounge);
  assert.equal(await page.getAttribute(lounge, "aria-pressed"), "true");
  await checkVisible(sound);
  await page.locator(sound).click();
  await page.locator("#soundDialog[open]").waitFor();
  await page.waitForFunction(() => document.querySelector("#soloMusic").currentTime > 0);
  await page.locator("#soundDialog [data-lounge]").click();
  assert.ok(await page.locator("#soloMusic").evaluate(el => el.paused));
  assert.equal(await page.getAttribute(lounge, "aria-pressed"), "false");
  assert.equal(await page.getAttribute("#startScreen [data-solo-music]", "aria-pressed"), "false");
  assert.equal(await page.locator("#musicVolume").inputValue(), "26");
  await page.keyboard.press("Escape");
  await page.locator("#soundDialog[open]").waitFor({state:"hidden"});
  assert.ok(await page.locator(sound).evaluate(node => node === document.activeElement));
  const stoppedAt = await page.locator("#soloMusic").evaluate(el => el.currentTime);
  await page.locator(lounge).click();
  await page.waitForFunction(t => document.querySelector("#soloMusic").currentTime > t, stoppedAt);
  assert.equal(await page.getAttribute("#resultsScreen [data-solo-music]", "aria-pressed"), "true");
  await checkVisible("[data-party=start]");
  const incoming = page.locator(".ps-incoming");
  await incoming.focus();
  await page.keyboard.press("Enter");
  await page.evaluate(() => window.updateRoster({ participants:[] }));
  await page.getByText("Level 20",{exact:true}).waitFor();
  assert.equal(await incoming.getAttribute("aria-expanded"),"true");
  await page.keyboard.press("Escape");
  assert.equal(await incoming.getAttribute("aria-expanded"),"false");
  assert.equal(await incoming.evaluate(node => node===document.activeElement),true);
  await page.locator(".ps-toggle").last().click();
  await checkVisible(".ps-controls:not([hidden]) .ps-challenge");
  await page.locator("#partyListTitle").click();
  assert.equal(await page.locator(".ps-controls:visible").count(),0);
  for (const [width,height] of [[320,640],[390,844],[712,600],[800,600],[1280,800],[1024,576]]) {
    await page.setViewportSize({width,height});
    assert.ok(await page.locator("#partyDialog").evaluate(d => d.scrollWidth<=d.clientWidth));
    await checkVisible(sound);
    await checkVisible(lounge);
    await checkVisible("#partyLeave");
    await checkVisible("[data-party=start]");
  }
  await page.locator("[data-party=history]").click();
  await page.locator(".ph-game summary").click();
  assert.match(await page.locator(".ph-reason").innerText(),/2–1.*fewer correct answers/);
  await page.locator(".ph-panel .pr-meta button").click();
  await start.click();
  await page.locator(".pr-award").first().waitFor();
  assert.match(await page.locator(".pr-award").first().innerText(),/1,075 pts/);
  assert.match(await page.locator("#partyStage").innerText(),/2–1.*fewer correct answers/);
  await checkVisible("[data-party=again]");
  const standings=page.locator(".pr-session");
  await standings.locator("summary").click();
  assert.equal(await standings.locator("tbody tr").count(),2);
  assert.match(await standings.locator(".self").innerText(),/Alex.*You.*83%/s);
  await page.locator("[data-party=again]").click();
  const withdraw=page.locator("[data-party=withdraw]");
  assert.match(await withdraw.innerText(),/1 \/ 2 ready/);
  assert.equal(await standings.evaluate(el=>el.open),true);
  await withdraw.click();
  assert.match(await page.locator("[data-party=again]").innerText(),/0 \/ 2 ready/);
  for (const [width,height] of [[390,844],[320,640],[800,600],[1024,576]]) {
    await page.setViewportSize({width,height});
    assert.ok(await page.locator("#partyDialog").evaluate(d=>d.scrollWidth<=d.clientWidth),
      "Session standings overflow at "+width);
    await checkVisible("[data-party=again]");
  }
  await page.locator("[data-party=back]").click();
  await start.waitFor();
  await standings.locator("summary").click();
  assert.equal(await standings.locator("tbody tr").count(),4);
  await page.evaluate(()=>window.singlePlayer());
  await page.getByRole("button",{name:"Start Party Rush solo"}).waitFor();
  const stats=page.locator(".pr-solo-stats");
  await stats.locator("summary").click();
  assert.match(await stats.innerText(),/1,075 pts.*67%.*2,000 pts.*8 \/ 12/s);
  for (const [width,height] of [[320,640],[390,844],[1024,576]]) {
    await page.setViewportSize({width,height});
    assert.ok(await page.locator("#partyDialog").evaluate(d=>d.scrollWidth<=d.clientWidth),
      "Solo stats overflow at "+width);
    await checkVisible("[data-party=start]");
  }
  await stats.locator("summary").click();
  await page.locator("[data-party=mode]").nth(1).click();
  await page.getByRole("button",{name:"Start The Climb solo"}).waitFor();
  await page.locator("[data-party=mode]").first().click();
  await page.getByRole("button",{name:"Start Party Rush solo"}).click();
  await page.getByText("New high score!").waitFor();
  assert.doesNotMatch(await page.locator("#partyStage").innerText(),/You win|Champion|ready|rounds won/);
  await checkVisible("[data-party=again]");
  await page.locator("[data-party=back]").click();
  await start.waitFor();
  await page.locator("[data-party=competition]").click();
  await page.getByRole("button",{name:"My stats"}).click();
  await page.locator(".pc-body .pr-solo-stats[open]").waitFor();
  assert.match(await stats.innerText(),/1,075 pts.*2,000 pts/s);
  await page.keyboard.press("Escape");
  await start.waitFor();
  // Drive real playback through party polling. Both fixtures join seven seconds late.
  await page.evaluate(() => {
    window.playedTimers = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(...args) {
      if (this.buffer.duration > 10) {
        const row = { length:this.buffer.duration, loop:this.loop, offset:args[1], remaining:args[2] };
        this.addEventListener("ended", () => { row.ended = true; });
        window.playedTimers.push(row);
      }
      return start.apply(this, args);
    };
    window.musicQuestion = {mode:"rush"};
    window.updateRoster({participants:[]});
  });
  await page.waitForFunction(() => window.playedTimers.length === 1);
  assert.ok(await page.locator("#soloMusic").evaluate(e => e.paused));
  await page.locator("[data-party=answer]").first().click();
  await page.waitForFunction(() => window.playedTimers[0].ended && window.musicQuestion.mine === 0);
  await page.evaluate(() => { window.musicQuestion = {mode:"climb"}; });
  await page.waitForFunction(() => window.playedTimers.length === 2);
  await page.locator("[data-party=suggest]").first().click();
  await page.locator("[data-party=lock]:enabled").waitFor();
  assert.equal(await page.evaluate(() => window.playedTimers[1].ended), undefined);
  await page.locator("[data-party=lock]").click();
  await page.waitForFunction(() => window.playedTimers[1].ended && !document.querySelector("#soloMusic").paused);
  const timers = await page.evaluate(() => window.playedTimers);
  assert.equal(timers.length, 2);
  for (const [i,timer] of timers.entries()) {
    assert.ok(Math.abs(timer.length - [15,45][i]) < .1);
    assert.ok(!timer.loop && timer.offset >= 7 && timer.offset < 12);
    assert.ok(Math.abs(timer.offset + timer.remaining - timer.length) < .1);
  }
  assert.deepEqual(errors,[]);
  console.log("PASS Party Rush and Climb MP3 deadlines, suggestions, early locks and Lounge return in Chrome");
  console.log("PASS 6-player lobby, invitations, mobile layout, placements, history, solo starts and private stats in Chrome");
} finally {
  await browser?.close();
  server.close();
}
