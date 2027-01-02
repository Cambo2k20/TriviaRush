import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

const html = readFileSync("index.html", "utf8");
const scripts = [...html.matchAll(/<script src="([^"?]+)/g)].map((match) => match[1]);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(predicate, label) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return;
    await pause(5);
  }
  throw new Error(`Timed out: ${label}`);
}

async function fixture({ pageUrl, local = false, recovery, mockRpc, previousDuel, speech, party = false, participants = 2, missingLaunch = false, overallBest, mythologyBest, rankUnavailable = false, score = 100, answered = 1, signInFailure, cached = "permanent", missingData = false } = {}) {
  const dom = new JSDOM(html, {
    url: pageUrl ?? `https://1527828246291550268.discordsays.com/${missingLaunch ? "" : "?frame_id=test&instance_id=test&platform=desktop"}`,
    runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: new VirtualConsole()
  });
  const w = dom.window;
  const d = w.document;
  w.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  w.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  if (previousDuel) w.localStorage.setItem("triviaRushActiveDuel", JSON.stringify(previousDuel));
  if (speech) w.SpeechRecognition = class extends w.EventTarget {
    start() { speech.current = this; this.dispatchEvent(new w.Event("start")); }
    stop() { this.dispatchEvent(new w.Event("end")); }
  };
  const calls = [];
  let mode = "success";
  let run = 0;
  let category;
  const bests = new Map([["overall", overallBest], ["mythology", mythologyBest]]);
  let finishOld;
  const timeout = w.setTimeout.bind(w);
  w.setTimeout = (fn, ms, ...args) => timeout(fn, ms === 650 || ms === 450 ? 1 : ms === 8000 ? 100 : ms, ...args);
  w.scrollTo = () => {};
  w.alert = () => {};
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.CSS = { escape: (value) => String(value) };
  w.localStorage.setItem("triviaRushSound", "false");
  w.localStorage.setItem("triviaRushHighScore", "9999");
  let failure = signInFailure;
  w.fetch = async () => {
    calls.push({ name: "exchange" });
    return { ok: failure !== "exchange", status: failure === "exchange" ? 401 : 200,
      json: async () => failure === "missing-token" ? {} : { token_hash: "test" } };
  };
  const ok = (data) => ({ data, error: null });
  const user = { id: "test-user", email: "test@example.test", is_anonymous: false, user_metadata: { password_setup_complete: true } };
  const guest = { id: "guest-user", is_anonymous: true };
  const existing = cached === "guest" ? guest : cached === "permanent" ? user : null;
  let verified = false;
  const client = {
    functions: { invoke: async (fn, { body }) => {
      calls.push({ name: fn, body });
      if (fn === "discord-auth") verified = body.action === "daily_server_access" && body.guild_id === "123456789";
      return ok({ verified });
    } },
    auth: {
      onAuthStateChange(callback) {
        this.emit = callback;
        return { data: { subscription: { unsubscribe() {} } } };
      },
      resetPasswordForEmail: async (email, { redirectTo }) => {
        calls.push({ name: "resetPasswordForEmail", email, redirectTo });
        return ok({});
      },
      getSession: async () => ok({ session: existing && { user: existing } }),
      verifyOtp: async () => failure === "verify" ? { error: { message: "Invalid token" } } : ok({ user, session: { user } }),
      signInAnonymously: async () => {
        calls.push({ name: "signInAnonymously" });
        return ok({ session: { user: guest } });
      }
    },
    from: () => ({
      update(profile) { this.profile = profile; return this; },
      async single() {
        calls.push({ name: "save-name", id: this.id, values: this.profile });
        if (this.profile.display_name === "Taken") return { error: { code: "23505" } };
        return ok({ id: this.id, ...this.profile, account_number: 1 });
      },
      select() { return this; }, eq(_key, id) { this.id = id; return this; }, async maybeSingle() {
      calls.push({ name: "profile", id: this.id });
      return ok({ id: this.id, display_name: recovery?.choose_nickname ? "Player abc01234" : "Tester", account_number: 1 });
    } }),
    rpc: async (name, parameters) => {
      calls.push({ name, parameters });
      if (missingData && (name==="get_question_categories" || name==="get_leaderboard_v2" && parameters.p_limit===100) &&
          calls.filter(c=>c.name===name && c.parameters?.p_limit===parameters?.p_limit).length===1) {
        return {data:null,error:{code:"PGRST202",message:"Missing database function"}};
      }
      if (name === "get_game_recovery") return ok(recovery || {});
      if (name === "party_rush" && !verified) return { data: null, error: { code: "PT403" } };
      const reply = mockRpc?.(name,parameters);
      if (reply !== undefined) return ok(await reply);
      if (name === "get_question_categories") return ok([{ category_id: "mythology", label: "Mythology", question_count: 100 }]);
      if (name === "get_my_leaderboard_rank_v2") {
        if (rankUnavailable) return { error: { message: "Unavailable" }, data: null };
        const best = bests.get(parameters.p_category);
        return ok(best === undefined ? [] : [{ high_score: best, leaderboard_rank: 1 }]);
      }
      if (name === "start_solo_game") {
        category = parameters.p_category;
        return ok({ run_id: `run-${++run}`, server_now: new Date().toISOString(), ends_at: new Date(Date.now() + 80).toISOString(), duration_seconds: 60, question: { position: 1, question_id: 1, category_id: "mythology", category_label: "Mythology", question: "Who carries a trident?", answers: ["Hermes", "Poseidon", "Zeus"] } });
      }
      if (name === "finish_solo_game") {
        if (mode === "hang") return new Promise((resolve) => { finishOld = resolve; });
        if (mode === "reject") throw new Error("Connection lost");
        if (answered) {
          for (const key of [category, "overall"]) bests.set(key, Math.max(score, bests.get(key) ?? 0));
        }
        return ok({ session_id: answered ? "session" : null, score, correct_answers: score > 0 ? 1 : 0, questions_answered: answered });
      }
      if (name === "get_my_global_progression") return ok({ level: 1, total_xp: 10 });
      if (name === "get_my_category_progression") return ok({ categories: [{
        category_id: "mythology", label: "Mythology", available_questions: 100,
        distinct_questions_answered: run && answered ? 18 : 17
      }], total_xp: 0 });
      if (name === "get_solo_global_xp_summary" || name === "get_solo_category_xp_summary") return ok({ status: "credited", categories: [], total_xp_awarded: 10 });
      if (name === "get_social_dashboard") return ok({ friends: [], incoming: [], outgoing: [] });
      if (name === "get_turn_challenges") return ok({ active: [], recent_closed: [] });
      return ok([]);
    }
  };
  w.supabase = { createClient: () => client };
  for (const script of scripts) {
    if (script === "vendor/supabase.js") continue;
    if (script === "runtime-config.js" && local) {
      w.TRIVIA_RUSH_CONFIG = { environment: "local", supabaseUrl: "http://127.0.0.1:54321", supabasePublishableKey: "test" };
      continue;
    }
    if (script === "vendor/discord-embedded-app-sdk.js" && !missingLaunch) {
      w.DiscordEmbeddedApp = { DiscordSDK: class {
        guildId = party ? "123456789" : null;
        instanceId = party ? "i-room" : null;
        clientId = "123";
        async ready() { w.testPartySdk=this; }
        async subscribeToLayoutModeUpdatesCompat(handler) { w.changeLayout = handler; }
        commands = {
          authorize: async args => { calls.push({ name: "authorize", ...args }); return { code: "test" }; },
          setConfig: async () => ({}),
          getActivityInstanceConnectedParticipants: async () => ({participants:Array.from({length:participants},(_,i)=>({id:String(i+1)}))})
        };
      } };
      continue;
    }
    w.eval(readFileSync(script, "utf8"));
  }
  d.dispatchEvent(new w.Event("DOMContentLoaded"));
  const click = (selector) => d.querySelector(selector).click();
  const active = () => d.querySelector(".screen.active")?.id;
  if (signInFailure) await until(() => d.querySelector("#discordSignInDialog").open, "sign-in recovery");
  else if (missingData) await until(()=>d.querySelector("#startStatus button"),"question retry");
  else if (!missingLaunch) await until(() => !d.querySelector("#startButton").disabled, "startup");
  return { dom, w, d, client, calls, click, active, restoreExchange: () => { failure = null; }, setMode: (value) => { mode = value; }, resolveOld: () => finishOld?.(ok({ session_id: "old", score: 99999 })) };
}

