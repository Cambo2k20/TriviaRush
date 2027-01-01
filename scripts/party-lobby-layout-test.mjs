import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { startLocalServer } from "./serve-local.mjs";
import { checkMobileLobby } from "./mobile-lobby-checks.mjs";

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
        !/^\/(match-audio|sound-controls|voice-player|leda-host|server-membership|wallet-ui|category-progression-ui|the-climb|party-(history|competition|social|rush))\.js$/.test(path.pathname)) {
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
      title:["Jedi Master","Protector of the Realm","Developer’s Nightmare","Supercomputer","Corrects Google Maps",null][i],
      friend:[null,"incoming","outgoing","friends","none","none"][i]
    }));
    const results = players.slice(0,2).map((p,i) => ({
      ...p, playing:true, rank:i+1, you:i===0, rounds_won:2-i, hits:6-i, streak:2, score:1075+15*i,
      round_score:350, best:4, stats:{best:4,quick:1550+100*i}, awards:{}
    }));
    let final=false, again=false, single=false, mode=0;
    window.singlePlayer=()=>{ single=true; };
    const session = players.slice(0,4).map((p,i)=>({
      seat:p.seat, wins:3-i, games:6, best:7-i, accuracy:83-i*8
    }));
    const categories = ["Science","History","Sport","Mythology","Art & Literature","Technology",
      "Nature & Animals","Entertainment","Marvel Cinematic Universe","Harry Potter","Star Wars","Game of Thrones"];
    const summit = {
      mode:"climb",phase:"final",step:"summit",host:1,me:1,picker:2,number:12,players:results,
      climb:{result:"summit",points:100000,safe:2000,suggestions:{},checkpoints:[4,8],
        ladder:[10,20,50,100,250,500,1000,2000,5000,10000,50000,100000]},
      rematch:{ready:1,total:2,mine:false},
      reward:{pending:false,total:150,items:[{reason:"climb_12",amount:150}]},
      category_xp:{status:"credited",source_kind:"climb",total_xp_awarded:200,
        categories:categories.map((label,i)=>({label,xp_awarded:[10,15,25][Math.floor(i/4)],
          level_before:9,level_after:i===11?10:9,unlocked_titles:i===11?["Protector of the Realm"]:[]}))}
    };
    const game = window.createPartyRush({
      getContext: () => ({user:{id:"fixture"},sdk}),
      request: async ({p_action,p_pick}) => {
        if (p_action==="v2:back") window.summit=false;
        if (window.summit) return {data:{...summit,server_now:new Date().toISOString()}};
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
          reward:final?{pending:false,total:72,items:[{reason:"rush_finish",amount:20},
            {reason:"rush_hit",amount:12,units:6},{reason:"rush_win",amount:15},{reason:"first_win",amount:25}]}:null,
          category_xp:final?{status:"credited",source_kind:"party_rush",total_xp_awarded:100,
            categories:[{label:"Science",xp_awarded:50,level_before:1,level_after:2,unlocked_titles:["Lab Assistant"]},
              {label:"Entertainment",xp_awarded:50,level_before:1,level_after:1}]}:null,
          next_picker:3,session:final?session.slice(0,2):session,
          rematch:final?{mine:again,ready:again?1:0,total:2}:null,
          server_now:new Date().toISOString()}};
      },
      competition: async () => ({data:{me:{},last_win:{names:["Maya"],score:1260},weekly:[
        {name:"Maya",title:"Protector of the Realm",rank:1,games:6,wins:4,diff:3,average:160},
        {name:"Hidden player",rank:2,games:5,wins:2,diff:-2,average:140}
      ],
        week_start:"2026-12-21T00:00:00Z",week_end:"2026-12-28T00:00:00Z"}}),
      history: async () => ({data:{games:[{players:results,mode:"rush",questions:9,finished_at:new Date().toISOString()}]}})
    });
    game.open();
  });
  const start = page.locator("[data-party=start]");
  // Resizing changes CSS immediately. The media query listener moves the
  // roster on the next rendering update. Measure the correct lobby layout.
  async function resizeLobby(width, height) {
    await page.setViewportSize({width,height});
    await page.waitForFunction(compact =>
      document.querySelector("#partyStandings")?.classList.contains("pr-compact") === compact,
      width <= 710);
  }
  await start.waitFor();
  await page.getByText(/Casey picks the first category/).waitFor();
  await page.evaluate(() => document.fonts.ready);
  async function checkModeArt(selector, expected) {
    const artwork = await page.locator(selector).evaluateAll(marks => Promise.all(marks.map(async mark => {
      const src = getComputedStyle(mark).backgroundImage.match(/^url\("(.+)"\)$/)?.[1];
      if (!src || !mark.offsetWidth || !mark.offsetHeight) throw Error("Missing mode artwork on " + mark.className);
      const image = new Image();
      image.src = src;
      await image.decode();
      return new URL(src).pathname;
    })));
    assert.deepEqual(artwork, expected.map(key => "/icons/modes/" + key + ".svg"));
  }
  await checkModeArt(".pr-mode .pr-mark", ["rush", "climb"]);
  const checkVisible = async selector => {
    // A media query can replace the result controls between finding a node
    // and measuring it. Resolve the selector and hit-test in one browser task.
    const visible = await page.evaluate(selector => {
      const nodes = document.querySelectorAll(selector);
      if (nodes.length !== 1) return false;
      const node = nodes[0];
      const r = node.getBoundingClientRect();
      return r.width>0 && r.height>0 && r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
        node.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-2));
    }, selector);
    assert.ok(visible, selector+" must fit without scrolling");
  };
  for (const selector of ["[data-party=start]",".ps-invite button",".pc-entry","#partyInvite",".party-row:last-child"]) {
    await checkVisible(selector);
  }
  assert.equal(await page.locator(".party-row .pr-title").count(),5);
  assert.equal(await page.locator(".party-row.self .pr-title").innerText(),"Jedi Master");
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
  await page.getByText("Global Lv 20",{exact:true}).waitFor();
  assert.equal(await incoming.getAttribute("aria-expanded"),"true");
  await page.keyboard.press("Escape");
  assert.equal(await incoming.getAttribute("aria-expanded"),"false");
  assert.equal(await incoming.evaluate(node => node===document.activeElement),true);
  await page.locator(".ps-toggle").last().click();
  await checkVisible(".ps-controls:not([hidden]) .ps-challenge");
  await page.locator("#partyListTitle").click();
  assert.equal(await page.locator(".ps-controls:visible").count(),0);
  for (const [width,height] of [[320,640],[390,844],[712,600],[800,600],[1280,800],[1024,576]]) {
    await resizeLobby(width, height);
    assert.ok(await page.locator("#partyDialog").evaluate(d => d.scrollWidth<=d.clientWidth));
    await checkVisible(sound);
    if (width < 760) {
      assert.equal(await page.locator(lounge).isVisible(),false);
      await page.locator(sound).click();
      await checkVisible("#soundDialog [data-lounge]");
      await page.keyboard.press("Escape");
    } else await checkVisible(lounge);
    await checkVisible("#partyLeave");
    await checkVisible("[data-party=start]");
    assert.ok(await page.locator(".party-row .pr-title").evaluateAll(rows=>rows.every(r=>r.scrollWidth<=r.clientWidth)));
  }
  await page.locator("[data-party=history]").click();
  await page.locator(".ph-game summary").click();
  await checkModeArt(".ph-game .pr-mark", ["rush"]);
  assert.match(await page.locator(".ph-reason").innerText(),/2–1.*fewer correct answers/);
  await page.locator(".ph-panel .pr-meta button").click();
  await start.click();
  await page.locator(".pr-award").first().waitFor();
  assert.match(await page.locator("#partyStage .wallet-result").innerText(),/72 Rush Coins/);
  assert.match(await page.locator(".pr-mastery summary").innerText(),/100 category XP.*Lab Assistant/s);
  assert.match(await page.locator(".pr-award").first().innerText(),/1,075 pts/);
  assert.match(await page.locator("#partyStage").innerText(),/2–1.*fewer correct answers/);
  await checkVisible("[data-party=again]");
  const standings=page.locator(".pr-session");
  await standings.locator("summary").click();
  assert.equal(await standings.locator("tbody tr").count(),2);
  assert.equal(await standings.locator(".self .pr-title").innerText(),"Jedi Master");
  assert.equal(await page.locator(".party-row:not(.self) .pr-title").innerText(),"Protector of the Realm");
  assert.match(await standings.locator(".self").innerText(),/Alex.*You.*83%/s);
  await page.locator("[data-party=again]").click();
  const withdraw=page.locator("[data-party=withdraw]");
  assert.match(await withdraw.innerText(),/1 \/ 2 ready/);
  assert.equal(await standings.evaluate(el=>el.open),true);
  await withdraw.click();
  assert.match(await page.locator("[data-party=again]").innerText(),/0 \/ 2 ready/);
  for (const [width,height] of [[390,844],[320,640],[800,600],[1024,576]]) {
    await page.setViewportSize({width,height});
    await page.locator("#partyDialog").evaluate(d=>{d.scrollTop=0;});
    assert.ok(await page.locator("#partyDialog").evaluate(d=>d.scrollWidth<=d.clientWidth),
      "Session standings overflow at "+width);
    await checkVisible("[data-party=again]");
  }
  await page.evaluate(()=>{window.summit=true;});
  await page.getByText("You reached the summit!").waitFor();
  await checkModeArt(".cl-summit", ["climb"]);
  assert.match(await page.locator("#partyStage .wallet-result").innerText(),/150 Rush Coins/);
  assert.match(await page.locator(".pr-mastery summary").innerText(),/200 category XP.*Protector of the Realm/s);
  for (const [width,height] of [[320,640],[390,844],[1280,800],[1024,576]]) {
    await page.setViewportSize({width,height});
    await page.locator("#partyDialog").evaluate(d=>{d.scrollTop=0;});
    await checkVisible("[data-party=again]");
    await page.locator(".pr-mastery summary").click();
    assert.equal(await page.locator(".pr-mastery li").count(),12);
    assert.ok(await page.locator("#partyDialog").evaluate(d=>d.scrollWidth<=d.clientWidth),
      "Summit breakdown overflow at "+width);
    await page.locator(".pr-mastery summary").click();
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
    await resizeLobby(width, height);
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
  assert.equal(await page.locator(".pc-table .pr-title").innerText(),"Protector of the Realm");
  for (const [width,height] of [[320,640],[390,844],[1024,576]]) {
    await page.setViewportSize({width,height});
    assert.ok(await page.locator("#partyDialog").evaluate(d=>d.scrollWidth<=d.clientWidth),
      "Weekly standings overflow at "+width);
  }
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
  assert.equal(await page.locator("#partyDialog .pr-title").count(),0,"No titles during a question");
  assert.ok(await page.locator("#soloMusic").evaluate(e => e.paused));
  await page.locator("[data-party=answer]").first().click();
  await page.waitForFunction(() => window.playedTimers[0].ended && window.musicQuestion.mine === 0);
  await page.evaluate(() => { window.musicQuestion = {mode:"climb"}; });
  await page.waitForFunction(() => window.playedTimers.length === 2);
  assert.equal(await page.locator("#partyDialog .pr-title").count(),0,"No titles during a Climb decision");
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
  console.log("PASS Equipped titles, coin receipts, private XP, unlocks and 12-category summit breakdown in Chrome");
  await page.close();
  await checkMobileLobby(browser, url);
} finally {
  await browser?.close();
  server.close();
}
