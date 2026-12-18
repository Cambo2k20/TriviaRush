import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bank, directory, plan, recording } from "./pack.mjs";
import { fingerprint } from "./bank.mjs";

// Keep the catalogue private. Only include clips used by this snapshot.
// Never serialise the source row order, grading, billing data or credentials.
export async function catalogue(folder = directory, deck = bank()) {
  const phrases = plan(deck);
  const clips = {};
  for (const { file, request } of phrases) {
    const data = await readFile(join(folder, file));
    if (data.length < 256 || !(data.subarray(0, 3).toString("ascii") === "ID3" ||
        (data[0] === 255 && (data[1] & 224) === 224))) throw new Error("Invalid MP3 " + file);
    clips[file] = { text: request.input.text, bytes: data.length,
      sha256: createHash("sha256").update(data).digest("hex") };
  }
  const cards = deck.map(({ id, category, question, choices }) => ({
    id, category, question: recording(question).file,
    choices: choices.map(choice => recording(choice).file).sort()
  }));
  if (!cards.length || new Set(cards.map(c => c.id)).size !== cards.length) throw new Error("Invalid card IDs");
  return { version: 1, voice: phrases[0].request.voice.name, fingerprint: fingerprint(phrases), cards, clips };
}

export async function writeCatalogue(folder = directory, deck = bank()) {
  const data = await catalogue(folder, deck);
  const template = await readFile(new URL("./listen.html", import.meta.url), "utf8");
  const json = JSON.stringify(data);
  await writeFile(join(folder, "catalogue.json"), json + "\n");
  await writeFile(join(folder, "Listen.html"), template.replace("/*CATALOGUE*/", () => json.replaceAll("<", "\\u003c")));
  return { voice: data.voice, cards: data.cards.length, clips: Object.keys(data.clips).length,
    choices: data.cards.reduce((n, c) => n + c.choices.length, 0), fingerprint: data.fingerprint };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = process.argv.slice(2).find(v => v.startsWith("--folder="))?.slice(9);
  console.log(JSON.stringify(await writeCatalogue(folder)));
}
