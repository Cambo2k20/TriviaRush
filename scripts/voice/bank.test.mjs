import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { bank, plan, recording } from "./pack.mjs";
import { fingerprint, recordBank } from "./bank.mjs";

const good = { ok: true, json: async () => ({ audioContent: Buffer.from("ID3" + "a".repeat(300)).toString("base64") }) };
async function setup(t, clips) {
  const folder = await mkdtemp(join(tmpdir(), "voice-test-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return { folder, clips, project: "voice-test", confirm: fingerprint(clips),
    token: () => "mock", pause: async () => {}, send: async () => good };
}

test("active cards yield a unique offline plan including the full trial", async t => {
  const cards = bank(), clips = plan(cards);
  assert.equal(new Set(cards.map(c => c.id)).size, cards.length);
  assert.ok(cards.length >= 1500);
  const names = new Set(clips.map(c => c.file));
  assert.equal(names.size, clips.length);
  for (const trial of plan()) assert.ok(names.has(trial.file));
  const config = await setup(t, clips);
  const dry = await recordBank({ ...config, confirm: undefined, token: () => assert.fail("No auth") });
  assert.equal(dry.missing, clips.length);
  assert.equal(dry.attempts, 0);
  assert.equal(dry.pendingMicroUSD, clips.reduce((v,c) => v + Buffer.byteLength(c.request.input.text)*30, 0));
});

test("charge retries in advance, including UTF-8, and skip complete files on restart", async t => {
  const cfg = await setup(t, [recording("é"), recording("A")]);
  let calls = 0;
  const result = await recordBank({ ...cfg, send: async () => ++calls === 1 ? { ok:false, status:503 } : good });
  assert.equal(result.generated, 2);
  assert.equal(result.attempts, 3);
  assert.equal(result.reservedMicroUSD, 150);
  const next = await recordBank({ ...cfg, token: () => assert.fail("Cached") });
  assert.equal(next.missing, 0);
  assert.equal(next.reservedMicroUSD, 150);
});

test("never exceed the budget on a retry or restart", async t => {
  const clip = recording("A".repeat(1000));
  const cfg = await setup(t, [clip]);
  const history = Array.from({ length: 132 }, (_, i) => [clip.file, 30000, (i+1)*30000].join("\t") + "\n");
  await writeFile(join(cfg.folder, "attempts.tsv"), history.join(""));
  let calls = 0;
  const send = async () => { calls++; return { ok:false, status:429 }; };
  await assert.rejects(recordBank({ ...cfg, send }), /limit/);
  await assert.rejects(recordBank({ ...cfg, send }), /limit/);
  assert.equal(calls, 1);
});

test("reject a mismatched snapshot, corrupt spending record or concurrent writer before auth", async t => {
  const cfg = await setup(t, [recording("Example")]);
  cfg.token = () => assert.fail("No auth");
  await assert.rejects(recordBank({ ...cfg, confirm: "changed" }), /fingerprint/);
  await writeFile(join(cfg.folder, "attempts.tsv"), "truncated");
  await assert.rejects(recordBank(cfg), /Incomplete/);
  await writeFile(join(cfg.folder, "recording.lock"), "");
  await assert.rejects(recordBank(cfg), /EEXIST/);
});

test("a category cap checks bytes before auth and still counts failed calls on restart", async t => {
  const cfg = await setup(t, [recording("A".repeat(100))]);
  let calls = 0;
  const send = async () => { calls++; return { ok:false, status:503 }; };
  const noAuth = () => assert.fail("No auth");
  await assert.rejects(recordBank({ ...cfg, token:noAuth, maxMicroUSD:2999 }), /limit/);
  await assert.rejects(recordBank({ ...cfg, send, maxMicroUSD:4000 }), /limit/);
  await assert.rejects(recordBank({ ...cfg, send, token:noAuth, maxMicroUSD:4000 }), /limit/);
  assert.equal(calls, 1);
});

test("a partial or damaged clip is preserved for recovery before any recording request", async t => {
  const clip = recording("Sample");
  for (const suffix of [".part", ""]) {
    const cfg = await setup(t, [clip]);
    const path = join(cfg.folder, clip.file + suffix);
    await writeFile(path, "interrupted");
    await assert.rejects(recordBank({ ...cfg, token:() => assert.fail("No auth") }), /incomplete recording/);
    assert.equal((await recordBank({ ...cfg, confirm:undefined })).attempts,0);
    assert.equal(await readFile(path,"utf8"), "interrupted");
  }
});