{
  const today="2027-01-01",modes=["trivia","estimate"];
  const ranked=count=>({today,month:today,first_day:"2026-12-30",entries:[
    ...modes.map((mode,i)=>({day:today,mode,ranked:i<count})),
    {day:"2026-12-31",mode:"trivia",ranked:true,practised:true}
  ]});
  function dailyResponse(count,name,args){
    if(name==="daily_hub_calendar")return ranked(count);
    if(name==="daily_hub_challenge")return {day:today,mode:args.p_mode,server_now:today+"T02:00:00Z",
      resets_at:"2027-01-02T00:00:00Z",review:[],status:modes.indexOf(args.p_mode)<count?"complete":"ready",points:0};
    if(name==="daily_hub_standings")return {day:today,mode:args.p_mode,scope:args.p_scope,leaders:[],week:[],streak:0};
  }
  for(const count of [0,1,2]){
    const f=await fixture({party:true,participants:1,mockRpc:(name,args)=>dailyResponse(count,name,args)});
    try{
      const {d,click,calls,active}=f;
      const tab=d.querySelector("#dailyHubModeButton");
      await until(()=>tab?.dataset.ranked===String(count)&&tab.querySelector("time").dateTime===today,"calendar status");
      if(count<2)await until(()=>active()==="dailyHubScreen"&&!d.querySelector("#dhArchiveOpen").hidden,"automatic Dailies");
      await pause(12);
      assert.equal(active(),count===2?"startScreen":"dailyHubScreen");
      assert.equal(d.querySelector("#modeNavigation").firstElementChild,tab);
      assert.equal(d.querySelector("#modeNavigation .is-selected").id,count===2?"soloModeButton":"dailyHubModeButton");
      assert.equal(tab.querySelector(".dh-nav-status").textContent,["1 Jan","1/2","✓"][count]);
      assert.equal(tab.querySelector("time").textContent,"1");
      assert.match(tab.getAttribute("aria-label"),/1 January 2027 UTC/);
      assert.equal(calls.some(c=>c.name==="party_rush"),false);
      assert.equal(calls.filter(c=>c.name==="daily_hub_calendar").length,1);
      assert.ok(calls.filter(c=>c.name==="daily_hub_challenge").every(c=>c.parameters.p_action==="view"));
      if(count===2)assert.ok(!calls.some(c=>c.name==="daily_hub_challenge"));
      if(count<2){
        assert.equal(d.querySelector("#dhToday").dateTime,today);
        click("#soloModeButton");await pause(5);
        assert.equal(active(),"startScreen");
        assert.equal(tab.dataset.ranked,String(count));
      }
    }finally{f.w.close();}
  }
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  const late=await fixture({party:true,participants:1,mockRpc:(name,args)=>name==="daily_hub_calendar"?pending:dailyResponse(1,name,args)});
  try{
    late.click("#soloModeButton");release(ranked(1));
    await until(()=>late.d.querySelector("#dailyHubModeButton").dataset.ranked==="1","late progress");
    await pause(10);
    assert.equal(late.active(),"startScreen");
    assert.ok(!late.calls.some(c=>c.name==="daily_hub_challenge"));
  }finally{late.w.close();}
  for(const response of [null,{...ranked(0),entries:[]}]){
    const f=await fixture({party:true,participants:1,mockRpc:name=>name==="daily_hub_calendar"?response:undefined});
    try{await pause(10);assert.equal(f.active(),"startScreen");}finally{f.w.close();}
  }
  console.log("PASS Dailies first, UTC date, ranked progress, Solo default, missing packs and delayed choices");
}

{
  const game=await fixture({missingData:true});
  try {
    const {d,click}=game;
    assert.doesNotMatch(d.querySelector("#startStatus").textContent,/phase|database|migration/i);
    click("#startStatus button");
    await until(()=>!d.querySelector("#startButton").disabled,"restored question bank");
    click("#leaderboardButton");
    await until(()=>d.querySelector(".rk-message button"),"ranking retry");
    assert.match(d.querySelector(".rk-message").textContent,/unavailable/);
    click(".rk-message button");
    await until(()=>d.querySelector(".rk-standing"),"rankings restored");
    assert.equal(d.querySelector(".rk-message button"),null);
    console.log("PASS In-app retries restore questions and rankings without migration instructions");
  } finally {game.dom.window.close();}
}

const f = await fixture();
try {
  const opened = [];
  const originalUrl = f.w.location.href;
  f.w.__discordSdk.commands.openExternalLink = async ({ url }) => opened.push(url);
  f.click('#accountDialog a[href$="privacy.html"]');
  f.click('footer a[href$="terms.html"]');
  f.click('a[href$="terms.html#contact"]');
  assert.deepEqual(opened, [
    "https://playtriviarush.com/privacy.html",
    "https://playtriviarush.com/terms.html",
    "https://playtriviarush.com/terms.html#contact"
  ]);
  assert.equal(f.w.location.href, originalUrl, "opening policies must preserve the Activity session");
  f.w.__discordSdk.commands.openExternalLink = async () => { throw new Error("not supported"); };
  f.click('#accountDialog a[href$="privacy.html"]');
  await until(() => f.d.querySelector("#accountDialog .legal-links [role=status]"), "copyable privacy URL");
  assert.ok(f.d.querySelector("#accountDialog .legal-links [role=status]").textContent.includes(opened[0]));
  console.log("PASS Discord opens public policies without forwarding launch parameters");

  f.click("#startButton");
  await until(() => f.active() === "gameScreen", "first game");
  f.click(".brand");
  assert.equal(f.active(), "gameScreen", "logo cannot abandon an active round");
  await until(() => f.active() === "resultsScreen", "results");
  await until(() => f.d.querySelector("#finalScore").textContent === "100", "saved score");
  assert.equal(f.d.querySelector("#resultComparison").textContent, "First Solo score · 100");
  assert.equal(f.d.querySelector("#replayTarget").textContent, "Target: beat 100 points");
  assert.equal(f.d.querySelector("#replayCoverage").hidden, true, "Mixed has no single category total");
  assert.equal(f.d.querySelector("#roundDetails").open, false);
  assert.equal(f.d.querySelector("#homeButton").hidden, false);
  assert.equal(f.d.querySelector(".header-actions").contains(f.d.querySelector("#homeButton")), true);
  f.click("#leaderboardButton");
  assert.equal(f.active(), "leaderboardScreen");
  const launchUrl = f.w.location.href;
  const logoClick = new f.w.MouseEvent("click", { bubbles: true, cancelable: true });
  f.d.querySelector(".brand").dispatchEvent(logoClick);
  assert.equal(logoClick.defaultPrevented, true, "logo never navigates the iframe");
  assert.equal(f.w.location.href, launchUrl, "Discord launch parameters survive");
  assert.equal(f.active(), "startScreen");
  f.click("#leaderboardButton");
  assert.equal(f.active(), "leaderboardScreen", "menu still works after logo");
  f.click("#soloModeButton");
  assert.equal(f.active(), "startScreen", "Solo shares home navigation");
  console.log("PASS Results → Leaderboard → logo → menu; active-round navigation guard");

  f.setMode("hang");
  f.click("#startButton");
  await until(() => f.active() === "resultsScreen", "results while save is pending");
  assert.match(f.d.querySelector("#resultMessage").textContent, /Saving/);
  assert.equal(f.d.querySelector("#leaderboardButton").disabled, false);
  await until(() => !f.d.querySelector("#retrySaveButton").hidden, "save timeout recovery");
  assert.equal(f.d.querySelector("#resultComparison").textContent, "", "failed saves cannot claim a personal record");
  assert.equal(f.d.querySelector("#replayTarget").textContent, "", "failed saves cannot set a new target");
  f.setMode("success");
  f.click("#retrySaveButton");
  await until(() => f.d.querySelector("#resultMessage").textContent === "", "retry saved");
  assert.equal(f.d.querySelector("#resultComparison").textContent, "Matched your Solo best");
  assert.equal(f.calls.filter((c) => c.name === "finish_solo_game").at(-1).parameters.p_run_id, "run-2");
  console.log("PASS Hung save unlocks results, times out, and retries the same run");

  f.setMode("hang");
  f.click("#playAgainButton");
  await until(() => f.active() === "resultsScreen" && /Saving/.test(f.d.querySelector("#resultMessage").textContent), "third run save pending");
  f.setMode("success");
  f.click("#playAgainButton");
  await until(() => f.active() === "gameScreen", "fourth run started");
  f.resolveOld();
  await pause(5);
  assert.equal(f.d.querySelector("#scoreValue").textContent, "0", "late old result cannot overwrite new score");
  assert.equal(f.d.querySelector("#soloProgressionResult").hidden, true, "old XP panel stays hidden");
  assert.equal(f.d.querySelector("#soloCategoryProgressionResult").hidden, true);
  await until(() => f.active() === "resultsScreen", "fourth run result");
  console.log("PASS Late save from previous run cannot overwrite the next game or its XP panels");

  f.setMode("reject");
  f.click("#playAgainButton");
  await until(() => f.active() === "resultsScreen" && !f.d.querySelector("#retrySaveButton").hidden, "rejected save recovery");
  f.click("#homeButton");
  assert.equal(f.active(), "startScreen");
  f.w.changeLayout({ layout_mode: 1 });
  const startCalls = f.calls.filter((c) => c.name === "start_solo_game").length;
  f.click("#startButton");
  await pause(20);
  assert.equal(f.calls.filter((c) => c.name === "start_solo_game").length, startCalls, "PIP cannot start an invisible round");
  console.log("PASS Rejected save preserves Home; PIP blocks round start");
} finally { f.dom.window.close(); }

