import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";
import { bank, directory, plan } from "./pack.mjs";

// Keep Git changes small when recording new cards. Only MP3 bytes keyed by
// request hash go into these build inputs. The Worker serves individual files.
const root = fileURLToPath(new URL("./assets/", import.meta.url));
const count = 64;
const groups = Array.from({ length: count }, (_, i) => i.toString(16).padStart(2, "0") + ".json.gz");
const supplement = /^[a-z0-9]+(?:-[a-z0-9]+)*-([0-7])\.json\.gz$/;
const slot = (file, n) => parseInt(file.slice(0, 2), 16) % n;

function check(file, audio, block) {
  const extra = block.match(supplement);
  const valid = extra ? slot(file, 8) === Number(extra[1]) : groups[slot(file, count)] === block;
  if (!/^[a-f0-9]{64}\.mp3$/.test(file) || !valid ||
      audio.length < 256 || audio.length > 512000 ||
      !(audio.subarray(0, 3).toString("ascii") === "ID3" || (audio[0] === 255 && (audio[1] & 224) === 224))) {
    throw new Error("Invalid voice asset in " + block);
  }
}

export async function pack(folder = directory, dest = root, deck = bank()) {
  const prior = new Map();
  for await (const { block, clips } of readBlocks()) {
    for (const file of clips.keys()) prior.set(file, block);
  }
  const chunks = new Map(groups.map(key => [key, []]));
  for (const { file } of plan(deck)) {
    const block = prior.get(file) ?? groups[slot(file, count)];
    if (!chunks.has(block)) chunks.set(block, []);
    chunks.get(block).push(file);
  }
  await mkdir(dest, { recursive: true });
  for (const [block, names] of chunks) {
    const entries = {};
    for (const file of names.sort()) {
      const audio = await readFile(join(folder, file));
      check(file, audio, block);
      entries[file] = audio.toString("base64");
    }
    await writeFile(join(dest, block), gzipSync(JSON.stringify(entries)));
  }
}

async function* readBlocks(source = root) {
  const extras = (await readdir(source)).filter(b => supplement.test(b)).sort();
  const seen = new Set();
  for (const block of [...groups, ...extras]) {
    const bytes = await readFile(join(source, block));
    const entries = JSON.parse(gunzipSync(bytes, { maxOutputLength: 16 * 1024 * 1024 }));
    const clips = new Map();
    for (const [file, encoded] of Object.entries(entries)) {
      if (seen.has(file)) throw new Error("Duplicate voice asset in " + block);
      const audio = Buffer.from(encoded, "base64");
      check(file, audio, block);
      clips.set(file, audio);
      seen.add(file);
    }
    yield { block, clips };
  }
}

export async function readAssets(wanted, source = root) {
  const found = new Map();
  for await (const { clips } of readBlocks(source)) {
    for (const [file, bytes] of clips) if (wanted.has(file)) found.set(file, bytes);
  }
  return found;
}

export async function supplementAssets(folder, prefix, additions) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(prefix)) throw new Error("Invalid pack name");
  for (const file of additions.keys())
    if (!/^[a-f0-9]{64}\.mp3$/.test(file)) throw new Error("Invalid recording key");
  await mkdir(folder, { recursive: true });
  for (let i = 0; i < 8; i++) {
    const block = prefix + "-" + i + ".json.gz";
    const entries = {};
    for (const [file, audio] of additions) if (slot(file, 8) === i) {
      check(file, audio, block);
      entries[file] = audio.toString("base64");
    }
    if (!Object.keys(entries).length) continue;
    const data = JSON.stringify(entries);
    if (Buffer.byteLength(data) > 16 * 1024 * 1024) throw new Error("Split this recording batch");
    await writeFile(join(folder, block), gzipSync(data), { flag: "wx", mode: 0o600 });
  }
}

export async function publishVoiceAssets(dist, source = root) {
  const folder = join(dist, "audio", "leda");
  await mkdir(folder, { recursive: true });
  // Keep archived wording in the original packs. The release includes only
  // current lines. The distribution test still requires every planned clip.
  const active = new Set(plan(bank()).map(({ file }) => file));
  const files = new Set();
  for await (const { clips } of readBlocks(source)) {
    await Promise.all([...clips].map(async ([file, audio]) => {
      if (!active.has(file)) return;
      files.add(file);
      await writeFile(join(folder, file), audio, { flag: "wx" });
    }));
  }
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await pack();
}
