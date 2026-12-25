import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { JSDOM } from "jsdom";

const html = readFileSync("index.html", "utf8");
const player = { id: "test", email: "test@example.test", is_anonymous: false };
const sdk = { guildId: "guild", instanceId: "game", commands: {} };
const getContext = () => ({ sdk, user: player });
const ok = data => ({ data, error: null });
const item = (reason, amount, units = 1) => ({ reason, amount, units });
const receipt = (total, ...items) => ({ total, items, pending: false });
const now = "2026-12-25T12:00:00Z";

function fixture(...scripts) {
  const { window: w } = new JSDOM(html, {
    url: "https://example.test/", runScripts: "outside-only", pretendToBeVisual: true
  });
  w.scrollTo = () => {};
  w.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  w.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  for (const name of ["wallet-ui", ...scripts]) w.eval(readFileSync(name + ".js", "utf8"));
  return { w, find: selector => w.document.querySelector(selector) };
}

async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await wait(5);
  }
  assert.fail("Timed out waiting for results");
}

// Resume through normal game recovery. A result must not fetch the account
// history, use the opponent's reward or carry a previous player's receipt.
for (const mode of ["solo", "live", "turn_based"]) {
  const { w, find } = fixture();
  const solo = mode === "solo";
  const duel = { match_id: "match", match_format: mode, room_code: "12345678" };
  const calls = [];
  let auth;
  const recovery = solo ? { server_now: now, solo: { run_id: "run", category_id: "science", ends_at: now } } : { duel };
  w.TRIVIA_RUSH_CONFIG = { supabaseUrl: "https://example.test", supabasePublishableKey: "test" };
  w.supabase = { createClient: () => ({
    functions: { invoke: async () => ok({}) },
    auth: {
      getSession: async () => ok({ session: { user: player } }),
      onAuthStateChange(fn) { auth = fn; return ok({ subscription: {} }); }
    },
    from: () => ({
      select() { return this; }, eq() { return this; },
      async maybeSingle() { return ok({ id: player.id, display_name: "Test", account_number: 1 }); }
    }),
    async rpc(name) {
      calls.push(name);
      if (name === "get_game_recovery") return ok(recovery);
      if (name === "get_question_categories") return ok([{ category_id: "science", label: "Science", question_count: 100 }]);
      if (name === "finish_solo_game") return ok({ session_id: "saved", score: 10, questions_answered: 3,
        reward: receipt(10, item("solo_finish", 10)) });
      if (name === "get_duel_state" || name === "get_turn_challenge_state") return ok({
        ...duel, status: "completed", server_now: now, game_mode: "duel_60",
        self: { outcome: "win", score: 100 }, opponent: { score: 50, reward: receipt(999) },
        reward: receipt(20, item("duel_win", 20))
      });
      return ok([]);
    }
  }) };
  try {
    w.eval(readFileSync("app.js", "utf8"));
    const slot = find(solo ? "#soloReward" : "#duelReward");
    await until(() => !slot.hidden);
    assert.match(slot.textContent, solo ? /\+10 Rush Coins.*Solo finish/ : /\+20 Rush Coins.*Duel win/);
    assert.doesNotMatch(slot.textContent, /999/);
    assert.ok(!calls.includes("get_my_wallet"));
    assert.ok(!find(solo ? "#playAgainButton" : "#duelRematchButton").disabled);
    auth("SIGNED_OUT", null);
    assert.ok(slot.hidden && !slot.textContent);
  } finally { w.close(); }
}

{
  const { w, find } = fixture("server-membership", "daily-server");
  const shared = [];
  Object.defineProperty(w.navigator, "clipboard", { value: { writeText: async text => shared.push(text) } });
  let reward = receipt(50, item("daily_finish", 30), item("daily_perfect", 20));
  const daily = w.createDailyServerChallenge({
    getContext, request: async () => ok({
      status: "complete", score: 5, board: [], review: [{ is_correct: true }], day: now.slice(0,10),
      server_now: now, resets_at: "2026-12-26T00:00:00Z", reward
    })
  });
  try {
    find("[data-open-daily]").click();
    await until(() => !find("#dailyReward").hidden);
    assert.match(find("#dailyReward").textContent, /\+50 Rush Coins.*Daily challenge \+30.*Perfect 5\/5 \+20/);
    find("#dailyCopy").click();
    assert.doesNotMatch(shared[0], /coins|perfect/i);
    reward = { ...receipt(0), notice: "already_paid" };
    find("#dailyRefresh").click();
    await until(() => find("#dailyReward").textContent.includes("No Rush Coins"));
    assert.match(find("#dailyReward").textContent, /already earned.*midnight UTC across all servers/);
    daily.reset();
    assert.equal(find("#dailyReward").textContent, "");
  } finally { w.close(); }
}

