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
let authorizations = 0;
const sdk = {
  guildId: guild, clientId: "application", commands: { authorize: async args => {
    authorizations++;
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

const open = () => d.querySelector("[data-open-daily]").click();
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
assert.equal(authorizations, 0, "Opening the board cannot silently request more Discord permissions");
assert.equal(get("Action").textContent, "Verify server membership");
get("Action").click();
await tick();
assert.equal(get("Action").textContent, "Retry verification");
allow = true;
next = ready;
get("Action").click();
await tick();
assert.equal(get("Standings").hidden, false);
assert.equal(get("BoardEmpty").hidden, false);
assert.equal(get("Action").textContent, "Start today’s five");
assert.ok(calls.every(p => p.p_action === "view"));

next = playing;
get("Action").click();
await tick();
assert.deepEqual(calls.at(-1), { p_guild_id: guild, p_action: "start", p_day: ready.day });
assert.equal(get("Play").hidden, false);
assert.equal(get("Standings").hidden, true);
assert.equal(get("Options").children.length, 3);
get("Close").click();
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
assert.match(get("Board").textContent, /<img> \(you\)Discord @test.player/);
assert.equal(get("Board").querySelector("img"), null);
assert.match(get("Recaps").textContent, /1 of 2 missed it/);
assert.match(get("Recaps").textContent, /Every finisher got all five right/);

let oldResponse;
read = () => new Promise(resolve => { oldResponse = resolve; });
get("Refresh").click();
context = { sdk, user: { id: "someone-else" } };
daily.reset();
oldResponse({ data: completed });
await tick();
assert.equal(get("ServerDialog").open, false);
assert.equal(get("Board").children.length, 0);
assert.equal(get("Recaps").children.length, 0);
window.close();
console.log("PASS Daily server UI gates, consent, retry, resume, scores, recaps and account switch");
