import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { fileURLToPath } from "node:url";

const ROOT = resolve(import.meta.dirname, "..");
const STOP_WORDS = new Set([
  "a", "an", "and", "as", "at", "by", "did", "do", "does", "for", "from",
  "how", "in", "is", "it", "name", "of", "on", "the", "to", "was", "what",
  "when", "where", "which", "who", "whose"
]);
const AMBIGUITY_TERMS = [
  /\bmain\b/i,
  /\bmost\b/i,
  /\bonly\b/i,
  /\bprimarily\b/i,
  /\bfirst\b/i,
  /\bcommonly\b/i,
  /\btypically\b/i,
  /\bknown as\b/i
];
const SENSITIVITY_TERMS = [
  /\bdeath|dies|died|killed|murder|suicide\b/i,
  /\breligion|god|goddess|deity|sacred\b/i,
  /\bwar|battle|invasion|conquest\b/i,
  /\brace|ethnic|nationality|gender|sexual\b/i
];
const OVERLAP_RULES = [
  { category: "game_of_thrones", pattern: /game of thrones|westeros|targaryen|stark|lannister/i },
  { category: "harry_potter", pattern: /harry potter|hogwarts|dumbledore|voldemort/i },
  { category: "star_wars", pattern: /\b(?:star wars|skywalker|darth vader|jedi|death star)\b/i },
  { category: "marvel_cinematic_universe", pattern: /marvel cinematic|iron man|tony stark|avengers|thanos/i },
  { category: "family_guy", pattern: /\b(?:family guy|quahog|stewie griffin|peter griffin)\b/i },
  { category: "mythology", pattern: /mythology|mythological|zeus|odin|\bra\b|\bthor\b/i }
];
// Every active non-specialist category is in scope, including future additions.
// Keep specialist-to-specialist references out of the broad-category review.
const SPECIALISTS = new Set(OVERLAP_RULES.map(rule => rule.category));

