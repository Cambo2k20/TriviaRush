import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cards, plan, recording, starWarsPacks } from "./pack.mjs";
import { createTrial } from "./round.mjs";
import { startPreview } from "./serve.mjs";

test("ten cached questions, shuffled audio, no early answers, recoverable and idempotent turns", () => {
  let time = 1000;
  const rpc = createTrial(() => time);
  const initial = rpc("start_solo_game");
  const id = { p_run_id: initial.run_id };
  const next = () => rpc("get_current_solo_question", id);
  assert.equal(initial.duration_seconds, 120);
  assert.deepEqual(initial.question, next().question);
  for (const [index, card] of cards.entries()) {
    const { question } = next();
    assert.equal(question.question, card.question);
    assert.deepEqual(question.recordings, [card.question, ...question.answers].map(text => recording(text).file));
    assert.deepEqual([...question.answers].sort(), [...card.choices].sort());
    assert.deepEqual(Object.keys(question).sort(),
      ["answers", "category_id", "category_label", "difficulty", "position", "question", "recordings"]);
    assert.equal(rpc("get_game_recovery", id).solo.questions_answered, index);
    assert.deepEqual(next().question, question);
    time += 600;
    const args = { ...id, p_position: index + 1, p_request_id: "answer" + index,
      p_selected_index: index === 4 ? null : question.answers.indexOf(card.correct) };
    assert.throws(() => rpc("submit_solo_answer", { ...args, p_selected_index: 4 }));
    const result = rpc("submit_solo_answer", args);
    assert.equal(result.correct_answer, card.correct);
    assert.equal(result.points_awarded, index === 4 ? 0 : [3, 8, 9].includes(index) ? 285 : 190);
    assert.deepEqual(rpc("submit_solo_answer", args), result);
    if (index < 9) {
      assert.throws(() => rpc("submit_solo_answer", { ...args, p_request_id: "other" }));
      assert.equal(next().status, "waiting");
    }
    time += index === 4 ? 1500 : 850;
  }
  assert.equal(next().status, "completed");
  assert.equal(rpc("finish_solo_game", id).correct_answers, 9);
  assert.equal(rpc("get_game_recovery", id).solo, null);
});

test("ten Star Wars playtests cover 100 cards once, with shuffled choices and no early answers", () => {
  const seen = new Set();
  for (const deck of starWarsPacks()) {
    let time = 1000;
    const rpc = createTrial(() => time, deck);
    assert.equal(deck.length, 10);
    assert.equal(deck.filter(c => c.difficulty === "hard").length, 2);
    assert.equal(rpc("get_question_categories").length, 1);
    const { run_id } = rpc("start_solo_game");
    const id = { p_run_id: run_id };
    for (const card of deck) {
      const { question } = rpc("get_current_solo_question", id);
      assert.equal(question.question, card.question);
      assert.equal(question.category_label, "Star Wars");
      assert.ok(!Object.keys(question).some(k => /correct|key|source/.test(k)));
      assert.deepEqual(question.recordings, [card.question, ...question.answers].map(text => recording(text).file));
      assert.deepEqual([...question.answers].sort(), [...card.choices].sort());
      const answer = rpc("submit_solo_answer", { ...id, p_request_id: card.id,
        p_position: question.position, p_selected_index: question.answers.indexOf(card.correct) });
      assert.equal(answer.is_correct, true);
      seen.add(question.question);
      time += 2500;
    }
    assert.equal(rpc("finish_solo_game", id).correct_answers, 10);
  }
  assert.equal(seen.size, 100);
});

test("a Star Wars preview exposes only the selected set and counts only its missing recordings", async t => {
  const folder = await mkdtemp(join(tmpdir(), "trivia-star-wars-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const [first, second] = starWarsPacks();
  const audio = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(300)]);
  const question = deck => recording(deck[0].question).file;
  for (const deck of [first, second, cards]) await writeFile(join(folder, question(deck)), audio);
  const { url, missing, server } = await startPreview({ port: 0, set: 2, folder });
  t.after(() => server.close());
  assert.equal(missing, plan(second).length - 1);
  const line = await fetch(url + "/clips/" + question(second));
  assert.equal(line.status, 200);
  assert.deepEqual(Buffer.from(await line.arrayBuffer()), audio);
  for (const deck of [first, cards]) assert.equal((await fetch(url + "/clips/" + question(deck))).status, 404);
  for (const set of [-1, 1.5, 11, NaN]) await assert.rejects(startPreview({ set, port: 0, folder }), /Choose Star Wars set/);
});

test("the 60 second option expires independently even if a tab sleeps", () => {
  let time = 0;
  const rpc = createTrial(() => time);
  const a = rpc("start_solo_game", { duration: 60 });
  const b = rpc("start_solo_game");
  const id = { p_run_id: a.run_id };
  time = 60000;
  assert.equal(rpc("submit_solo_answer", { ...id, p_position: 1, p_request_id: "late", p_selected_index: 0 }).score, 0);
  assert.equal(rpc("get_game_recovery", id).solo, null);
  assert.equal(rpc("get_current_solo_question", { p_run_id: b.run_id }).question.position, 1);
  assert.equal(rpc("get_current_solo_question", { p_run_id: "missing" }).status, "expired");
});

test("preview can only serve trial assets and the Solo RPC surface", async t => {
  const { server, url } = await startPreview({ port: 0 });
  t.after(() => server.close());
  const html = await (await fetch(url)).text();
  assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]),
    ["/voice-answers.js", "/player.js", "/match-audio.js", "/sound-controls.js", "/trial.js", "/app.js"]);
  for (const path of ["runtime-config.js", "data/categories/science.json", "scripts/voice/pack.mjs",
    "vendor/supabase.js", "clips/secret.mp3", ".env"]) {
    assert.equal((await fetch(url + "/" + path)).status, 404, path);
  }
  const json = { method: "POST", headers: { "Content-Type": "application/json" } };
  const response = await fetch(url + "/solo", { ...json, body: JSON.stringify({ method: "start_solo_game" }) });
  const { question } = await response.json();
  assert.equal(question.recordings.length, 4);
  assert.equal((await fetch(url + "/solo", { ...json, body: "broken" })).status, 400);
  assert.equal((await fetch(url + "/solo", { ...json, body: "x".repeat(2100) })).status, 413);
});
