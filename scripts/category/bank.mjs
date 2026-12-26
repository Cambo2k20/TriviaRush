import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileBank } from "../build-question-seed-core.mjs";
import { auditBank } from "../audit-question-bank.mjs";
import { cardProblems, categoryProblems, checkMastery, levels, normal, tierTotals, validateDraft, nextKey } from "./model.mjs";

export const root = resolve(import.meta.dirname, "../..");
export const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const today = () => new Date().toISOString().slice(0, 10);

export function readBase() {
  const read = name => JSON.parse(readFileSync(resolve(root, "data", name + ".json"), "utf8"));
  const bank = read("questions");
  const pages = new Map(bank.categories.filter(c => c.status === "active")
    .map(c => [c.id, read("categories/" + c.id)]));
  return { bank, pages, revision: hash([bank, ...pages]) };
}

export function inspect(base, draft, day = today()) {
  const bank = structuredClone(base.bank);
  const { id, label, icon_key, color, target, cards } = validateDraft(draft, bank.categories);
  const pages = new Map(base.pages);
  const active = [...pages.values()].flat();
  const used = new Set(active.map(row => row[0]));
  for (const key of draft.retired ?? []) used.add(key);
  const prompts = new Map(active.map(row => [normal(row[2]), row[0]]));
  const facts = new Map(), answers = new Map(), coverage = new Map();
  const totals = tierTotals(cards);
  const errors = [], warnings = [], rows = [], deck = [];
  const complete = levels.every(t => totals[t] === target[t]) && cards.length > 0;
  const report = { revision: hash(draft), bank: base.revision, totals, target, complete, errors, warnings };
  if (!draft.scope.trim() || !draft.plan.trim()) warnings.push("Define the scope and the coverage plan");
  for (const tier of levels) if (totals[tier] > target[tier]) errors.push(tier + " target exceeded");
  let category = bank.categories.find(c => c.id === id);
  if (!category) {
    category = { id, label, color, icon_key, sort_order: Math.max(...bank.categories.map(c => c.sort_order)) + 10,
      status: "active", target: { ...target } };
    bank.categories.push(category);
    try { checkMastery(draft.masteryTitles); }
    catch (err) { warnings.push("Before preparing a release: " + err.message); }
  } else {
    for (const tier of levels) category.target[tier] += target[tier];
  }
  errors.push(...categoryProblems(category));
  const sources = Object.values(bank.sources);
  const added_on = [day, bank.verified_at, ...sources.map(s => s.added_on || "")].sort().at(-1);
  const batch_order = 1 + Math.max(0, ...sources.filter(s => s.added_on === added_on).map(s => s.batch_order ?? 0));
  for (const [index, card] of cards.entries()) {
    const problems = cardProblems(card, id);
    if (problems.length) {
      errors.push("Card " + (index + 1) + " · " + problems.join(", "));
      continue;
    }
    const { id: key, difficulty, question, answer, distractors, fact, subtopic, source } = card;
    const { name, url, verified_at } = source;
    const ref = key.replace("-", "_");
    if (used.has(key) || Object.hasOwn(bank.sources, ref)) errors.push("ID or source collision " + key);
    if (verified_at > day) errors.push(key + " has a future verification date");
    for (const [map, value, type, list] of [[prompts, question, "question", errors], [facts, fact, "fact", errors],
      [answers, answer, "correct answer", warnings]]) {
      const k = normal(value);
      if (map.has(k)) list.push(key + " repeats " + type + " from " + map.get(k));
      map.set(k, key);
    }
    used.add(key);
    const group = coverage.get(subtopic) || [];
    group.push(card);
    coverage.set(subtopic, group);
    bank.sources[ref] = { name, url, verified_at, added_on, batch_order };
    rows.push([key, difficulty, question, answer, ...distractors, ref]);
    deck.push({ ...card, category, correct: answer, choices: [answer, ...distractors] });
  }
  report.nextId = nextKey(id, [...used]);
  report.coverage = Object.fromEntries([...coverage].map(([topic, group]) => [topic, tierTotals(group)]));
  report.replacements = draft.replacements;
  pages.set(id, [...(pages.get(id) ?? []), ...rows]);
  const result = { bank, pages, category, deck, report, added_on, expand: draft.expand, masteryTitles: draft.masteryTitles };
  if (errors.length) return result;
  const audit = auditBank(bank, k => pages.get(k));
  errors.push(...audit.blockers);
  const ids = new Set(rows.map(r => r[0])), refs = new Set(rows.map(r => r[6]));
  report.manual = Object.fromEntries(Object.entries(audit.manual_review).map(([name, matches]) =>
    [name, matches.filter(m => ids.has(m.key ?? m) || refs.has(m.source_key))]));
  report.compared = audit.questions - cards.length;
  if (complete && !errors.length) {
    try {
      const prior = compileBank(base.bank, id => base.pages.get(id));
      const candidate = compileBank(bank, id => pages.get(id));
      if (!prior.rows.every((row, i) => row === candidate.rows[i])) throw Error("Existing cards would change");
      result.compiled = candidate;
      result.newRows = candidate.rows.slice(prior.rows.length);
    } catch (err) { errors.push(err.message); }
  }
  return result;
}
