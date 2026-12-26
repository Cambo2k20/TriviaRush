import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import { JSDOM } from "jsdom";

const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const markup = read("index.html").match(/<dialog id="partyDialog"[\s\S]*?<\/dialog>/)[0];
const scripts = ["wallet-ui", "server-membership", "the-climb", "party-social",
  "party-competition", "party-rush"].map(name => read(name + ".js"));

// One window and the shipped party controller per device. Each controller
// creates its own connection ID, keeps its last step and submits its own taps.
// Drive the next scheduled poll explicitly. No sleeps or background heartbeats
// while another device is taking a turn or simulating a network interruption.
export async function openClient(t, { user, sdk, rpc }) {
  const { window: w } = new JSDOM(markup, {
    url: "https://party.example.test/", runScripts: "outside-only", pretendToBeVisual: true
  });
  t.after(() => w.close());
  const doc = w.document;
  await new Promise(resolve => doc.addEventListener("DOMContentLoaded", resolve, { once: true }));
  w.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  w.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  w.scrollTo = () => {};
  const timers = new Map();
  let nextId = 0;
  w.setInterval = () => 0; // Visual countdown only. The database owns deadlines.
  w.setTimeout = callback => { timers.set(++nextId, callback); return nextId; };
  w.clearTimeout = id => timers.delete(id);
  for (const source of scripts) w.eval(source);

  const find = selector => doc.querySelector(selector);
  const control = (action, pick) => find('#partyDialog [data-party="' + action + '"]' +
    (pick == null ? "" : '[data-pick="' + pick + '"]'));
  const calls = [];
  let last, dropNext = false;
  function request(params) {
    const drop = dropNext;
    dropNext = false;
    const saved = rpc(params);
    calls.push({ params, saved });
    return saved.then(data => {
      // The transaction has committed. Lose only the reply, so neither the
      // controller nor the simulated reader learns the new step or choice.
      if (drop) throw new Error("Lost reply");
      last = data;
      return { data };
    });
  }
  const game = w.createPartyRush({
    getContext: () => ({ user, sdk }), request, competition: async () => ({ data: {} })
  });

  async function send(kind, dispatch, { lose = false, error } = {}) {
    const before = calls.length;
    dropNext = lose;
    dispatch();
    assert.equal(calls.length, before + 1, kind + " must make exactly one request");
    const { params, saved } = calls[before];
    assert.equal(params.p_action, "v2:" + kind);
    if (error) await assert.rejects(saved, { code: error });
    else await saved;
    await nextTurn(); // Include the controller's success or recovery render.
    const status = find("#partyConnection").textContent;
    assert.equal(status, error ? "Paused" : lose ? "Reconnecting" : "Connected", kind);
    if (lose || error) return;
    assert.equal(find("#partyDialog").dataset.phase, last.phase);
    return last;
  }
  function press(action, pick, options) {
    const button = control(action, pick);
    assert.ok(button && !button.disabled, "Expected an enabled " + action + " control");
    return send(action === "retry" ? "view" : action, () => {
      button.click();
      if (options?.double) button.click();
    }, options);
  }
  function confirm(action, options) {
    const button = control(action);
    assert.ok(button && !button.disabled, action);
    const before = calls.length;
    button.click();
    assert.equal(calls.length, before, "Opening confirmation must not take the action");
    return send(action, () => control("confirm").click(), options);
  }
  function poll() {
    assert.equal(timers.size, 1, "Expected one pending poll");
    const [[id, callback]] = timers;
    timers.delete(id);
    return send("view", callback);
  }
  const joined = await send("join", game.open);
  return {
    id: user.id, seat: joined.me, connection: calls[0].params.p_client,
    get state() { return last; },
    get packet() { return calls.at(-1).params; },
    find, control, press, confirm, poll, replay: rpc
  };
}
