import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const directory = fileURLToPath(new URL("../../artifacts/solo-voice/", import.meta.url));
const load = name => JSON.parse(readFileSync(new URL("../../data/" + name + ".json", import.meta.url)));
const { categories } = load("questions");

export function bank() {
  const active = categories.filter(c => c.status === "active");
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

// Preserve the original ten-set demo links. New previews use the whole category.
export function categoryDeck(id) {
  const category = categories.find(c => c.id === id && c.status === "active");
  if (!category) throw new Error("Unknown active category");
  const { sources, verified_at } = load("questions");
  return load("categories/" + id).map(([key, difficulty, question, correct, a, b, source]) => ({
    id: key, category, difficulty, question, correct, choices: [correct, a, b],
    source: { ...sources[source], verified_at: sources[source].verified_at ?? sources[source].added_on ?? verified_at }
  }));
}

export function deal(deck) {
  const tiers = ["easy", "medium", "hard"].map(tier => deck.filter(c => c.difficulty === tier));
  if (tiers.flat().length !== deck.length) throw new Error("Unknown difficulty");
  const sets = Array.from({ length: Math.ceil(deck.length / 10) }, () => []);
  const regular = tiers.map(t => t.length).join() === "35,45,40";
  for (const [i, set] of sets.entries()) {
    const size = Math.min(10, deck.length - i * 10);
    const topics = new Map();
    const counts = regular ? (i === 11 ? [2, 4, 4] : i % 3 === 2 ? [3, 3, 4] : [3, 4, 3])
      : tiers.map(t => t.length * size / (deck.length - i * 10));
    const slots = counts.map(Math.floor);
    while (slots.reduce((a,b) => a + b, 0) < size) {
      const gaps = counts.map((n,j) => n - slots[j]);
      slots[gaps.indexOf(Math.max(...gaps))]++;
    }
    tiers.forEach((pool, j) => {
      const score = c => topics.get(c.subtopic) || 0;
      for (let n = 0; n < slots[j]; n++) {
        const pick = pool.reduce((a,b) => score(a) <= score(b) ? a : b);
        topics.set(pick.subtopic, score(pick) + 1);
        set.push(pool.splice(pool.indexOf(pick), 1)[0]);
      }
    });
  }
  return sets;
}

export function starWarsPacks() {
  const packs = Array.from({ length: 10 }, () => []);
  categoryDeck("star_wars").slice(0, 100).forEach((card, i) => packs[i % 10].push(card));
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
