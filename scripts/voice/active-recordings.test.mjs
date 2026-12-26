import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import { publishVoiceAssets, readAssets, supplementAssets } from "./assets.mjs";
import { bank, plan, recording } from "./pack.mjs";

test("build includes shared lines and keeps superseded wording in the source pack", async t => {
  const prior = JSON.parse(await readFile(new URL("../r5e-prior-questions.json", import.meta.url), "utf8"));
  const active = new Set(plan(bank()).map(clip => clip.file));
  const oldLines = prior.flatMap(row => [row[3], ...row[4]]).map(text => recording(text).file);
  const shared = oldLines.find(file => active.has(file));
  const archived = oldLines.find(file => !active.has(file));
  assert.ok(shared && archived);

  const wanted = new Set([shared, archived]);
  const originals = await readAssets(wanted);
  assert.equal(originals.size, 2);
  const directory = await mkdtemp(join(tmpdir(), "r5e-voice-selection-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const target = join(directory, "test-dist");
  // Exercise both the original block format and an append-only supplement.
  const index = parseInt(shared.slice(0, 2), 16) % 64;
  for (let i = 0; i < 64; i++) {
    const block = i === index ? { [shared]: originals.get(shared).toString("base64") } : {};
    await writeFile(join(directory, i.toString(16).padStart(2, "0") + ".json.gz"), gzipSync(JSON.stringify(block)));
  }
  await supplementAssets(directory, "pre-review", new Map([[archived, originals.get(archived)]]));
  const files = await publishVoiceAssets(target, directory);
  assert.deepEqual([...files], [shared]);
  const output = join(target, "audio", "leda");
  assert.deepEqual(await readdir(output), [shared]);
  assert.deepEqual(await readFile(join(output, shared)), originals.get(shared));
  assert.deepEqual(await readAssets(wanted, directory), originals);
});
