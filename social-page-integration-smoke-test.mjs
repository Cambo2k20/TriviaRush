import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";

const html = readFileSync("./index.html", "utf8");
const bridgeScript = readFileSync("./social-rpc-bridge.js", "utf8");
const appScript = readFileSync("./app.js", "utf8");
const runtimeConfigScript = readFileSync("./runtime-config.js", "utf8");
const redesignScript = readFileSync("./social-redesign.js", "utf8");

const runtimeErrors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on("jsdomError", (error) => runtimeErrors.push(error));
virtualConsole.on("error", (...values) => runtimeErrors.push(new Error(values.join(" "))));

const dom = new JSDOM(html, {
  url: "https://example.github.io/TriviaRush/",
  runScripts: "outside-only",
  pretendToBeVisual: true,
  virtualConsole
});

const { window } = dom;
let animationFrameCount = 0;
window.alert = () => {};
window.prompt = () => "Tester";
window.scrollTo = () => {};
window.HTMLElement.prototype.scrollIntoView = () => {};
window.requestAnimationFrame = (callback) => {
  animationFrameCount += 1;
  if (animationFrameCount > 100) {
    runtimeErrors.push(new Error("The social page entered a runaway animation/render loop."));
    return 0;
  }
  return window.setTimeout(() => callback(Date.now()), 0);
};
window.cancelAnimationFrame = (identifier) => window.clearTimeout(identifier);
window.speechSynthesis = { cancel() {}, speak() {} };
window.AudioContext = class {
  get state() { return "suspended"; }
  resume() { return Promise.resolve(); }
};
window.CSS = window.CSS || {};
window.CSS.escape = window.CSS.escape || ((value) => String(value).replace(/[^a-zA-Z0-9_-]/g, "\\$&"));

if (window.HTMLDialogElement) {
  window.HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
    this.setAttribute("open", "");
  };
  window.HTMLDialogElement.prototype.close = function close() {
    this.open = false;
    this.removeAttribute("open");
  };
}

window.addEventListener("error", (event) => {
  runtimeErrors.push(event.error || new Error(event.message));
});
window.addEventListener("unhandledrejection", (event) => {
  runtimeErrors.push(event.reason instanceof Error ? event.reason : new Error(String(event.reason)));
});

const categories = [{
  category_id: "science",
  label: "Science",
  question_count: 100,
  icon_key: "flask",
  color: "#41E28C",
  sort_order: 10
}];

let authChanged;
let delayed = null;
const permanent = (id) => ({ id, email: id + "@example.test", is_anonymous: false, user_metadata: { password_setup_complete: true } });
const match = (name) => ({ opponent_display_name: name, opponent_account_number: 14, outcome: "win",
  match_format: "live", player_score: 100, opponent_score: 50, played_at: new Date().toISOString() });
const rpcData = {
  get_question_categories: categories,
  get_social_dashboard: {
    friends: [{ player_id: "friend-1", display_name: "Sam", account_number: 1002, presence_status: "Offline" }],
    incoming: [],
    outgoing: []
  },
  get_duel_invitations: [{host_display_name:"Sam",host_account_number:1002,room_code:"PRIVATE",duration_seconds:60,category_id:"mixed"}],
  get_turn_challenges: { active: [], recent_closed: [] },
  get_duel_history_page: {total:37,wins:20,draws:7,losses:10,more:true,
    matches:[{...match("Former Opponent"),match_id:"first"}]},
  get_duel_leaderboard_v2: [],
  get_notifications: [],
  get_notification_preferences: [{
    push_enabled: false,
    email_enabled: false,
    challenge_notifications: true,
    friend_request_notifications: true,
    active_push_subscriptions: 0
  }],
  get_unread_notification_count: 0
};

const heartbeats = [];
const historyRequests = [];
const client = {
  auth: {
    onAuthStateChange: (callback) => {
      authChanged = callback;
      return { data: { subscription: { unsubscribe() {} } } };
    },
    getSession: async () => ({
      data: {
        session: {
          user: {
            id: "user-1",
            email: "tester@example.com",
            is_anonymous: false,
            user_metadata: { password_setup_complete: true }
          }
        }
      },
      error: null
    }),
    signInAnonymously: async () => ({ data: null, error: null })
  },
  from: () => ({
    select() { return this; },
    eq() { return this; },
    maybeSingle: async () => ({
      data: { id: "user-1", display_name: "Tester", account_number: 1001 },
      error: null
    })
  }),
  rpc: async (name,params) => {
    if (name==="update_friend_presence") heartbeats.push(params);
    if (name==="get_duel_history_page") historyRequests.push(params);
    const data = rpcData[name] ?? [];
    if (delayed && ["get_duel_history_page", "get_social_dashboard"].includes(name)) await delayed;
    return { data, error: null };
  }
};

window.supabase = { createClient: () => client };

window.eval(bridgeScript);
window.eval(runtimeConfigScript);
window.eval(appScript);
window.eval(redesignScript);
window.document.dispatchEvent(new window.Event("DOMContentLoaded"));

await new Promise((resolve) => window.setTimeout(resolve, 100));
window.document.querySelector("#duelButton")?.click();
await new Promise((resolve) => window.setTimeout(resolve, 250));