{
  const { w, find } = fixture("category-progression-ui", "server-membership", "the-climb", "party-social", "party-competition", "party-rush");
  const players = ["A", "B"].map((name, i) => ({
    seat: i+1, rank: i+1, name, playing: true, online: true, hits: 5, score: 900-i, stats: {}, rounds_won: 2-i
  }));
  const base = { me: 1, host: 1, picker: 1, players, number: 9, server_now: now, best_of_three: true };
  const result = { ...base, step: 10, phase: "final", mode: "rush", rematch: { total: 2, ready: 0 },
    category_xp: { status: "credited", total_xp_awarded: 50, source_kind: "party_rush",
      categories: [{ label: "Science", xp_awarded: 50, level_before: 1, level_after: 2, unlocked_titles: ["Lab Assistant"] }] },
    reward: receipt(70, item("rush_finish",20), item("rush_hit",10,5), item("rush_win",15), item("first_win",25)) };
  const climb = { suggestions: {}, removed: [], used: [], checkpoints: [4,8], points: 50000, safe: 2000,
    target: 100000, ladder: [10,20,50,100,250,500,1000,2000,5000,10000,50000,100000] };
  let reply = { ...result, reward: { pending: true, total: 0, items: [] } };
  const party = w.createPartyRush({ getContext, request: async () => ok(reply) });
  const stage = find("#partyStage");
  const refresh = () => w.document.dispatchEvent(new w.Event("visibilitychange"));
  try {
    party.open();
    await until(() => stage.textContent.includes("Rewards pending"));
    assert.equal(find("[data-party=again]").disabled, false);
    reply = result;
    refresh();
    await until(() => stage.textContent.includes("+70 Rush Coins"));
    assert.match(stage.textContent, /Party Rush finish \+20.*5 correct \+10.*Party Rush win \+15.*First win of the day \+25/);
    assert.match(find(".pr-mastery summary").textContent, /50 category XP.*Unlocked · Lab Assistant/);
    assert.match(find(".pr-mastery li").textContent, /Science.*LV 1 → 2.*50 XP/);
    const toggle = find(".pr-mastery summary");
    toggle.focus();
    toggle.click();
    reply = { ...result, rematch: { ready: 1, total: 2 } };
    refresh();
    await until(() => !toggle.isConnected);
    assert.ok(find(".pr-mastery").open);
    assert.equal(w.document.activeElement,find(".pr-mastery summary"));
    assert.doesNotMatch(find("#partyPlayers").textContent, /coins|Lab Assistant|category XP/i);
    find(".pr-copy button").click();
    await until(() => !find(".pr-copy textarea").hidden);
    assert.doesNotMatch(find(".pr-copy textarea").value, /coins|first win|Lab Assistant|category XP/i);

    reply = { ...base, mode: "climb", phase: "question", step: 11, number: 12, climb, coins_enabled: true,
      question: { prompt: "Pick a number", options: ["1", "2", "3"] },
      coin_preview: { target: 150, bank: 85, safe: 40, eligible: false } };
    find("[data-party=again]").click();
    await until(() => find(".cl-strip"));
    assert.equal(find("#partyStage .wallet-result"), null);
    assert.equal(find("#partyStage .pr-mastery"), null);
    assert.match(stage.textContent, /150 coins.*85 coins.*40 coins.*Voice chat/);
    find("#partyLeave").click();
    assert.match(find("#partyExit").textContent, /won’t earn coins/);
    reply = { ...reply, coins_enabled: false, coin_preview: { ...reply.coin_preview, left: true } };
    refresh();
    await until(() => stage.textContent.includes("You left this run early"));
    assert.doesNotMatch(stage.textContent, /Voice chat/);
    assert.doesNotMatch(find("#partyExit").textContent, /won’t earn coins/);
    find("[data-party=stay]").click();
    reply = { ...reply, coin_preview: { ...reply.coin_preview, left: false, eligible: true } };
    refresh();
    await until(() => !find(".cl-coin-hint"));
    find("[data-party=bank]").click();
    assert.match(stage.textContent, /Each eligible player earns 85 Rush Coins/);
    reply = { ...reply, phase: "final", step: 12, climb: { ...climb, result: "bank" },
      category_xp: { status: "credited", total_xp_awarded: 0, source_kind: "climb", categories: [] }, reward: receipt(85, item("climb_11",85)) };
    find("[data-party=confirm]").click();
    await until(() => stage.textContent.includes("+85 Rush Coins"));
    assert.match(stage.textContent, /The Climb · Step 11/);
    assert.match(find(".pr-mastery").textContent, /0 category XP.*Correct suggestions/);
    reply = { ...result, step: 13, me: 3, players: [...players,{ seat: 3, name: "C", playing: false }] };
    refresh();
    await until(() => stage.textContent.includes("Watching"));
    assert.equal(find("#partyStage .wallet-result"), null);
    assert.equal(find("#partyStage .pr-mastery"), null);
    party.reset(false);
    assert.equal(stage.textContent, "");
  } finally { w.close(); }
}
console.log("PASS private coin receipts, pending updates, replay, account changes, sharing and Climb previews");
