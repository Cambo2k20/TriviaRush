import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const { window } = new JSDOM(readFileSync("index.html", "utf8"), {
  url: "https://activity.example/", runScripts: "outside-only"
});
window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
window.HTMLDialogElement.prototype.close ??= function () {
  this.open = false;
  this.dispatchEvent(new window.Event("close"));
};
const d = window.document;
const get = id => d.querySelector("#daily" + id);
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const guild = "123456789012345678";
const user = { id: "player", is_anonymous: false };
const prompts = [];
const sdk = {
  guildId: guild, clientId: "application", commands: { authorize: async args => {
    prompts.push(args.prompt);
    assert.deepEqual([...args.scope], ["identify", "guilds.members.read"]);
    return { code: "one-time-code" };
  } }
};
let context = { sdk: null, user };
let member = false;
let allow = false;
let next;
let read;
const calls = [];
const ready = {
  day: "2026-12-06", server_now: "2026-12-06T12:00Z", resets_at: "2026-12-07T00:00Z",
  status: "ready", board: [], score: null, recap: null, yesterday: null
};
const playing = { ...ready, status: "playing", question: {
  position: 1, prompt: "Which moon orbits Earth?", category: "Science", options: ["Europa", "The Moon", "Phobos"]
} };
window.eval(readFileSync("server-membership.js", "utf8"));
window.eval(readFileSync("daily-server.js", "utf8"));
const daily = window.createDailyServerChallenge({
  getContext: () => context,
  request: async params => {
    calls.push({ ...params });
    if (!member) return { error: { code: "PT403" } };
    return read ? read() : { data: next };
  },
  verify: async (code, server) => {
    assert.equal(code, "one-time-code");
    assert.equal(server, guild);
    member = allow;
    return allow ? { data: { verified: true } } : { error: new Error("declined") };
  },
  discordName: identity => identity?.username ? "Discord @" + identity.username : ""
});

assert.equal(d.querySelector("#startScreen [data-open-daily]"), null);
assert.ok(get("OnlineButton").hasAttribute("data-open-daily"));
const open = () => get("OnlineButton").click();
open();
assert.match(get("Message").textContent, /Open Trivia Rush in a Discord server/);
get("Close").click();
context = { sdk, user: { ...user, is_anonymous: true } };
open();
assert.match(get("Message").textContent, /sign in with Discord/);
assert.equal(calls.length, 0);
get("Close").click();

context = { sdk, user };
get("OnlineButton").click();
await tick();
assert.deepEqual(prompts, ["none"], "Only silent authorization is allowed before pressing Verify");
assert.equal(get("Action").textContent, "Verify server membership");
get("Action").click();
await tick();
assert.equal(get("Action").textContent, "Retry verification");
assert.deepEqual(prompts, ["none", undefined]);
allow = true;
next = { ...ready, membership_expires_at: "2026-12-06T12:05Z" };
get("Action").click();
await tick();
assert.equal(get("Standings").hidden, false);
assert.equal(get("BoardEmpty").hidden, false);
assert.equal(get("Action").textContent, "Start today’s five");
assert.deepEqual(prompts, ["none", undefined, undefined, "none"], "Renew a nearly expired membership silently");
assert.ok(calls.every(p => p.p_action === "view"));

next = playing;
get("Action").click();
await tick();
assert.deepEqual(calls.at(-1), { p_guild_id: guild, p_action: "start", p_day: ready.day });
assert.equal(get("Play").hidden, false);
assert.equal(get("Standings").hidden, true);
assert.equal(get("Options").children.length, 3);
get("Close").click();
assert.equal(get("ServerDialog").open, false);
open();
await tick();
assert.equal(get("Prompt").textContent, playing.question.prompt);
assert.equal(calls.at(-1).p_action, "view", "Reopening resumes the saved attempt");

let answerResult;
read = () => new Promise(resolve => { answerResult = resolve; });
get("Options").children[1].click();
get("Options").children[2].click();
assert.equal(calls.filter(p => p.p_action === "answer").length, 1);
assert.deepEqual(calls.at(-1), { p_guild_id: guild, p_action: "answer", p_day: ready.day, p_position: 1, p_choice: 1 });
answerResult({ error: new Error("Lost response") });
await tick();
assert.equal(get("Action").textContent, "Refresh challenge");
read = null;
next = { ...playing, question: { ...playing.question, position: 2 } };
get("Action").click();
await tick();
assert.equal(calls.at(-1).p_action, "view");
assert.equal(get("Position").textContent, "Question 2 of 5");