{
  const game = await fixture({mythologyBest:60,mockRpc:(method,args)=>{
    if (method==="rankings_result" && args.p_id==="session") return {
      board:"mythology",before:12,after:9,best:60,score:100,played_at:"2027-01-02T12:00:00Z"
    };
    if (method==="rankings_page") return {
      total:1, start:0, day:"2027-01-02", seen_at:"2027-01-02T12:01:00Z",
      rows:[{slot:0,account_number:1,display_name:"Tester",leaderboard_rank:1,high_score:100,is_current_player:true}]
    };
  }});
  try {
    const {w,d,click,active}=game;
    const key="rush.rankings.1.test-user";
    w.localStorage.setItem(key,JSON.stringify({mode:"duels",format:"live",scope:"friends"}));
    w.localStorage.setItem(key+".places",JSON.stringify({"solo/global/all/all/mythology":{
      self:10,visited:"2027-01-02T10:00:00Z"
    }}));
    click('[data-category-id="mythology"]');
    click("#startButton");
    await until(()=>active()==="resultsScreen"&&!d.querySelector("#soloRankImpact").hidden,"Solo result rank");
    assert.match(d.querySelector("#soloRankImpact").textContent,/#12 → #9/);
    assert.match(d.querySelector("#resultComparison").textContent,/Personal best! \+40 points/);
    click("#resultLeaderboard");
    await until(()=>d.querySelector(".rk-since"),"movement since last visit");
    assert.equal(d.querySelector("#leaderboardCategoryButtonText").textContent,"Mythology");
    assert.equal(d.querySelector('[data-choice="scope-global"]').getAttribute("aria-pressed"),"true");
    click(".rk-since");
    assert.match(d.querySelector(".rk-path").textContent,/Before this game#10 → #12.*After this game#12 → #9.*Now#9 → #1/);
    click("#closeLeaderboardButton");
    assert.equal(active(),"resultsScreen");
    click("#resultLeaderboard");
    await until(()=>d.querySelector(".rk-since"),"return to same board");
    click(".rk-since");
    assert.doesNotMatch(d.querySelector(".rk-path").textContent,/Before this game/);
    click("#closeLeaderboardButton");
    click("#homeButton");
    click("#leaderboardButton");
    assert.equal(d.querySelector('select[data-filter="format"]').value,"live");
    assert.equal(d.querySelector('[data-choice="scope-friends"]').getAttribute("aria-pressed"),"true");
    await until(()=>d.querySelector(".rk-standing"),"ordinary ranking reload");
    await pause(10);
    console.log("PASS Game impact, previous visit, repeat visits and temporary result filters");
  } finally { game.w.close(); }
}

for (const [mythologyBest, score, answered, comparison] of [
  [720, 760, 1, "New Mythology best · up 40"],
  [100, 85, 1, "15 off your Mythology best"],
  [100, 100, 1, "Matched your Mythology best"],
  [undefined, 760, 1, "First Mythology score · 760"],
  [undefined, 0, 0, "No answers this round"],
  [0, 100, 1, "New Mythology best · up 100"]
]) {
  const game = await fixture({ overallBest: 1458, mythologyBest, score, answered });
  try {
    game.click('[data-category-id="mythology"]');
    await until(() => !game.d.querySelector("#homeStatsStatus").textContent.includes("Loading"), "category Home stats");
    if (mythologyBest !== undefined) assert.equal(game.d.querySelector("#startHighScore").textContent, String(mythologyBest));
    game.click("#startButton");
    await until(() => game.active() === "resultsScreen" && game.d.querySelector("#resultMessage").textContent === "", "saved recap");
    assert.equal(game.d.querySelector("#resultComparison").textContent, comparison);
    assert.equal(game.d.querySelector("#playAgainButton").textContent, "Play Mythology again");
    await until(() => !game.d.querySelector("#replayCoverage").hidden, "updated replay coverage");
    assert.equal(game.d.querySelector("#replayCoverage").textContent,
      `You’ve answered ${answered ? 18 : 17} of 100 Mythology questions.`);
    assert.equal(game.d.querySelector("#roundDetails").contains(game.d.querySelector("#soloProgressionResult")), true);
    assert.equal(game.d.querySelector("#roundDetails").contains(game.d.querySelector("#soloCategoryProgressionResult")), true);
    game.click("#homeButton");
    await until(() => !game.d.querySelector("#homeStatsStatus").textContent.includes("Loading"), "saved Home stats");
    if (answered) {
      const expected = Math.max(mythologyBest ?? 0, score);
      assert.equal(game.d.querySelector("#startHighScore").textContent, expected.toLocaleString());
      assert.equal(game.d.querySelector("#replayTarget").textContent, `Target: beat ${expected.toLocaleString()} points`);
    } else {
      assert.match(game.d.querySelector("#homeStatsStatus").textContent, /first Mythology round/);
    }
  } finally { game.dom.window.close(); }
}
console.log("PASS Solo best comparisons, unanswered runs and category replay labels");

const unavailable = await fixture({ rankUnavailable: true });
try {
  unavailable.click("#startButton");
  await until(() => unavailable.active() === "resultsScreen" && unavailable.d.querySelector("#resultMessage").textContent === "", "save without rankings");
  assert.equal(unavailable.d.querySelector("#resultComparison").textContent, "");
  assert.equal(unavailable.d.querySelector("#replayTarget").textContent, "");
} finally { unavailable.dom.window.close(); }

const broken = await fixture({ missingLaunch: true });
try {
  await until(() => broken.d.documentElement.dataset.startupFailed === "true", "SDK recovery message");
  assert.match(broken.d.querySelector("#startStatus").textContent, /launch it again from Discord/);
  assert.equal(broken.d.querySelector("#startButton").disabled, true);
  console.log("PASS Real Discord SDK rejects missing launch parameters with visible recovery guidance");
} finally { broken.dom.window.close(); }

for (const [failure, cached, choice] of [
  ["exchange", "none", "retry"], ["missing-token", "guest", "guest"],
  ["verify", "permanent", "guest"], ["exchange", "none", "guest"]
]) {
  const game = await fixture({ signInFailure: failure, cached });
  try {
    assert.equal(game.d.querySelector("#startButton").disabled, true);
    assert.equal(game.calls.some(call => ["profile", "signInAnonymously", "start_solo_game"].includes(call.name)), false);
    assert.match(game.d.querySelector("#discordSignInStatus").textContent, /separate guest account/);
    if (choice === "retry") {
      game.click("#retryDiscordSignIn");
      await until(() => !game.d.querySelector("#retryDiscordSignIn").disabled && game.calls.filter(c => c.name === "exchange").length === 2, "repeat failure");
      game.restoreExchange();
      game.click("#retryDiscordSignIn");
    } else {
      game.click("#continueDiscordGuest");
    }
    await until(() => !game.d.querySelector("#startButton").disabled, "recovered startup");
    assert.equal(game.d.querySelector("#discordSignInDialog").open, false);
    assert.equal(game.calls.find(call => call.name === "profile").id, choice === "guest" ? "guest-user" : "test-user");
    assert.equal(game.calls.filter(call => call.name === "signInAnonymously").length, choice === "guest" && cached !== "guest" ? 1 : 0);
    if (choice === "retry") assert.equal(game.calls.filter(call => call.name === "authorize").length, 3);
  } finally { game.dom.window.close(); }
}
console.log("PASS Discord recovery requires a choice and resumes with the selected account");

const privacy = await fixture();
try {
  const { d, w, click, client } = privacy;
  const byId = id => d.getElementById(id);
  const settings = { linked: true, handle: "my.handle", shared: false, blocked: [], request: null };
  const rpc = client.rpc;
  const reports = [];
  client.rpc = async (name, args) => {
    switch (name) {
      case "get_player_privacy": return { data: { ...settings } };
      case "set_discord_visibility": settings.shared = args.p_handle === settings.handle; break;
      case "set_player_block": settings.blocked = args.p_block ? [args.p_number] : []; break;
      case "report_player_issue": reports.push(args); return { data: "test-report" };
      case "request_account_action":
        settings.request = args.p_action === "cancel" ? null : args.p_action;
        settings.reference = "test-ref";
        break;
      default: return rpc(name,args);
    }
    return {data:null};
  };
  const action = async selector => {
    click(selector);
    await until(() => !byId("privacyControls").disabled,selector);
    assert.ok(!byId("privacyControls").hidden);
  };
  click("#accountButton");
  await action("#privacyButton");
  assert.match(byId("handleNotice").textContent,/outside Discord/);
  assert.equal(settings.shared,false);
  await action("#toggleHandle");
  assert.equal(settings.shared,true);
  await action("#toggleHandle");
  assert.equal(settings.shared,false);
  byId("blockNumber").value = "#0123";
  await action("#blockForm button");
  assert.match(byId("blockedPlayers").textContent,/Unblock #123/);
  await action("#blockedPlayers button");
  assert.equal(settings.blocked.length,0);
  byId("reportKind").value="bug";
  byId("reportKind").dispatchEvent(new w.Event("change"));
  byId("reportDetails").value="A reproducible bug";
  await action("#reportForm button");
  assert.equal(reports[0].p_number,null);
  assert.equal(reports[0].p_kind,"bug");
  assert.equal(byId("reportDetails").value,"");
  byId("requestAction").value="delete";
  byId("requestAction").dispatchEvent(new w.Event("change"));
  click("#requestForm button");
  assert.equal(settings.request,null);
  click("#requestConfirm");
  await action("#requestForm button");
  assert.match(byId("requestReceipt").textContent,/test-ref/);
  await action("#cancelRequest");
  assert.equal(settings.request,null);
  byId("reportDetails").value="Private contents";
  click("#privacyClose");
  assert.equal(byId("reportDetails").value,"");
  assert.equal(byId("handleNotice").textContent,"");
  let finish;
  client.rpc = () => new Promise(resolve => { finish = resolve; });
  click("#privacyButton");
  click("#privacyClose");
  finish({ data: settings });
  await pause(1);
  assert.equal(byId("handleNotice").textContent,"");
  console.log("PASS Account privacy, explicit sharing, blocking, reporting, request confirmation and late responses");
} finally { privacy.dom.window.close(); }

const savedId = "00000000-0000-4000-8000-000000000001";
{
  const publicSite = "https://playtriviarush.com/";
  const duel = { match_id: savedId, room_code: "ROOM1234", match_format: "live", is_host: true, status: "waiting" };
  for (const [base, target, local = false] of [
    [undefined, publicSite], // Discord Activity with launch parameters
    [publicSite, publicSite],
    ["https://www.playtriviarush.com/index.html", publicSite],
    ["https://triviarush.cameron-brown00.workers.dev/index.html", publicSite],
    ["https://preview.example.test/game/", "https://preview.example.test/game/"],
    ["http://127.0.0.1:9000/", "http://127.0.0.1:9000/", true]
  ]) {
    const pageUrl = base && base + "?ref=private#access_token=example";
    const host = await fixture({ pageUrl, local, recovery: { duel }, mockRpc: name => name === "get_duel_state" ? duel : undefined });
    try {
      await until(() => host.active() === "duelWaitingScreen", "invite room");
      const before = host.w.location.href;
      let copied;
      host.w.navigator.clipboard = { writeText: async text => { copied = text; } };
      host.click("#copyDuelLinkButton");
      assert.equal(copied, target + "?duel=ROOM1234");
      assert.equal(host.w.location.href, before);
    } finally { host.w.close(); }

    const guest = await fixture({ pageUrl, local, cached: "guest", signInFailure: pageUrl ? undefined : "exchange" });
    try {
      if (!pageUrl) {
        guest.click("#continueDiscordGuest");
        await until(() => !guest.d.querySelector("#startButton").disabled, "Discord guest");
      }
      guest.click("#accountButton");
      guest.click("#showSignInButton");
      guest.d.querySelector("#signInEmail").value = "player@example.test";
      guest.click("#forgotPasswordButton");
      await until(() => guest.d.querySelector("#accountStatus").textContent.includes("Check your email"), "reset request");
      assert.deepEqual(guest.calls.filter(c => c.name === "resetPasswordForEmail"), [
        { name: "resetPasswordForEmail", email: "player@example.test", redirectTo: target }
      ]);
    } finally { guest.w.close(); }
  }
  for (const base of [publicSite, "https://triviarush.cameron-brown00.workers.dev/"]) {
    const invite = await fixture({ pageUrl: base + "?duel=ROOM1234", cached: "guest" });
    try {
      await until(() => invite.active() === "socialScreen", "open existing invite");
      assert.equal(invite.d.querySelector("#duelRoomCode").value, "ROOM1234");
    } finally { invite.w.close(); }
  }
  const reset = await fixture({ pageUrl: publicSite, cached: "guest" });
  try {
    reset.client.auth.emit("PASSWORD_RECOVERY", { user: { id: "reset-user", email: "player@example.test", is_anonymous: false } });
    await until(() => reset.d.querySelector("#accountDialog").open, "recovery dialog");
    assert.equal(reset.d.querySelector("#passwordRecoveryForm").hidden, false);
    assert.match(reset.d.querySelector("#accountStatus").textContent, /Choose a new password/);
  } finally { reset.w.close(); }
  console.log("PASS Public invite and recovery URLs, clean private links and password reset form");
}

for (const keep of [true, false]) {
  const g = await fixture({ recovery: { choose_nickname: true }, previousDuel: { matchId: savedId } });
  try {
    const { d, calls, click, w } = g;
    await until(() => d.querySelector("#playerNameDialog").open, "nickname prompt");
    assert.equal(w.localStorage.getItem("triviaRushActiveDuel"), null);
    assert(!calls.some(c => c.name === "get_duel_state"));
    const input = d.querySelector("#playerNameInput");
    assert.equal(input.value, "");
    if (keep) {
      click("#playerNameCancelButton");
      await until(() => calls.some(c => c.name === "keep_game_alias"), "retain alias");
      assert(!calls.some(c => c.name === "save-name"));
    } else {
      input.value = "Taken";
      click("#playerNameConfirmButton");
      await until(() => !d.querySelector("#playerNameError").hidden, "duplicate name feedback");
      input.value = "QuizCat";
      click("#playerNameConfirmButton");
      await until(() => d.querySelector("#accountButtonText").textContent === "QuizCat", "saved nickname");
      assert.equal(calls.findLast(c => c.name === "save-name").id, "test-user");
    }
    assert(!calls.some(c => c.name === "set_discord_visibility"));
    await until(() => !d.querySelector("#playerNameDialog").open, "closed prompt");
  } finally { g.dom.window.close(); }
}

{
  const speech = {};
  const now = new Date().toISOString();
  const solo = { run_id: "old-run", category_id: "mythology", ends_at: new Date(Date.now()+30000).toISOString(),
    score: 720, questions_answered: 5, correct_answers: 4, streak: 2 };
  const g = await fixture({
    speech, recovery: { server_now: now, solo },
    mockRpc(name) {
      if (name === "get_current_solo_question") return { status: "active", server_now: now, ...solo,
        question: { position: 6, question_id: 40, category_label: "Mythology", question: "How many?", answers: ["Three","Two","Four"] } };
      if (name === "submit_solo_answer") return { status: "accepted", is_correct: true, points_awarded: 150, score: 870 };
    }
  });
  try {
    const { w, d, calls, click } = g;
    await until(() => g.active() === "gameScreen" && d.querySelector("#questionNumber").textContent === "6", "resume question");
    assert.equal(d.querySelector("#scoreValue").textContent, "720");
    assert.ok(Number(d.querySelector("#timerValue").textContent) <= 30);
    assert(!calls.some(c => c.name === "start_solo_game"));
    assert.equal(calls.find(c => c.name === "get_current_solo_question").parameters.p_run_id, solo.run_id);
    click("#voiceButton");
    const say = (...transcripts) => speech.current.dispatchEvent(Object.assign(new w.Event("result"), {
      results: [transcripts.map(transcript => ({transcript}))]
    }));
    say("the");
    assert(!calls.some(c => c.name === "submit_solo_answer"));
    say("three","two");
    await until(() => calls.some(c => c.name === "submit_solo_answer"), "voice answer");
    assert.equal(calls.find(c => c.name === "submit_solo_answer").parameters.p_selected_index, 0);
    const match = w.matchTriviaVoiceAnswer;
    for (const text of ["", "an", "the", "world", "I think one of them"]) {
      assert.equal(match(text, ["Second World War","First World War","The Great War"]),null);
    }
    assert.equal(match("option three",["Three","Two","Four"]),2);
    assert.equal(match("Option B.",["Three","Two","Four"]),1);
    assert.equal(match("3",["Three","Two","Four"]),0);
    assert.equal(match("0°C",["10°C","0°C","-10°C"]),1);
    const bank = JSON.parse(readFileSync("data/questions.json","utf8"));
    let count=0;
    for (const category of bank.categories.filter(c=>c.status==="active")) {
      const rows = JSON.parse(readFileSync("data/categories/"+category.id+".json","utf8"));
      for (const [id, , , a, b, c] of rows) {
        for (const choices of [[a,b,c],[b,c,a],[c,a,b]]) {
          choices.forEach((choice,i) => assert.equal(match(choice, choices),i,id+" / "+choice));
        }
        count++;
      }
    }
    console.log("PASS Exact voice matching for all three choices in all positions on",count,"questions");
  } finally { g.dom.window.close(); }
}

{
  let status="countdown";
  const duel={ match_id: savedId, room_code: "ROOM1234", match_format: "live", is_host: false, status };
  const g = await fixture({ recovery: {duel}, mockRpc(name, params) {
    if (name === "get_duel_state") return {
      ...duel, status, server_now: new Date().toISOString(), ends_at: new Date(Date.now()+50000).toISOString(),
      self: {outcome: status === "completed" ? "forfeit" : null,score: 400}, opponent: {display_name:"Friend",score:100},
      result_reason: status === "completed" ? "forfeit" : null
    };
    if (name === "leave_live_duel") {
      if (!params.p_forfeit) { status="active"; return {status:"confirm_forfeit"}; }
      status="completed";
      return {status};
    }
  }});
  try {
    await until(() => g.active()==="duelGameScreen","reconnect countdown");
    assert(g.w.localStorage.getItem("triviaRushActiveDuel"));
    g.click("#leaveDuelButton");
    g.click("#stayDuelButton");
    assert(!g.calls.some(c=>c.name==="leave_live_duel"));
    g.click("#leaveDuelButton");
    g.click("#confirmLeaveDuel");
    await until(() => g.d.querySelector("#confirmLeaveDuel").textContent==="Forfeit duel","reconfirm if countdown ends");
    assert.equal(status,"active");
    g.click("#confirmLeaveDuel");
    await until(() => g.active()==="duelResultsScreen","forfeit results");
    assert.equal(g.d.querySelector("#duelResultTitle").textContent,"You forfeited");
    assert.equal(g.w.localStorage.getItem("triviaRushActiveDuel"),null);
  } finally { g.dom.window.close(); }
  console.log("PASS Nickname choice, completed room cleanup, resumed Solo, voice input and explicit confirmation before forfeiting");
}

// Run a miss and a pass through the actual Solo UI, then open the saved review.
for (const pass of [false, true]) {
  const prompt = "Who carries a trident?";
  const choices = ["Hermes", "Poseidon", "Zeus"];
  const game = await fixture({ mockRpc(name) {
    const now = Date.now();
    const clock = { server_now: new Date(now).toISOString(), ends_at: new Date(now + 30000).toISOString() };
    if (name === "start_solo_game") return { ...clock, run_id: "review-run", duration_seconds: 60,
      score: 600, streak: 3, questions_answered: 3, correct_answers: 3,
      question: { position: 4, question_id: 1, category_id: "mythology", category_label: "Mythology", question: prompt, answers: choices } };
    if (name === "submit_solo_answer") return { ...clock, status: "accepted", position: 4, is_correct: false, correct_answer: "Poseidon",
      next_question_at: new Date(now + 450).toISOString(), streak: 0, questions_answered: 4, correct_answers: 3 };
    if (name === "get_current_solo_question") return { ...clock, status: "completed" };
    if (name === "finish_solo_game") return { session_id: "saved", score: 600, questions_answered: 4, correct_answers: 3 };
    if (name === "get_solo_global_xp_summary") return { status: "credited", xp_awarded: 52, total_xp: 62 };
    if (name === "get_round_review") return [
      { position: 1, prompt: "Planet?", is_correct: true, correct_answer: "Mars", choice: "Mars", points: 200 },
      { position: 2, prompt: "Older hit?", is_correct: true, correct_answer: "Rose", choice: null, choice_unavailable: true, points: 150 },
      { position: 3, prompt: "Older miss?", is_correct: false, correct_answer: "Luck", choice: null, choice_unavailable: true, points: 0 },
      { position: 4, prompt, is_correct: false, correct_answer: "Poseidon", choice: pass ? null : "<img>" }
    ];
  }});
  try {
    game.click("#startButton");
    await until(() => game.active() === "gameScreen", "round with streak");
    const get = s => game.d.querySelector(s);
    assert.equal(get("#soloMultiplier").textContent, "×1.5");
    game.click(pass ? "#passButton" : "#answerGrid button");
    await until(() => get("#answerGrid .correct"), "correct choice after miss");
    assert.equal(get("#answerGrid .correct").dataset.index, "1");
    assert.equal(Boolean(get("#answerGrid .wrong")), !pass);
    assert.equal(get("#soloMultiplier").textContent, "×1");
    await until(() => !get("#soloReview").hidden && !get("#roundLevel").hidden, "score and XP saved");
    assert.equal(get("#earnedXp").textContent, "+52 XP");
    assert.equal(get("#passedTotal").parentElement.hidden, false);
    assert.equal(get("#passedTotal").textContent, pass ? "1" : "0");
    assert.equal(get("#incorrectTotal").textContent, pass ? "0" : "1");
    assert.equal(get("#accuracyTotal").textContent, "75%");
    game.click("#soloReview");
    await until(() => get("#reviewList li"), "own review");
    assert.ok(get("#reviewList li").classList.contains("miss"));
    assert.match(get("#reviewList li").textContent, /Incorrect · Original choice unavailable/);
    assert.match(get("#reviewList li:last-child").textContent, /Correct · Original choice unavailable.*Rose.*\+150/);
    assert.equal(get("#reviewList").textContent.includes("Passed"), pass);
    assert.ok(get("#reviewList").textContent.includes(pass ? "Passed" : "<img>"));
    assert.equal(get("#reviewList img"), null);
    assert.equal(game.calls.find(c => c.name === "get_round_review").parameters.p_round_id, "review-run");
    game.click("#reviewClose");
    assert.equal(get("#reviewDialog").open, false);
  } finally { game.dom.window.close(); }
}
console.log("PASS Solo reveal, pass, next multiplier, XP and private round review");

{
  let friend = "none";
  const party = await fixture({ party: true, mockRpc: (name, params) => {
    if (name === "party_social" && params.p_action === "add") {
      friend = "outgoing";
      return {friend};
    }
    if (name !== "party_rush") return;
    const phase = ({ start: "pick", pick: "question", answer: "reveal" })[params.p_action.slice(3)] ?? "lobby";
    const now = Date.now();
    const defaults = { ready: true, playing: phase !== "lobby", level: 4, online: true, score: 0, hits: 0, streak: 0, round_score: 0, rounds_won: 0 };
    return {
      phase, number: 1, step: phase+"-step", host: 1, me: 1, picker: 1, best_of_three: true,
      membership_expires_at: new Date(now+(phase==="question"?60000:3600000)).toISOString(),
      server_now: new Date(now).toISOString(), deadline: phase === "lobby" ? null : new Date(now+15000).toISOString(),
      categories: ["Science","Gaming","History"].map(label=>({label})), category: "Science",
      question: { prompt: "Which is a planet?", difficulty:"easy", options: ["Moon","Earth","Sun"], answer: phase === "reveal" ? "Earth" : null },
      players: [
        { ...defaults, seat: 1, name: "Tester", rank: 1,
          ...(phase === "reveal" ? { choice: 1, ms: 1500, points: 215, score: 215, fastest: true, streak: 1, hits: 1 } : {}) },
        { ...defaults, seat: 2, name: "<img>", rank: 2, points: 0, friend },
        ...(phase==="question" ? [
          { ...defaults, seat: 3, name: "Sam", online: false, left: true, locked: true },
          { ...defaults, seat: 4, name: "Chris", online: false, left: false }
        ] : [])
      ]
    };
  }});
  try {
    const { d, calls, click } = party;
    const control = action => '[data-party="' + action + '"]';
    const get = selector => d.querySelector(selector);
    const commands = () => calls.filter(c=>c.name === "party_rush").map(c=>c.parameters);
    await until(()=>get("#partyDialog[open] [data-party=start]"), "verified auto-join");
    assert.equal(commands()[0].p_instance,"i-room");
    assert.equal(commands()[0].p_guild,"123456789");
    assert.equal(calls.filter(c=>c.name==="discord-auth").length,1);
    assert.equal(get("#partyPlayers img"),null);
    assert.match(get("#partyPlayers").textContent,/<img>/);
    assert.match(get("#partyStage").textContent,/Best of three/);
    assert.equal(party.d.querySelectorAll(".ps-controls").length,1);
    assert.ok(get(".ps-controls").hidden);
    click(".ps-toggle");
    assert.equal(get(".ps-toggle").getAttribute("aria-expanded"),"true");
    assert.equal(get(".ps-controls").hidden,false);
    get(".ps-controls button").dispatchEvent(new party.dom.window.KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
    assert.equal(get("#partyDialog").open,true);
    assert.ok(get(".ps-controls").hidden);
    assert.equal(d.activeElement,get(".ps-toggle"));
    click(".ps-toggle");
    click(".ps-controls .party-subtle");
    await until(()=>get(".ps-controls small")?.textContent==="Request sent","outgoing request");
    const add=calls.find(c=>c.name==="party_social").parameters;
    assert.equal(add.p_seat,2);
    assert.equal(add.p_step,"lobby-step");
    assert.equal(add.p_client,commands()[0].p_client);
    assert.ok(calls.some(c=>c.name==="dispatch-notifications"));
    click(".ps-toggle");
    click(".ps-challenge");
    assert.equal(get(".ps-panel h2").textContent,"Challenge <img>");
    assert.equal(get(".ps-panel img"),null);
    const format=get(".ps-form select");
    format.value="turn_based";
    format.dispatchEvent(new party.dom.window.Event("change"));
    assert.match(get(".ps-form p").textContent,/72 hours/);
    click(".ps-panel .pr-meta button");
    assert.equal(d.activeElement,get(".ps-toggle"));
    assert.equal(calls.filter(c=>c.name==="party_social").length,1);
    click(control("start"));
    await until(()=>get(control("pick")), "host category pick");
    assert.equal(commands().at(-1).p_step,"lobby-step");
    click(control("pick"));
    await until(()=>get(control("answer")), "ready to answer");
    await until(()=>calls.filter(c=>c.name==="discord-auth").length===2, "silent renewal");
    assert.deepEqual(calls.filter(c=>c.scope?.includes("guilds.members.read")).map(c=>c.prompt),["none","none"]);
    assert.equal(get("#partyCount").textContent,"0 / 2 in");
    assert.equal(get("#partyStage .pr-kicker").textContent,"ROUND 1 / 3");
    assert.match(get("#partyStage .pr-topic").textContent,/Question 1 of 3 · Easy/);
    assert.equal(get(".ps-controls"),null);
    assert.match(get("#partyPlayers").textContent,/SamLeft/);
    assert.match(get("#partyPlayers").textContent,/ChrisReconnecting/);
    assert.equal(get(".pr-option.right"),null);
    click("#partyLeave");
    assert.equal(get("#partyExit").hidden,false);
    click(control("stay"));
    const answer = get('[data-party="answer"][data-pick="1"]');
    answer.click();
    answer.click();
    await until(()=>get(".pr-option.right"), "party answer reveal");
    assert.equal(commands().filter(c=>c.p_action==="v2:answer").length,1);
    assert.equal(commands().at(-1).p_step,"question-step");
    assert.equal(commands().at(-1).p_pick,1);
    assert.match(get("#partyStage").textContent,/215 points/);
    click("#partyLeave");
    click(control("leave"));
    assert.equal(get("#partyDialog").open,false);
    assert.equal(commands().at(-1).p_action,"v2:leave");
    click("#startScreen .party-entry");
    await until(()=>get("#partyDialog[open] [data-party=start]"), "rejoin via Home");
    assert.notEqual(commands().at(-1).p_client,commands()[0].p_client);
    click("#partyLeave");
    assert.equal(party.active(),"startScreen");
    assert.equal(get("#partyDialog").open,false);
    console.log("PASS Discord auto-join, server verification, category picks, single-answer lock, leave and rejoin");
  } finally { party.dom.window.close(); }
}

{
  let started=false, response="games", finishRequest;
  const finished_at="2026-12-18T09:10:00Z";
  const players=[1,2].map(seat=>({
    seat,rank:1,name:seat===1?"Player":"<img>",you:seat===1,score:500,hits:3,best:2,
    awards:{champion:500,quick:350},ready:true,online:true,level:4
  }));
  const party=await fixture({party:true,mockRpc:(name,p)=>{
    if (name==="get_party_history") {
      if (response==="loading") return new Promise(resolve=>{finishRequest=resolve;});
      if (response==="empty") return {games:[]};
      if (response==="failure") throw new Error("Offline");
      return p.p_before ? {games:[{
        mode:"climb",outcome:"miss",points:2000,cleared:9,lifelines:["swap","chance"],players,finished_at
      }]} : {games:[{mode:"rush",players,finished_at}],next_before:"95"};
    }
    if (name==="party_rush") return {
      phase:started?"pick":"lobby",step:started?"new":"old",me:1,host:2,picker:2,number:1,
      mode:"rush",players:players.map(p=>({...p,playing:started})),categories:[{label:"History"}],
      server_now:new Date().toISOString(),deadline:started?new Date(Date.now()+12000).toISOString():null
    };
  }});
  try {
    const {d,w,click,calls}=party;
    const get=sel=>d.querySelector(sel);
    const historyCalls=()=>calls.filter(c=>c.name==="get_party_history");
    const open='[data-party="history"]';
    await until(()=>get(open),"party history entry");
    assert.equal(historyCalls().length,0);
    click(open);
    await until(()=>get(".ph-game"),"party results");
    assert.equal(historyCalls()[0].parameters.p_guild,"123456789");
    assert.equal(historyCalls()[0].parameters.p_before,null);
    assert.match(get(".ph-game summary").textContent,/Tied for first/);
    click(".ph-game summary");
    assert.equal(get(".ph-game").open,true);
    assert.equal(get(".ph-game img"),null);
    assert.match(get(".ph-detail").textContent,/Quick Draw · 0.35s/);
    let copied;
    Object.defineProperty(w.navigator,"clipboard",{value:{writeText:async text=>{copied=text;}}});
    assert.equal(copied,undefined);
    click(".ph-game .pr-copy button");
    await until(()=>get(".pr-copy small").textContent.includes("Copied"),"historical result copied");
    assert.equal(copied,"Trivia Rush · Party Rush\nTied for #1 of 2 · 3/15 correct · 500 pts");
    click(".ph-pages button");
    await until(()=>get(".ph-team"),"older Climb");
    assert.equal(historyCalls()[1].parameters.p_before,"95");
    assert.match(get(".ph-game").textContent,/Missed question 10/);
    assert.match(get(".ph-game").textContent,/Swap Question · Second Chance/);
    click(".ph-game summary");
    click(".ph-game .pr-copy button");
    assert.equal(copied,"Trivia Rush · The Climb\nMissed · 9/12 cleared · 2,000 pts");
    get("#partyDialog").dispatchEvent(new w.Event("cancel",{cancelable:true}));
    assert.ok(get(open)&&get("#partyDialog").open);
    response="failure";
    click(open);
    await until(()=>get(".ph-list button"),"history retry");
    response="empty";
    click(".ph-list button");
    await until(()=>get(".ph-empty strong"),"no games");
    click(".ph-panel .pr-meta button");
    response="loading";
    click(open);
    await until(()=>finishRequest,"pending history call");
    started=true;
    d.dispatchEvent(new w.Event("visibilitychange"));
    await until(()=>get("[data-party=pick]"),"starting match replaces history");
    finishRequest({games:[]});
    await pause(10);
    assert.ok(get("[data-party=pick]")&&!get(".ph-panel"));
    assert.ok(!calls.some(c=>c.parameters?.p_action==="v2:leave"));
    console.log("PASS Party history, pagination, awards, Climb, errors and new game during a pending read");
  } finally {party.dom.window.close();}
}

{
  let state="ok",resolveCollection,started=false;
  const row={name:"<img>",wins:4,draws:1,losses:2,yours:1540,theirs:1620,recent:["W","D","L","W","L"]};
  const page={pages:2,rivals:[row],awards:{champion:{count:2,best:2315},quick:{count:1,best:0}}};
  const party=await fixture({party:true,mockRpc:(name,p)=>{
    if (name==="party_rush") return {
      mode:"rush",step:started?"new":"lobby",phase:started?"pick":"lobby",me:1,host:1,picker:1,number:1,
      players:[{name:"Player",ready:true,playing:true,seat:1,online:true,level:2}],
      server_now:new Date().toISOString(),categories:[{label:"History"}]
    };
    if (name==="get_party_history") return {games:[]};
    if (name!=="get_party_collection") return;
    if (state==="fail") throw new Error("Offline");
    if (state==="wait") return new Promise(resolve=>{resolveCollection=resolve;});
    if (state==="empty") return {rivals:[],pages:0,awards:{}};
    return p.p_page?{...page,rivals:[{...row,name:"RivalTwo"}]}:page;
  }});
  try {
    const {d,click,calls}=party;
    const get=sel=>d.querySelector(sel);
    const tab=i=>click(".ph-tabs button:nth-child("+i+")");
    const requests=()=>calls.filter(c=>c.name==="get_party_collection");
    await until(()=>get('[data-party="history"]'),"party lobby");
    click('[data-party="history"]');
    await until(()=>get(".ph-games .ph-empty"),"games tab");
    assert.equal(requests().length,0);
    tab(2);
    await until(()=>get(".ph-rival"),"first rival");
    assert.equal(requests()[0].parameters.p_guild,"123456789");
    assert.equal(requests()[0].parameters.p_page,0);
    assert.equal(get(".ph-rival img"),null);
    assert.match(get(".ph-rival").textContent,/<img>WDLWL4 wins · 1 draw · 2 losses.*1,540 – 1,620/);
    click(".ph-collection .ph-pages button");
    await until(()=>get(".ph-rival strong")?.textContent==="RivalTwo","next rivals");
    assert.equal(requests()[1].parameters.p_page,1);
    tab(3);
    assert.equal(requests().length,2);
    assert.equal(d.querySelectorAll(".ph-badge.earned").length,2);
    assert.equal(d.querySelectorAll(".ph-badge").length,7);
    assert.match(get(".ph-collection").textContent,/2 of 7.*Champion×2.*2,315 pts.*0.00s/);
    tab(2);
    assert.equal(get(".ph-rival strong").textContent,"RivalTwo");
    tab(1);
    state="fail";
    tab(3);
    await until(()=>get(".ph-collection button"),"retry collection");
    state="empty";
    click(".ph-collection button");
    await until(()=>get(".ph-badges"),"locked awards");
    assert.equal(get(".ph-badge.earned"),null);
    tab(2);
    assert.match(get(".ph-collection").textContent,/No rivalries/);
    tab(1);
    state="wait";
    tab(2);
    await until(()=>resolveCollection,"pending rivalries");
    tab(3);
    resolveCollection(page);
    await until(()=>get(".ph-badges"),"switched to awards while loading");
    assert.equal(get(".ph-rival"),null);
    tab(1);
    resolveCollection=null;
    tab(3);
    await until(()=>resolveCollection,"pending awards");
    started=true;
    d.dispatchEvent(new party.w.Event("visibilitychange"));
    await until(()=>get("[data-party=pick]"),"start from awards");
    resolveCollection(page);
    await pause(20);
    assert.ok(get("[data-party=pick]")&&!get(".ph-panel"));
    console.log("PASS Private rivalry and award tabs, safe aliases, paging, retry, shared and stale reads");
  } finally {party.dom.window.close();}
}

{
  let mode="stats",finish;
  const summary={
    last_win:{names:["<img>","Maya"],score:2750},
    week_start:"2026-12-14T00:00:00Z",week_end:"2026-12-21T00:00:00Z",
    weekly:[{name:"<img>",rank:1,games:4,wins:2,diff:3,average:140.2,best:2750,you:true}],
    records:{score:{names:["<img>"],count:1,value:2750},round:{names:["Maya"],count:1,value:720}},
    climb:{points:2000,cleared:10,outcome:"miss"},
    me:{games:4,wins:2,weekly_wins:2,weekly_rank:1,best:2750,hits:45,streak:7,climbs:3,
      banked:1,summits:0,climb:{points:2000,cleared:8,outcome:"bank"}}
  };
  const party=await fixture({party:true,mockRpc:(name,p)=>{
    if (name==="party_rush") return {
      mode:"rush",step:"lobby",phase:"lobby",players:[{name:"Alex",ready:true,seat:1,online:true,level:2}],
      me:1,host:1,server_now:new Date().toISOString(),number:0
    };
    if (name==="get_party_history") return {games:[]};
    if (name!=="get_party_competition") return;
    if (p.p_lobby_only) return {last_win:summary.last_win};
    if (mode==="late") return new Promise(resolve=>{finish=resolve;});
    if (mode==="fail") throw new Error("Disconnected");
    if (mode==="empty") return {...summary,weekly:[],records:{},climb:null,me:{games:0,climbs:0}};
    return summary;
  }});
  try {
    const {w,d,click,calls}=party;
    const get=sel=>d.querySelector(sel);
    const open='[data-party="competition"]';
    const back='.pc-panel .pr-meta button';
    const requests=()=>calls.filter(c=>c.name==="get_party_competition");
    await until(()=>get(".pc-last")?.textContent.includes("Maya"),"lobby winners");
    assert.equal(requests()[0].parameters.p_guild,"123456789");
    assert.equal(requests()[0].parameters.p_lobby_only,true);
    assert.equal(get(".pc-entry img"),null);
    click(open);
    await until(()=>get(".pc-table"),"weekly table");
    assert.match(get(".pc-table .pc-you").textContent,/<img> \(you\)/);
    assert.equal(get(".pc-table img"),null);
    assert.match(get(".pc-table .pc-you").textContent,/4 games2\+3140\.20/);
    assert.match(get(".pc-body").textContent,/14 Dec.*20 Dec UTC/);
    click(".pc-nav button:nth-child(2)");
    assert.match(get(".pc-body").textContent,/Missed Q11/);
    assert.match(get(".pc-body").textContent,/Best round720 ptsMaya/);
    click(".pc-nav button:nth-child(3)");
    assert.match(get(".pc-body").textContent,/75%/);
    assert.match(get(".pc-body").textContent,/Banked/);
    assert.equal(requests().length,2);
    click(back);
    assert.equal(d.activeElement,get(open));
    click('[data-party="history"]');
    await until(()=>get(".pc-summary strong"),"private summary");
    assert.match(get(".pc-summary").textContent,/this week2.*2,000 pts/);
    click(".ph-panel .pr-meta button");
    mode="fail";
    click(open);
    await until(()=>get(".pc-body button"),"standings retry");
    mode="empty";
    click(".pc-body button");
    await until(()=>get(".ph-empty"),"empty week");
    const escape=new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true});
    get(".pc-nav button").dispatchEvent(escape);
    assert.ok(escape.defaultPrevented && get("#partyDialog").open);
    assert.equal(d.activeElement,get(open));
    mode="late";
    click(open);
    await until(()=>finish,"pending stats");
    w.testPartySdk.guildId="999";
    await until(()=>!get("#partyDialog").open,"clear party on server change");
    finish(summary);
    await pause(20);
    assert.equal(get("#partyStage").textContent,"");
    assert.ok(!get(".pc-table"));
    console.log("PASS Server competition lobby, aliases, standings, personal summary, retry and stale server reads");
  } finally {party.dom.window.close();}
}

{
  // Test the rendered actions separately from the full SQL match.
  const party=await fixture({party:true,mockRpc:(name,p)=>{
    if (name==="party_rush") return {
      mode:"rush",phase:"final",step:"final-1",host:1,me:1,number:9,server_now:new Date().toISOString(),
      rematch:{mine:false,ready:0,total:2},players:["Tester","Finlay"].map((name,i)=>({
        seat:1+i,name,ready:true,playing:true,online:true,score:300-i*50,rank:1+i,hits:2,streak:2,stats:{best:2},rounds_won:2-i
      }))
    };
    if (name==="rankings_result" && p.p_id==="final-1")return {board:"party",before:7,after:4};
    if (name==="get_party_competition")return {
      week_start:"2026-12-28",week_end:"2027-01-04",weekly:[{name:"Tester",rank:4,games:3,wins:2,diff:1,average:123,you:true}]
    };
  }});
  try {
    const {d,click}=party;
    await until(()=>d.querySelector(".rk-party .rk-change"),"Party result movement");
    assert.match(d.querySelector(".rk-party").textContent,/#7 → #4/);
    const again=d.querySelector('[data-party="again"]');
    assert.ok(again);
    click(".rk-week summary");
    await until(()=>d.querySelector(".rk-week .pc-you"),"inline weekly standings");
    assert.equal(again.isConnected,true);
    assert.equal(again.disabled,false);
    console.log("PASS Party rank and weekly standings keep the rematch vote active");
  } finally {party.w.close();}
}

{
  let phase="lobby", mode="rush", mine=null, version=1;
  const party=await fixture({party:true,mockRpc:(name,p)=>{
    if (name!=="party_rush") return;
    const act=p.p_action.slice(3);
    if (act==="mode") mode=p.p_pick===1?"climb":"rush";
    if (act==="start") {phase="question";version++;}
    if (act==="suggest") mine=p.p_pick;
    if (act==="bank") {phase="final";version++;}
    const roster=[1,2].map(seat=>({seat,name:"Friend"+seat,online:true,ready:true,playing:phase!=="lobby",level:1}));
    const climb=phase==="lobby"?null:{
      ladder:JSON.parse(readFileSync("data/climb-ladder.json","utf8")).prizes,checkpoints:[4,8],target:20,
      points:10,safe:0,removed:[],used:[],suggestions:mine==null?{}:{1:mine},result:phase==="final"?"bank":null
    };
    return {mode,phase,climb,mine,players:roster,me:1,host:1,picker:1,number:2,
      step:String(version),votes:mode==="rush"?[0,0]:[0,1],vote:mode==="rush"?null:1,
      category:"History",question:{prompt:"Pick a letter",options:["X","Y","Z"]},
      server_now:new Date().toISOString(),deadline:phase==="lobby"?null:new Date(Date.now()+45000).toISOString()};
  }});
  try {
    const {d,click,calls}=party;
    const get=sel=>d.querySelector(sel);
    const received=action=>calls.filter(c=>c.parameters?.p_action==="v2:"+action);
    const vote='[data-party="mode"][data-pick="1"]';
    await until(()=>get(vote),"mode ballot");
    click(vote);
    await until(()=>get('[data-mode="climb"] [data-party="start"]'),"climb selected");
    assert.match(get(".pr-facts").textContent,/3lifelines/);
    click('[data-party="start"]');
    await until(()=>get('[data-party="lock"]'),"co-op turn");
    assert.equal(received("start")[0].parameters.p_pick,1);
    assert.equal(d.querySelectorAll(".cl-ladder li").length,12);
    assert.deepEqual([...d.querySelectorAll(".cl-lifelines button")].map(b=>b.textContent),
      ["50/50","Second Chance","Swap Question"]);
    assert.equal(get('[data-party="lock"]').disabled,true);
    click('[data-party="suggest"][data-pick="2"]');
    await until(()=>get('[data-party="lock"]:enabled'),"captain can confirm selection");
    assert.equal(get('[data-party="lock"]').dataset.pick,"2");
    click('[data-party="swap"]');
    click('[data-party="cancel"]');
    assert.equal(received("swap").length,0);
    click('[data-party="bank"]');
    assert.equal(received("bank").length,0);
    click('[data-party="confirm"]');
    await until(()=>get(".cl-score"),"shared banked result");
    assert.equal(get(".cl-score").textContent,"10 points");
    click("#partyStage .pr-copy button");
    const field=get(".pr-copy textarea");
    await until(()=>!field.hidden,"manual copy when clipboard is unavailable");
    assert.equal(field.value,"Trivia Rush · The Climb\nBanked · 1/12 cleared · 10 pts");
    assert.equal(field.selectionEnd,field.value.length);
    assert.equal(received("bank").length,1);
    console.log("PASS Mode vote, captain choices, 12-step ladder, lifeline cancellation and bank confirmation");
  } finally {party.dom.window.close();}
}
