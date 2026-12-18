import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cards, plan, recording } from "./pack.mjs";
import { generate, pending } from "./generate.mjs";

test("the same spoken text always uses the same file, regardless of its slot or grade", () => {
  assert.equal(new Set(cards.map(card => card.id)).size, 10);
  assert.equal(plan().length, 40);
  assert.deepEqual(plan([cards[0], cards[0]]), plan([cards[0]]));
  assert.deepEqual(plan(cards.map(card => ({ ...card, choices: [...card.choices].reverse() }))), plan());
  assert.notEqual(recording("London").file, recording("London?").file);
  for (const { request, file } of plan()) {
    assert.match(file, /^[a-f0-9]{64}\.mp3$/);
    assert.deepEqual(request.voice, { languageCode: "en-GB", name: "en-GB-Chirp3-HD-Leda" });
    assert.deepEqual(request.audioConfig, { audioEncoding: "MP3" });
    assert.deepEqual(Object.keys(request.input), ["text"]);
  }
});

test("dry run stays offline, errors stop spending and a second run skips good files", async t => {
  const folder = await mkdtemp(join(tmpdir(), "trivia-voice-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const dry = await generate({ folder, token: () => assert.fail("requested credentials") });
  assert.equal(dry.missing, 40);
  assert.ok(dry.characters <= 1500);
  const config = { folder, project: "voice-test", token: () => "test", write: true, pause: async () => {} };
  await assert.rejects(generate({ ...config, project: "" }), /project-id/);
  const good = { ok: true, json: async () => ({ audioContent: Buffer.from("ID3" + "x".repeat(500)).toString("base64") }) };
  let calls = 0;
  const send = async (url, options) => {
    assert.equal(url, "https://texttospeech.googleapis.com/v1/text:synthesize");
    assert.equal(options.headers["x-goog-user-project"], "voice-test");
    assert.equal(options.headers.Authorization, "Bearer test");
    assert.deepEqual(JSON.parse(options.body), plan()[calls++].request);
    return calls === 2 ? { ok: false, status: 403 } : good;
  };
  await assert.rejects(generate({ ...config, send }), /HTTP 403/);
  assert.equal(calls, 2);
  assert.equal((await pending(folder)).length, 39);
  await assert.rejects(generate({ ...config, send: async () => ({ ok: true, json: async () => ({}) }) }), /MP3/);
  calls--;
  assert.equal((await generate({ ...config, send: async (...args) => { await send(...args); return good; } })).generated, 39);
  assert.equal((await generate({ ...config, token: () => assert.fail("cached") })).missing, 0);
  await writeFile(join(folder, plan()[0].file), "truncated");
  assert.equal((await pending(folder)).length, 1);
});