const failures = [];
const assert = (name, condition) => {
  if (!condition) failures.push(name);
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}`);
};

// The tab structure is covered by social-redesign-smoke-test.mjs. This test
// specifically protects the real inactive-to-active click transition that
// previously triggered a self-sustaining MutationObserver loop.
assert("Play friends opens the social screen", window.document.querySelector("#socialScreen")?.classList.contains("active"));
assert("social rendering settles after the click", animationFrameCount < 100);
assert("the merged runtime raises no browser errors", runtimeErrors.length === 0);

const d = window.document;
const tick = () => new Promise(resolve => window.setTimeout(resolve, 30));
assert("A waiting invite cannot override the friend's status",
  d.querySelector("#friendsCompactList .social-status-copy")?.textContent==="Offline");
assert("A visible permanent account reports presence", heartbeats[0]?.p_visible===true);
Object.defineProperty(d,"hidden",{configurable:true,value:true});
d.dispatchEvent(new window.Event("visibilitychange"));
await tick();
assert("Hiding the tab clears only its heartbeat",
  heartbeats.at(-1)?.p_visible===false && heartbeats.at(-1).p_client===heartbeats[0].p_client);
delete d.hidden;
d.dispatchEvent(new window.Event("visibilitychange"));
await tick();
assert("Returning to the tab restores presence",heartbeats.at(-1)?.p_visible===true);
const hasPrivateRows = () => ["#friendsList", "#duelHistory", "#socialScreen", "#historyMatchDetails"]
  .some(selector => /Sam|Former Opponent/.test(d.querySelector(selector)?.textContent || ""));
const totals=()=>["socialTotalMatches","socialTotalWins","socialWinRate"].map(id=>d.getElementById(id).textContent).join("/");
assert("Totals come from the whole history while only one page is open",totals()==="37/20/54%");
const initial=rpcData.get_duel_history_page;
rpcData.get_duel_history_page=null;
d.querySelector(".social-load-older").click();
await tick();
assert("A failed page preserves loaded rows and offers a retry",
  d.querySelector(".social-load-older").textContent==="Try again" && totals()==="37/20/54%");
rpcData.get_duel_history_page={...initial,more:false,matches:[match("Older Opponent")]};
d.querySelector(".social-load-older").click();
await tick();
assert("Older uses both server cursor fields and appends rows",historyRequests.at(-1).p_before_id==="first" &&
  historyRequests.at(-1).p_before_time===initial.matches[0].played_at &&
  d.querySelectorAll("#recentMatchesList .social-history-row").length===2 && d.querySelector(".social-load-older").hidden);
let late;
delayed=new Promise(resolve=>{late=resolve;});
d.querySelector('[data-history-format="turn_based"]').click();
delayed=null;
rpcData.get_duel_history_page={total:1,wins:1,draws:0,losses:0,more:false,matches:[match("Former Opponent")]};
d.querySelector('[data-history-format="live"]').click();
await tick();
late();
await tick();
assert("A newer format resets the cursor and wins a response race",historyRequests.at(-1).p_match_format==="live" &&
  !historyRequests.at(-1).p_before_id && totals()==="1/1/100%" &&
  !d.querySelector("#recentMatchesList").textContent.includes("Older Opponent"));
d.querySelector("#historyOpponentFilter").value="14";
d.querySelector("#historyOpponentFilter").dispatchEvent(new window.Event("change"));
await tick();
assert("The opponent filter keeps the format and scopes the totals",
  historyRequests.at(-1).p_opponent_account_number===14 && d.querySelector(".social-history-heading").textContent.includes("#14"));
d.querySelector("#recentMatchesList button").click();
assert("Account A match details are open", d.querySelector("#historyMatchDialog").open && hasPrivateRows());

let release;
delayed = new Promise(resolve => { release = resolve; });
d.querySelector("#duelButton").click(); // Begin another private dashboard load as account A.
d.querySelector("#historyOpponentFilter").dispatchEvent(new window.Event("change"));
authChanged("SIGNED_IN", { user: permanent("user-2") });
assert("A direct switch clears private rows, dialog and cached RPCs immediately",
  !hasPrivateRows() && !d.querySelector("#historyMatchDialog").open && window.triviaRushSocialRpcCache.size === 0);
rpcData.get_social_dashboard = { friends: [{ player_id: "new-friend", display_name: "New Friend", account_number: 20 }] };
rpcData.get_duel_invitations = [];
rpcData.get_duel_history_page = {total:1,wins:1,draws:0,losses:0,more:false,matches:[match("New Opponent")]};
delayed = null;
await tick();
release();
await tick();
assert("Account B keeps its own friends and history after late account A responses",
  !hasPrivateRows() && d.querySelector("#socialScreen").textContent.includes("New Friend")
  && d.querySelector("#recentMatchesList").textContent.includes("New Opponent")
  && !JSON.stringify([...window.triviaRushSocialRpcCache.values()]).includes("Former Opponent"));
authChanged("TOKEN_REFRESHED", { user: permanent("user-2") });
assert("Token refresh preserves same-account history", d.querySelector("#recentMatchesList").textContent.includes("New Opponent"));
authChanged("SIGNED_OUT", null);
assert("Sign-out immediately clears the visible and cached history",
  !d.querySelector("#socialScreen").textContent.includes("New Opponent") && window.triviaRushSocialRpcCache.size === 0);

console.log(`INFO  animation frames scheduled: ${animationFrameCount}`);
if (runtimeErrors.length) {
  for (const error of runtimeErrors) {
    console.error(error?.stack || error?.message || String(error));
  }
}

window.close();
process.exit(failures.length ? 1 : 0);