const completed = {
  ...ready, status: "complete", score: 4,
  board: [{ place: 1, score: 4, is_you: true, display_name: "<img>", discord_identity: { username: "test.player" } }],
  recap: { prompt: "Hard question?", answer: "Right answer", misses: 1, finishers: 2 },
  yesterday: { misses: 0, finishers: 1 }
};
next = completed;
get("Options").children[0].click();
await tick();
assert.equal(get("Score").textContent, "4 / 5");
assert.equal(get("Result").hidden, false);
assert.match(get("Board").textContent, /<img> \(you\)Discord @test.player/);
assert.equal(get("Board").querySelector("img"), null);
assert.match(get("Recaps").textContent, /1 of 2 missed it/);
assert.match(get("Recaps").textContent, /Every finisher got all five right/);

// Timed packs use the server deadline and do not request the next question
// while the player is reading the reveal.
const previous = { position: 1, prompt: "Which moon?", choice: "Europa", correct_answer: "The Moon", is_correct: false, bonus: 0 };
next = { ...playing, timed: true, deadline: "2026-12-06T12:00:15Z" };
get("Refresh").click();
await tick();
assert.equal(get("Timer").textContent, "15s");
assert.equal(get("Trail").children.length, 5);
assert.equal(get("Progress").hidden, true);
next = { ...ready, timed: true, position: 1, status: "reveal", review: [previous] };
get("Options").children[0].click();
await tick();
assert.equal(get("Reveal").hidden, false);
assert.match(get("Reveal").textContent, /The Moon/);
assert.equal(get("Timer").hidden, true);
assert.equal(get("Trail").children[0].className, "miss");
assert.equal(get("Options").children.length, 0);
next = { ...playing, timed: true, question: { ...playing.question, position: 2 }, deadline: "2026-12-06T12:00:15Z", review: [previous] };
get("Action").click();
await tick();
assert.deepEqual(calls.at(-1), { p_guild_id: guild, p_action: "next", p_position: 1, p_day: ready.day });
// An expired clock re-reads state without sending a guess.
next = { ...next, deadline: ready.server_now };
get("Refresh").click();
await tick();
assert.equal(get("Timer").textContent, "0s");
assert.ok([...get("Options").children].every(button => button.disabled));
const numCalls = calls.length;
next = { ...ready, timed: true, position: 2, status: "reveal", review: [previous, { ...previous, position: 2, choice: null }] };
await new Promise(resolve => setTimeout(resolve, 85));
assert.equal(calls.length, numCalls + 1);
assert.equal(calls.at(-1).p_action, "view");
assert.match(get("Reveal").textContent, /Time ran out/);
next = { ...playing, timed: true, question: { ...playing.question, position: 3 }, deadline: "2026-12-06T12:00:15Z" };
get("Action").click();
await tick();
const shared = [];
Object.defineProperty(window.navigator, "clipboard", { value: { writeText: async text => shared.push(text) } });
next = { ...completed, timed: true, points: 456, elapsed_ms: 23000, board: [],
  review: [previous, ...Array.from({ length: 4 }, (_, j) => ({ ...previous, choice: "The Moon", position: j+2, is_correct: true, bonus: 14 }))] };
get("Options").children[1].click();
await tick();
get("Copy").click();
await tick();
assert.equal(shared.length, 1);
assert.match(shared[0], /🟥🟩🟩🟩🟩 4\/5 · 456 pts/);
assert.doesNotMatch(shared[0], /Moon|Europa|123456789|daily.alice/);
window.navigator.clipboard.writeText = async () => { throw new Error("Clipboard blocked"); };
get("Copy").click();
await tick();
assert.equal(get("ShareText").value, shared[0]);
assert.equal(get("ShareText").hidden, false);

let oldResponse;
read = () => new Promise(resolve => { oldResponse = resolve; });
get("Refresh").click();
context = { sdk, user: { id: "someone-else" } };
daily.reset();
oldResponse({ data: completed });
await tick();
assert.equal(get("EntryHint"), null);
assert.equal(get("ServerDialog").open, false);
assert.equal(get("Board").children.length, 0);
assert.equal(get("Recaps").children.length, 0);
assert.equal(get("ShareText").value, "");
assert.equal(get("Trail").children.length, 0);
// Closing a dialog or switching Discord accounts before a code arrives
// must never verify the replacement session or replay an old request.
let release;
context = { sdk, user };
member = false;
read = null;
sdk.commands.authorize = args => new Promise(resolve => {
  assert.equal(args.prompt, "none");
  release = resolve;
});
open();
await tick();
const priorCalls = calls.length;
context = { sdk, user: { id: "new-player" } };
daily.reset();
release({ code: "one-time-code" });
await tick();
assert.equal(member, false);
assert.equal(calls.length, priorCalls);
window.close();
console.log("PASS Daily server UI gates, consent, retry, resume, scores, recaps and account switch");
