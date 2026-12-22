import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const directory = fileURLToPath(new URL("../../artifacts/solo-voice/", import.meta.url));
const load = name => JSON.parse(readFileSync(new URL("../../data/" + name + ".json", import.meta.url)));
const { categories } = load("questions");

// Inventory and synthesis include every card. Playback bundles contain the recorded categories.
export function bank({ recordedOnly = false } = {}) {
  const active = categories.filter(c => c.status === "active" && (!recordedOnly || c.voice !== "browser"));
  return active.flatMap(category =>
    load("categories/" + category.id).map(([id, , question, ...row]) => {
      const choices = row.slice(0, 3);
      if (choices.length !== 3 || new Set(choices).size !== 3 ||
          ![question, ...choices].every(s => typeof s === "string" && s.trim() && Buffer.byteLength(s) <= 5000)) {
        throw new Error("Invalid voice card " + id);
      }
      return { id, category: category.label, question, choices };
    })
  );
}

// Existing cards only. Include the demo, number strings, names and multi-word options.
const ids = [
  "mythology-102", "sport-002", "history-024", "entertainment-038", "gaming-059",
  "nature_animals-045", "food_drink-065", "geography-059", "art_literature-032", "science-082"
];

export const cards = ids.map(id => {
  const category = categories.find(c => id.startsWith(c.id + "-") && c.status === "active");
  const row = load("categories/" + category.id).find(row => row[0] === id);
  if (!row || new Set(row.slice(3, 6)).size !== 3) throw new Error("Invalid voice trial card " + id);
  const [, difficulty, question, correct, other, last] = row;
  return { id, category, difficulty, question, correct, choices: [correct, other, last] };
});

// Interleave the tiers across ten sets. Each card appears once, with two hard finishes.
export function starWarsPacks() {
  const category = categories.find(c => c.id === "star_wars");
  const packs = Array.from({ length: 10 }, () => []);
  const rows = load("categories/star_wars");
  rows.slice(0, 100).forEach(([id, difficulty, question, correct, other, last], i) => {
    packs[i % packs.length].push({ id, category, difficulty, question, correct, choices: [correct, other, last] });
  });
  return packs;
}

export function recording(text) {
  const request = {
    input: { text },
    voice: { languageCode: "en-GB", name: "en-GB-Chirp3-HD-Leda" },
    audioConfig: { audioEncoding: "MP3" }
  };
  const hash = createHash("sha256").update(JSON.stringify(request)).digest("hex");
  return { file: hash + ".mp3", request };
}

// No role, position or correctness information in the file names or generation order.
export function plan(deck = cards) {
  const phrases = new Set(deck.flatMap(card => [card.question, ...card.choices]));
  return [...phrases].sort().map(recording);
}
