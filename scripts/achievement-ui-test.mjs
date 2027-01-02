import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { JSDOM } from "jsdom";

const html = readFileSync("index.html", "utf8");
const titles = [2,3,5,7,10].map((level,i) => ({
  id:"science_" + level, categoryId:"science", categoryName:"Science",
  name:["Lab Assistant","Researcher","Professor","Mad Scientist","Nobel Laureate"][i], level,
  unlocked:i < 2, currentXp:330, currentLevel:3, requiredXp:[100,300,1000,2100,4500][i]
}));
const achievements = [
  { id:"ach_clean", group:"The Climb", name:"No Assistance Required",
    description:"Reach the summit without using a lifeline.", current:1, target:1, unlocked:true },
  { id:"ach_comeback", group:"Party Rush", name:"Against All Odds",
    description:"Finish the first round alone in last place, then win outright.", current:1, target:1, unlocked:true },
  { id:"ach_wiki", group:"Personal", name:"Walking Wikipedia",
    description:"Reach level 5 in all 16 original categories.", current:7, target:16, unlocked:false }
];
const goals = { day:"2026-12-26", payouts:true, goals:[
  { id:"play", label:"Finish one game", current:1, target:1, coins:5, status:"paid" },
  { id:"knowledge", label:"Answer six correctly", current:3, target:6, coins:10, status:"open" },
  { id:"together", label:"Play twice with friends", current:2, target:2, coins:10, status:"pending" }
]};
const inventory = { titles, achievements, goals, equippedId:"science_3" };
// Exercise the actual IDs and group sizes, including the longest names on a narrow phone.
const catalogue = [...readFileSync("supabase/migrations/20261226015136_achievement_titles.sql","utf8")
  .matchAll(/\('(ach_\w+)',\d+,'([^']+)','([^']+)','([^']+)',(\d+)\)/g)]
  .map(([,id,group,name,description,value]) => {
    const target = Number(value);
    const unlocked = !["ach_enemy","ach_boss","ach_wiki"].includes(id);
    return {id, group, name, description, target, unlocked, current:unlocked ? target : 0};
  });
assert.equal(catalogue.length,20);
const result = { titles:achievements.slice(0,2), goals };
const scripts = ["wallet-ui", "achievement-ui", "mastery-ui", "the-climb", "server-membership", "party-social", "party-competition", "party-rush"];
const ok = data => ({data, error:null});
const until = async test => {
  for (let i = 0; i < 200; i++) {
    if (test()) return;
    await wait(5);
  }
  assert.fail("Timed out waiting for a simulated achievement response.");
};

if (process.argv.includes("--browser")) await browserChecks();
else {
  await integration();
  await reviewAwards();
  for (const mode of ["rush", "climb"]) await rematchTitles(mode);
}

async function reviewAwards() {
  const w = achievementWindow();
  try {
    const slot = w.document.getElementById("soloAchievements");
    const api = w.TriviaRushAchievements;
    const badge = { ...titles[2], unlocked: true };
    const data = { titles: [achievements[0]] };
    const review = (list, tracked = null) => async () => ({
      inventory: { achievements: list, titles: [badge] }, tracked
    });
    let entry;
    w.RushProfiles = { open: options => { entry = options.awards; } };
    api.result(slot, data, async id => ok({equippedId:id}));
    api.review(slot, data, "first", review(data.titles));
    await until(() => slot.querySelector(".majorAward"));
    assert.match(slot.textContent, /Your first trophy/);
    const equip = slot.querySelector(".new-award button");
    api.review(slot, data, "second", review(achievements));
    await wait(0);
    assert.equal(slot.querySelector(".majorAward"), null);
    api.mastered(slot, "stale", [{ unlocked_titles: [badge.name] }]);
    assert.doesNotMatch(slot.textContent, /Professor/);
    api.mastered(slot, "second", [{ unlocked_titles: [badge.name] }]);
    await until(() => slot.querySelector(".majorAward"));
    assert.match(slot.textContent, /Mastery milestone/);
    assert.equal(slot.querySelector(".new-award button"), equip);
    api.review(slot, data, "second", review(achievements, data.titles[0].id));
    await wait(0);
    assert.match(slot.textContent, /Goal complete/);
    slot.querySelector(".reviewAwards").click();
    assert.deepEqual([...entry.rewards], [data.titles[0].id, badge.id]);
    assert.equal(entry.lead, data.titles[0].id);
    equip.click();
    await until(() => equip.textContent === "Equipped");
    api.review(slot, data, "old", review(data.titles));
    api.review(slot);
    api.result(slot);
    await wait(0);
    assert.equal(slot.childElementCount, 0);
    console.log("PASS adaptive award priority, private grouped receipts, quick equip and stale reads");
  } finally { w.close(); }
}

function achievementWindow() {
  const {window:w} = new JSDOM(html, {url:"https://example.test/", runScripts:"outside-only",pretendToBeVisual:true});
  w.scrollTo = () => {};
  w.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  w.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  for (const name of scripts) w.eval(readFileSync(name+".js","utf8"));
  return w;
}

async function integration() {
  const w = achievementWindow();
  const get = id => w.document.getElementById(id);
  const player = {id:"test", is_anonymous:false};
  const sdk = {guildId:"guild",instanceId:"room", commands:{}};
  try {
    const writes = [];
    let next = ok(inventory);
    const mastery = w.createMasteryTitles({
      readAll:async () => next, equipAll:id => new Promise(resolve => writes.push({id,resolve})),
      read:async () => ok({titles,equippedId:"science_3"}),equip:async id => ok({titles,equippedId:id})
    });
    const open = () => {
      mastery.setAvailable(true,player.id);
      get("accountDialog").open = get("accountMastery").open = true;
    };
    open();
    await until(() => !get("masteryEditor").hidden);
    assert.equal(get("masteryCount").textContent,"4 / 8");
    assert.equal(get("achievementTab").querySelector("small").textContent,"2 / 3");
    assert.equal(get("masteryName").textContent,"Researcher");
    assert.equal(get("masteryBadge").firstElementChild.dataset.masteryTier,"3");
    assert.equal(get("masteryTab").getAttribute("aria-pressed"),"true");
    assert.match(get("masteryProgress").textContent, /Category level 3 .*670 XP to LV 5 · Professor/);
    const guide = get("rewardGuide");
    assert.equal(guide.open, false);
    assert.match(guide.textContent, /Global level.*Timed Solo and Duels/);
    assert.match(guide.textContent, /multiplayer Party Rush and team Climb/);
    assert.equal(guide.querySelectorAll("dt").length, 7);
    for (const label of ["Finish two multiplayer lobby games", "Play a group race and a team Climb",
                         "Answer six in multiplayer lobby games"]) {
      const g = {...goals.goals[2], label, status:"open", current:1};
      for (const account of [true, false]) {
        const view = w.TriviaRushAchievements.board({...goals, payouts:false, goals:[g]}, account);
        assert.match(view.textContent, /multiplayer Party Rush.*team Climb/);
        assert.match(view.textContent, /1 \/ 2/);
        assert.equal(view.querySelector(".goal-coins").textContent, "");
        assert.equal(g.label, label);
      }
    }
    const goal = get("goalSlot");
    assert.match(goal.textContent, /Play twice with friends/);
    assert.match(goal.textContent,/Daily goals2 \/ 3.*Paid.*3 \/ 6.*Pending/);
    goal.querySelector("details").open=true;
    get("achievementTab").click();
    assert.equal(get("masteryBadge").childElementCount,0,"Achievements have no category badge");
    const select=get("masteryCategory");
    assert.equal(select.querySelectorAll("optgroup").length,3);
    assert.equal(get("masteryName").textContent,"Walking Wikipedia");
    assert.match(get("masteryProgress").textContent,/Personal.*7 \/ 16/);
    assert.match(get("achievementDescription").textContent,/level 5/);
    assert.ok(get("masteryAction").disabled);
    const picker = get("achievementPicker");
    assert.match(picker.textContent, /Personal0 \/ 1 unlocked/);
    assert.equal(picker.querySelector("input:checked").value,"ach_wiki");
    assert.equal(picker.querySelector(".locked img").alt,"");
    assert.match(get("masteryEditor").querySelector(".mastery-preview img").src,/ach_wiki\.svg/);
    select.value="ach_clean";
    select.dispatchEvent(new w.Event("change"));
    assert.equal(picker.querySelector("input:checked").value,"ach_clean");
    get("masteryAction").click();
    get("masteryAction").click();
    assert.ok(picker.disabled);
    assert.deepEqual(writes.map(r=>r.id),["ach_clean"]);
    writes[0].resolve(ok({...inventory,equippedId:"ach_clean"}));
    await until(() => get("masteryAction").textContent==="Remove");
    assert.equal(get("masteryName").textContent,"No Assistance Required");
    assert.ok(!picker.disabled && picker.querySelector(".equipped input:checked"));
    assert.ok(goal.querySelector("details").open);
    get("masteryTab").click();
    assert.equal(get("masteryBadge").firstElementChild.dataset.masteryTier,"3");
    assert.match(get("masteryPrivacy").textContent,/No Assistance Required/);
    assert.ok(picker.hidden && !get("masteryEditor").querySelector(".achievement-badge"));
    get("masteryAction").click();
    assert.equal(writes[1].id,"science_3");
    writes[1].resolve(ok(inventory));
    await until(()=>get("masteryAction").textContent==="Remove");
    get("accountMastery").open=false;
    await until(()=>!goal.childElementCount);
    get("accountDialog").open=false;

    const solo = get("soloAchievements");
    mastery.renderResult(solo,{titles:catalogue.filter(t=>t.unlocked)});
    assert.equal(solo.querySelectorAll(".new-award img").length,17);
    for (const {id} of catalogue) {
      const image = w.TriviaRushAchievements.badge(id);
      assert.equal(image.getAttribute("src").split("?")[0],"icons/achievements/"+id+".svg");
      const svg = readFileSync("icons/achievements/"+id+".svg","utf8");
      assert.match(svg,/viewBox="0 0 128 128"/);
      assert.doesNotMatch(svg,/<(?:script|image|text|foreignObject)\b|data:image/i);
    }
    mastery.renderResult(solo,{titles:[{id:"safe",name:"<img src=x>"}],goals:{...goals,payouts:false}});
    assert.ok(!solo.querySelector("img"));
    assert.equal(w.TriviaRushAchievements.badge("../ach_clean"),null);
    assert.match(solo.textContent,/Preview only/);
    assert.doesNotMatch(solo.textContent,/\+5/);
    mastery.renderResult(solo,{titles:[null],goals:{goals:[null]}});
    assert.ok(solo.hidden);
    const names = ["A","B"].map((name,i)=>({seat:i+1,rank:i+1,name,playing:true,online:true,hits:5,
      score:900-i,stats:{},rounds_won:2-i}));
    let reply = {me:1,host:1,picker:1,number:9,players:names,phase:"final",step:"first",mode:"rush",
      server_now:"2026-12-26T19:00:00Z",best_of_three:true,rematch:{total:2,ready:0},achievements:result,
      reward:{pending:false,total:25,items:[{reason:"rush_finish",amount:20},{reason:"goal_play",amount:5}]}};
    let pending;
    const party = w.createPartyRush({getContext:()=>({sdk,user:player}),mastery,request:async()=>pending ?? ok(reply)});
    party.open();
    const stage=get("partyStage");
    const find=s=>stage.querySelector(s);
    await until(()=>find(".new-award button"));
    assert.match(find(".wallet-result").textContent,/25 Rush Coins.*Daily goal.*Play \+5/);
    assert.doesNotMatch(get("partyPlayers").textContent,/No Assistance|Daily goal/);
    find(".pr-copy button").click();
    await until(()=>!find(".pr-copy textarea").hidden);
    assert.doesNotMatch(find(".pr-copy textarea").value,/No Assistance|Daily goal|Against All Odds/);
    const equip=find(".new-award button");
    find(".goal-board").open=true;
    equip.focus();
    equip.click();
    equip.click();
    assert.equal(writes.length,3);
    assert.ok(!find("[data-party=again]").disabled);
    const vote=find("[data-party=again]");
    reply={...reply,rematch:{total:2,ready:1}};
    w.document.dispatchEvent(new w.Event("visibilitychange"));
    await until(()=>!vote.isConnected);
    assert.ok(equip.isConnected && find(".goal-board").open);
    assert.equal(w.document.activeElement,equip);
    assert.match(find(".new-award img").src,/ach_clean\.svg/);
    assert.match(find(".new-awards details img").src,/ach_comeback\.svg/);
    writes[2].resolve(ok({...inventory,equippedId:"ach_clean"}));
    await until(()=>equip.textContent==="Equipped");
    find(".new-awards details").open=true;
    find(".new-awards details button").click();
    writes[3].resolve({error:{code:"PT401",message:"hidden"}});
    await until(()=>find(".award-status").textContent.includes("confirm"));
    assert.doesNotMatch(find(".award-status").textContent,/hidden/);
    equip.click();
    mastery.setAvailable(false);
    writes[4].resolve(ok({...inventory,equippedId:"ach_clean"}));
    await wait(0);
    assert.ok(!find(".new-award") && get("accountMastery").hidden);
    party.reset(false);

    // A final response can arrive after a different account has joined.
    // Neither the previous player's receipt nor unlocks may return.
    let release;
    pending = new Promise(resolve => { release = resolve; });
    party.open();
    await until(() => get("partyDialog").open);
    const oldResult = reply;
    party.reset(false);
    player.id = "second";
    mastery.setAvailable(true, player.id);
    pending = null;
    reply = {...reply, step:"second", me:2, reward:undefined, achievements:undefined};
    party.open();
    await until(() => find("[data-party=again]"));
    release(ok(oldResult));
    await wait(0);
    assert.ok(!find(".wallet-result") && !find(".achievement-result"));
    assert.doesNotMatch(stage.textContent, /No Assistance|Daily goal/);
    assert.ok(!find("[data-party=back]"), "The new account is not the host");
    party.reset(false);
    mastery.setAvailable(false);
    next={error:{code:"PGRST202"}};
    open();
    await until(()=>!get("masteryEditor").hidden);
    assert.equal(get("masteryName").textContent,"Researcher");
    assert.ok(get("titleModes").hidden && !goal.childElementCount);
    console.log("PASS title switching, locked previews, progress, privacy, votes, retries and fallback");
  } finally { w.close(); }
}

// Use the real party and title controllers. Hold the two RPCs independently so
// a vote, withdrawal or retry can finish on either side of a title save.
async function rematchTitles(mode) {
  const w = achievementWindow();
  try {
    const user = { id:"first" }, sdk = { guildId:"guild", instanceId:"room", commands:{} };
    const players = ["A","B"].map((name,i) => ({ seat:i+1, name, playing:true, online:true,
      rank:i+1, hits:5, score:900-i, stats:{}, rounds_won:2-i }));
    const climb = mode === "climb" ? { result:"bank", points:100, suggestions:{},
      ladder:[10,20,50,100,250,500,1000,2000,5000,10000,50000,100000], checkpoints:[4,8] } : null;
    const data = { mode, climb, players, me:1, host:1, picker:1, phase:"final", step:"first",
      number:climb ? 5 : 9, best_of_three:!climb, server_now:"2026-12-26T19:00:00Z",
      rematch:{total:2,ready:0,mine:false}, achievements:result };
    const votes = [], saves = [];
    const hold = (queue, id) => {
      const pending = Promise.withResolvers();
      queue.push({ id, ...pending });
      return pending.promise;
    };
    const onlyRequest = (queue, id) => {
      assert.deepEqual(queue.map(request => request.id),[id]);
      return queue.shift();
    };
    const mastery = w.createMasteryTitles({ readAll:async () => ok(inventory), equipAll:id => hold(saves,id) });
    const party = w.createPartyRush({ getContext:() => ({sdk,user}), mastery,
      request:({p_action}) => ["v2:join","v2:view"].includes(p_action)
        ? ok(structuredClone(data)) : hold(votes,p_action) });
    const find = selector => w.document.querySelector("#partyStage " + selector);
    const action = kind => find('[data-party="' + kind + '"]');
    mastery.setAvailable(true,user.id);
    party.open();
    await until(() => find(".new-award button"));
    const first = find(".new-award button"), more = find(".new-awards details");
    const second = more.querySelector("button");
    more.open = find(".goal-board").open = true;
    const checkCard = () => {
      assert.ok(first.isConnected && second.isConnected && more.open && find(".goal-board").open);
      assert.ok(!first.disabled && !second.disabled, mode + " title controls belong to the title save");
    };
    const vote = kind => {
      const button = action(kind);
      button.click();
      button.click();
      assert.ok(button.disabled && action("back").disabled);
      checkCard();
      return onlyRequest(votes,"v2:"+kind);
    };
    const [initial, expanded] = result.titles;
    const confirm = title => onlyRequest(saves,title.id).resolve(ok({...inventory,equippedId:title.id}));

    const again = vote("again");
    data.rematch = {total:2,ready:1,mine:true};
    again.resolve(ok(structuredClone(data)));
    await until(() => action("withdraw"));
    checkCard();
    first.click();
    first.click();
    second.click();
    const cancel = vote("withdraw");
    // A late category receipt must not recreate the buttons during a title save.
    data.category_xp = { status:"credited", categories:[{unlocked_titles:["Professor"]}] };
    data.rematch = {total:2,ready:0,mine:false};
    cancel.resolve(ok(structuredClone(data)));
    await until(() => action("again"));
    checkCard();
    assert.equal(find(".award-status").textContent,"Saving title.");
    assert.ok([first,second].every(b => b.getAttribute("aria-disabled") === "true"));
    second.click();
    confirm(initial);
    await until(() => first.textContent === "Equipped");

    // A lost vote reply leaves the existing result on screen until the next read.
    vote("again").reject(new Error("offline"));
    await until(() => w.document.getElementById("partyConnection").textContent === "Reconnecting");
    checkCard();
    first.click();
    second.click();
    onlyRequest(saves,expanded.id).resolve({error:{code:"PT403"}});
    await until(() => find(".award-status").textContent.includes("confirm"));
    w.document.querySelector("#partyNotice [data-party=retry]").click();
    await until(() => !action("again").disabled);
    checkCard();
    second.click();
    confirm(expanded);
    await until(() => second.textContent === "Equipped");
    assert.equal(first.textContent,"Equip title");

    // An old reply must neither confirm nor unlock the new player's pending save.
    first.click();
    const oldSave = onlyRequest(saves,initial.id);
    party.reset(false);
    mastery.setAvailable(false);
    user.id = "second";
    mastery.setAvailable(true,user.id);
    data.step = "second";
    data.me = 2;
    data.achievements = {titles:[expanded]};
    data.deadline = data.server_now;
    party.open();
    await until(() => find(".new-award button"));
    const next = find(".new-award button");
    assert.ok(action("again").disabled && !next.disabled, "Only the vote expires at the deadline");
    assert.ok(!second.isConnected && !find(".new-awards details"));
    next.click();
    oldSave.resolve(ok({...inventory,equippedId:initial.id}));
    await wait(0);
    next.click();
    assert.equal(find(".award-status").textContent,"Saving title.");
    confirm(expanded);
    await until(() => next.textContent === "Equipped");
    party.reset(false);
    console.log("PASS " + mode + " rematch, withdrawal, retry and independent title saves across accounts");
  } finally { w.close(); }
}

async function browserChecks() {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const shots = process.env.ACHIEVEMENT_SHOTS;
  try {
    const page = await browser.newPage({ locale: "en-GB", reducedMotion: "reduce", hasTouch:true });
    page.setDefaultTimeout(6000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",route=>{
      const {pathname} = new URL(route.request().url());
      if (pathname==="/") return route.fulfill({contentType:"text/html",body:html});
      if (/^\/icons\/achievements\/ach_\w+\.svg$/.test(pathname)) {
        return route.fulfill({path:pathname.slice(1),contentType:"image/svg+xml"});
      }
      if (/^\/(?:[\w-]+\.css|vendor\/fonts\/[\w-]+\.woff2|icons\/[\w-]+\.png)$/.test(pathname) ||
          scripts.some(name=>pathname==="/"+name+".js")) return route.fulfill({path:pathname.slice(1)});
      return route.fulfill({contentType:"application/javascript",body:""});
    });
    await page.goto("https://example.test/");
    await page.evaluate(async ({inventory,result})=>{
      const get=id=>document.getElementById(id);
      const mastery=window.createMasteryTitles({
        readAll:async()=>({data:inventory}),
        equipAll:async id=>({data:{...inventory,equippedId:id}})
      });
      get("accountPlayerName").textContent="VeryLongAliasForWrapping";
      get("accountWallet").hidden=false;
      get("accountAuthTabs").hidden=get("createAccountForm").hidden=true;
      mastery.setAvailable(true,"test");
      window.showAccount=()=>get("accountDialog").showModal();
      const sdk={ guildId:"guild",instanceId:"game",commands:{} };
      const players=["Alex","Maya"].map((name,i)=>({seat:i+1,rank:i+1,name,playing:true,online:true,
        score:900-i,hits:7,stats:{},rounds_won:2-i}));
      const data={me:1,host:1,picker:1,number:9,players,phase:"final",step:"first",mode:"rush",
        server_now:"2026-12-26T19:00:00Z",best_of_three:true,rematch:{total:2,ready:0},achievements:result,
        reward:{pending:false,total:25,items:[{reason:"rush_finish",amount:20},{reason:"goal_play",amount:5}]}};
      window.party=window.createPartyRush({getContext:()=>({sdk,user:{id:"test",is_anonymous:false}}),
        mastery,request:async()=>({data})});
      await document.fonts.ready;
    },{inventory:{...inventory,achievements:catalogue},result});
    const shot = async name => {
      if (shots) await page.screenshot({path:shots+"/"+name+".png"});
    };
    const at=s=>page.locator(s);
    for (const [width,height] of [[390,844],[320,640],[1024,576],[1280,800],[704,320]]) {
      await page.setViewportSize({width,height});
      await page.evaluate(()=>window.showAccount());
      await at("#accountMastery > summary").focus();
      await page.keyboard.press("Enter");
      await at("#achievementTab").waitFor();
      await at("#achievementTab").focus();
      await page.keyboard.press("Enter");
      const picker=at("#masteryCategory");
      for (const [id,size] of [["ach_wiki",4],["ach_roll",6],["ach_clean",10]]) {
        await picker.selectOption(id);
        const tiles = at("#achievementPicker label");
        assert.equal(await tiles.count(),size);
        await at("#achievementPicker img").evaluateAll(images=>Promise.all(images.map(im=>im.decode())));
        assert.ok(await tiles.evaluateAll(nodes=>nodes.every(n=>n.clientWidth >= 44 && n.clientHeight >= 44)),
          "Achievement targets at "+width);
        assert.ok(await at("#achievementPicker").evaluate(n=>n.scrollWidth<=n.clientWidth+1));
      }
      await picker.selectOption("ach_roll");
      const mask = at('#achievementPicker [value="ach_enemy"]');
      await mask.tap();
      assert.equal(await picker.inputValue(),"ach_enemy");
      assert.ok(await at("#masteryAction").isDisabled());
      await mask.press("ArrowRight");
      assert.equal(await picker.inputValue(),"ach_boss");
      assert.ok(await at('#achievementPicker [value="ach_boss"]').evaluate(n=>n.checked && n===document.activeElement));
      assert.match(await at(".mastery-preview img").getAttribute("src"),/ach_boss\.svg/);
      await picker.selectOption("ach_clean");
      await at("#goalSlot summary").tap();
      await at("#masteryAction").scrollIntoViewIfNeeded();
      await shot("goals-"+width);
      assert.ok(await at("#accountDialog, #accountMastery, .goal-line, #titleModes").evaluateAll(nodes=>
        nodes.every(n=>n.scrollWidth<=n.clientWidth+1)), "Account overflow at "+width);
      await at("#masteryAction").tap();
      await page.getByText("No Assistance Required equipped.").waitFor();
      await page.evaluate(()=>document.getElementById("accountDialog").close());
      await at("#masteryEditor").waitFor({state:"hidden"});
      await page.evaluate(()=>window.party.open());
      const again=at("[data-party=again]");
      await again.waitFor();
      const before=await again.boundingBox();
      if(width<760) assert.ok(before.y>=0 && before.y+before.height<=height,"Rematch out of reach at "+width);
      await shot("rematch-"+width);
      const equip=at(".new-award button").first();
      assert.ok(await equip.evaluate(n => {
        const { color, backgroundColor } = getComputedStyle(n);
        const luminance = rgb => rgb.match(/\d+/g).slice(0,3).reduce((sum,v,i) => {
          const c=v/255;
          return sum+[.2126,.7152,.0722][i]*(c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
        },0);
        return (luminance(backgroundColor)+.05)/(luminance(color)+.05) >= 4.5;
      }),"Readable dark text on mint");
      await equip.tap();
      await page.getByText("No Assistance Required equipped.").waitFor();
      await at(".new-awards summary").tap();
      assert.equal(await at(".new-award img").count(),2);
      await at(".new-award img").evaluateAll(images=>Promise.all(images.map(im=>im.decode())));
      await at("#partyStage .goal-board summary").tap();
      await at("#partyStage .goal-line").last().scrollIntoViewIfNeeded();
      await shot("details-"+width);
      assert.ok(await at(".new-awards, #partyStage, #partyDialog, #partyStage .goal-board").evaluateAll(nodes=>
        nodes.every(n=>n.scrollWidth<=n.clientWidth+1)), "Result overflow at "+width);
      assert.ok(await at(".new-award button").evaluateAll(nodes=>nodes.every(n=>n.clientHeight>=44)));
      assert.ok(await again.isEnabled());
      await page.evaluate(()=>window.party.reset(false));
    }
    assert.deepEqual(errors,[]);
    console.log("PASS achievement previews and rematches on phones, landscape and desktop in simulated Chrome");
  } finally { await browser.close(); }
}
