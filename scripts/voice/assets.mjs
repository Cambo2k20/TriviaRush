import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";
import { bank, directory, plan } from "./pack.mjs";

// Keep Git changes small when recording new cards. Only MP3 bytes keyed by
// request hash go into these build inputs. The Worker serves individual files.
const root = fileURLToPath(new URL("./assets/", import.meta.url));
const count = 64;
const groups = Array.from({ length: count }, (_, i) => i.toString(16).padStart(2, "0") + ".json.gz");
const group = file => groups[parseInt(file.slice(0, 2), 16) % count];

function check(file, audio, block) {
  if (!/^[a-f0-9]{64}\.mp3$/.test(file) || group(file) !== block ||
      audio.length < 256 || audio.length > 512000 ||
      !(audio.subarray(0, 3).toString("ascii") === "ID3" || (audio[0] === 255 && (audio[1] & 224) === 224))) {
    throw new Error("Invalid voice asset in " + block);
  }
}

export async function pack(folder = directory, dest = root, deck = bank({ recordedOnly: true })) {
  const chunks = new Map(groups.map(key => [key, []]));
  for (const { file } of plan(deck)) chunks.get(group(file)).push(file);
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

export async function publishVoiceAssets(dist, source = root) {
  const folder = join(dist, "audio", "leda");
  await mkdir(folder, { recursive: true });
  const files = new Set();
  for (const block of groups) {
    const compressed = await readFile(join(source, block));
    const entries = JSON.parse(gunzipSync(compressed, { maxOutputLength: 16 * 1024 * 1024 }));
    await Promise.all(Object.entries(entries).map(async ([file, value]) => {
      const audio = Buffer.from(value, "base64");
      check(file, audio, block);
      files.add(file);
      await writeFile(join(folder, file), audio, { flag: "wx" });
    }));
  }
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await pack();
}