function normalise(value) {
  return String(value)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(value) {
  return new Set(normalise(value).split(" ").filter((token) => token && !STOP_WORDS.has(token)));
}

function jaccard(left, right) {
  const intersection = [...left].filter((token) => right.has(token)).length;
  const union = new Set([...left, ...right]).size;
  return union === 0 ? 0 : intersection / union;
}

function md5(value) {
  return createHash("md5").update(value).digest("hex");
}

function isBroadSource(url) {
  const parsed = new URL(url);
  return parsed.pathname === "/" || parsed.pathname === "";
}

export function auditBank(manifest, load) {
  const active = manifest.categories.filter(c => !c.status || c.status === "active");
  const general = new Set(active.map(c => c.id).filter(id => !SPECIALISTS.has(id)));
  const questions = active.flatMap((category) => {
    const records = load(category.id);
    return records.map((record) => ({
      key: record[0],
      category: category.id,
      difficulty: record[1],
      question: record[2],
      answer: record[3],
      distractors: [record[4], record[5]],
      sourceKey: record[6],
      questionTokens: tokens(record[2]),
      promptKey: normalise(record[2]),
      answerKey: normalise(record[3])
    }));
  });

  const keyHashResults = {};
  for (const [category, expectedHash] of Object.entries(manifest.frozen_key_hashes || {})) {
    // The frozen hashes cover the original underscore IDs, even after a category grows.
    const keys = questions
      .filter((question) => question.category === category && /_\d{3}$/.test(question.key))
      .map((question) => question.key)
      .sort();
    const actualHash = md5(keys.join(","));
    keyHashResults[category] = {
      count: keys.length,
      expected: expectedHash,
      actual: actualHash,
      matches: actualHash === expectedHash
    };
  }

  const semanticDuplicates = [];
  const inversePairs = [];
  const repeatedFacts = [];
  for (let leftIndex = 0; leftIndex < questions.length; leftIndex += 1) {
    const left = questions[leftIndex];
    for (let rightIndex = leftIndex + 1; rightIndex < questions.length; rightIndex += 1) {
      const right = questions[rightIndex];
      const sameAnswer = left.answerKey === right.answerKey;
      const similarity = sameAnswer ? jaccard(left.questionTokens, right.questionTokens) : 0;
      if (sameAnswer && similarity >= 0.7) {
        semanticDuplicates.push({ left: left.key, right: right.key, similarity });
      }

      if (sameAnswer && similarity >= 0.25 && similarity < 0.7) {
        const shared = [...left.questionTokens].filter(t => t.length >= 3 && right.questionTokens.has(t));
        if (shared.length >= 2) repeatedFacts.push({ left:left.key, right:right.key, shared });
      }

      const leftAnswer = left.answerKey;
      const rightAnswer = right.answerKey;
      const leftPrompt = left.promptKey;
      const rightPrompt = right.promptKey;
      if (
        leftAnswer.length >= 4 &&
        rightAnswer.length >= 4 &&
        (` ${rightPrompt} `).includes(` ${leftAnswer} `) &&
        (` ${leftPrompt} `).includes(` ${rightAnswer} `)
      ) {
        inversePairs.push({ left: left.key, right: right.key });
      }
    }
  }

  const ambiguityFlags = questions
    .filter((question) => AMBIGUITY_TERMS.some((pattern) => pattern.test(question.question)))
    .map((question) => question.key);
  const sensitivityFlags = questions
    .filter((question) => SENSITIVITY_TERMS.some((pattern) => pattern.test(question.question)))
    .map((question) => question.key);
  const taxonomyOverlap = questions.flatMap((question) =>
    general.has(question.category) ? OVERLAP_RULES
      .filter((rule) => rule.category !== question.category && rule.pattern.test(question.question))
      .map((rule) => ({ key: question.key, current: question.category, candidate: rule.category }))
      : []
  );
  const broadSources = Object.entries(manifest.sources)
    .filter(([, source]) => isBroadSource(source.url))
    .map(([sourceKey, source]) => ({ source_key: sourceKey, url: source.url }));

  // These are leads for editors, never reasons to delete a valid question.
  const answerLength = [];
  const sourceReview = [];
  for (const q of questions) {
    const lengths = [q.answer, ...q.distractors].map(a => Array.from(a.trim()).length);
    const [longest, next] = [...lengths].sort((a,b) => b-a);
    if (longest >= next*1.5 && longest-next >= 5) {
      answerLength.push({ key:q.key, lengths, correct_longest:lengths[0]===longest });
    }
    const url = manifest.sources[q.sourceKey]?.url;
    if (!url || isBroadSource(url) || /\/ioc\/olympic-symbol\/?$/.test(new URL(url).pathname)) {
      sourceReview.push({ key:q.key, reason:!url?"missing":isBroadSource(url)?"homepage":"symbol page" });
    }
  }

  // Include written numbers and common units, so "Eleven" and "12 yards"
  // are audited just like a year. Ignore model numbers and addresses.
  const units = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
  const tens = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
  function numericValue(text) {
    const s = text.toLowerCase().replaceAll(",", "").replace(/^(?:about|apollo|law|platform) /, "");
    if (units.includes(s)) return units.indexOf(s);
    if (s === "one hundred") return 100;
    const [ten, one = "zero"] = s.split("-");
    if (tens.includes(ten) && units.includes(one)) return tens.indexOf(ten) * 10 + units.indexOf(one);
    const n = s.match(/^(-?\d+(?:\.\d+)?)(?:st|nd|rd|th)?(?:–\d+)?(?:\s+(?:century|yards|inches|metres|kilometres|miles|km\/s|bits|seconds|months|cm)|°c)?$/);
    if (n) return Number(n[1]);
    const feet = s.match(/^(\d+) feet(?: (\d+) inches)?$/);
    if (feet) return Number(feet[1]) * 12 + Number(feet[2] || 0);
    return NaN;
  }
  const positions = [0, 0, 0];
  const clues = [];
  const qualifier = /\b(?:only|alone|directly)\b/i;
  for (const q of questions) {
    const values = [q.answer, ...q.distractors].map(numericValue);
    if (values.every(Number.isFinite) && new Set(values).size === 3) {
      positions[values.filter(n => n < values[0]).length]++;
    }
    if (!qualifier.test(q.answer) && q.distractors.some(answer => qualifier.test(answer))) {
      clues.push(q.key + " has a giveaway qualifier in a wrong choice");
    }
    const answer = normalise(q.answer);
    if (answer.length >= 3 && (" " + normalise(q.question) + " ").includes(" " + answer + " ")) {
      clues.push(q.key + " contains its own answer");
    }
  }
  const numericTotal = positions.reduce((sum, n) => sum + n, 0);
  if (numericTotal && Math.max(...positions) > 0.45 * numericTotal) {
    clues.push("More than 45% of numeric answers occupy the same rank by value");
  }

  const blockers = [
    ...clues,
    ...Object.entries(keyHashResults)
      .filter(([, result]) => !result.matches)
      .map(([category]) => `Frozen key hash changed for ${category}`),
    ...semanticDuplicates.map((pair) => `Semantic duplicate candidate: ${pair.left}/${pair.right}`),
    ...inversePairs.map((pair) => `Inverse fact pair: ${pair.left}/${pair.right}`)
  ];

  return {
    questions: questions.length,
    categories: active.length,
    broad_categories: [...general],
    frozen_key_hashes: keyHashResults,
    numeric_answer_ranks: { lowest: positions[0], middle: positions[1], highest: positions[2] },
    blockers,
    manual_review: {
      ambiguity_flags: ambiguityFlags,
      sensitivity_flags: sensitivityFlags,
      taxonomy_overlap: taxonomyOverlap,
      broad_sources: broadSources,
      source_review: sourceReview,
      repeated_facts: repeatedFacts,
      answer_length: answerLength
    }
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const read = name => JSON.parse(readFileSync(resolve(ROOT, "data", name + ".json"), "utf8"));
  const report = auditBank(read("questions"), id => read("categories/" + id));
  const serializedReport = JSON.stringify(report, null, 2) + "\n";
  const outputArgIndex = process.argv.indexOf("--output");
  if (outputArgIndex !== -1) {
    const outputPath = process.argv[outputArgIndex + 1];
    if (!outputPath) {
      throw new Error("--output requires a file path");
    }
    writeFileSync(resolve(outputPath), serializedReport, "utf8");
  }

  console.log(serializedReport.trimEnd());
  if (report.blockers.length > 0) {
    process.exitCode = 1;
  }
}
