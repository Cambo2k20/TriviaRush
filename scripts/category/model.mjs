// Shared by the offline Studio and the command line. Only serialisable content belongs here.
export const levels = ["easy", "medium", "hard"];
export const tierTotals = cards => Object.fromEntries(levels.map(t => [t, cards.filter(c => c.difficulty === t).length]));
export const targetSize = target => levels.reduce((n, t) => n + target[t], 0);
export const standardTarget = { easy: 35, medium: 45, hard: 40 };
export const masteryLevels = [2, 3, 5, 7, 10];
export const normal = s => String(s).normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
const clean = v => typeof v === "string" && v.trim() && v === v.trim() && !/[\u0000-\u001f]/.test(v);
const dbKey = value => /^[a-z][a-z0-9_]{1,39}$/.test(value);

// Existing version-one checkpoints can be edited and played before titles are chosen.
export function checkMastery(names) {
  if (!Array.isArray(names) || names.length !== masteryLevels.length ||
      !names.every(name => clean(name) && [...name].length <= 32) ||
      new Set(names.map(normal)).size !== masteryLevels.length)
    throw Error("Choose five distinct mastery titles of 1–32 characters for levels 2, 3, 5, 7 and 10.");
}

export function validCardId(key, id) {
  if (typeof key !== "string" || !key.startsWith(id + "-")) return false;
  const number = key.slice(id.length + 1);
  return /^\d{3,}$/.test(number) && Number.isSafeInteger(Number(number)) && Number(number) < Number.MAX_SAFE_INTEGER;
}

export function categoryId(id) {
  if (typeof id !== "string" || !/^[a-z0-9]+(?:_[a-z0-9]+)*$/.test(id) ||
      id.length > 60 || /^(con|prn|aux|nul|com\d|lpt\d|constructor)$/.test(id)) throw Error("Use a lower-case snake_case ID");
  return id;
}

export function startDraft(id, label, target = standardTarget, existing) {
  return {
    version: 1, id: categoryId(id), label: existing?.label ?? label, expand: Boolean(existing),
    target: { ...target }, icon_key: existing?.icon_key ?? id, color: existing?.color ?? "#54E1BD",
    scope: "", plan: "", notes: "", replacements: [], cards: []
  };
}

export function validateDraft(d, categories) {
  if (!d || d.version !== 1 || !Array.isArray(d.cards) || typeof d.expand !== "boolean" ||
      ![d.label, d.scope, d.plan, d.notes].every(s => typeof s === "string") ||
      !d.label.trim() || d.label.trim() !== d.label || d.label.length > 80 || !Array.isArray(d.replacements) ||
      typeof d.color !== "string" || !/^#[\dA-F]{6}$/.test(d.color)) throw Error("Invalid category draft or colour");
  if (d.retired != null && (!Array.isArray(d.retired) || d.retired.some(k => !validCardId(k, d.id))))
    throw Error("Invalid retired IDs");
  if (d.masteryTitles != null && (!Array.isArray(d.masteryTitles) || d.masteryTitles.length !== masteryLevels.length ||
      !d.masteryTitles.every(s => typeof s === "string"))) throw Error("Invalid mastery title list");
  categoryId(d.id);
  categoryId(d.icon_key);
  if (!d.target || Object.keys(d.target).length !== 3 ||
      !levels.every(t => Number.isInteger(d.target[t]) && d.target[t] >= 0) ||
      targetSize(d.target) < (d.expand ? 1 : 80) || targetSize(d.target) > 2000) throw Error("Invalid difficulty targets");
  const same = categories.find(c => c.id === d.id);
  if (d.expand) {
    if (!same || same.label !== d.label || same.status === "planned") throw Error("Choose an active category to expand");
  } else if (same || categories.some(c => normal(c.label) === normal(d.label))) {
    throw Error("Category already exists. Use an expansion.");
  }
  return d;
}

// Allow unfinished fields during authoring. Reject malformed imports before replacing a saved draft.
export function checkImport(draft, categories, existingIds) {
  validateDraft(draft, categories);
  const used = new Set([...existingIds, ...(draft.retired ?? [])]);
  for (const c of draft.cards) {
    if (!validCardId(c?.id, draft.id) || used.has(c.id) || !Array.isArray(c.distractors) ||
        c.distractors.length !== 2 || !levels.includes(c.difficulty) ||
        ![c.question, c.answer, ...c.distractors, c.fact, c.subtopic, c.evidence,
          c.source?.name, c.source?.url, c.source?.verified_at].every(v => typeof v === "string"))
      throw Error("Invalid, retired or duplicate draft card");
    used.add(c.id);
  }
  return draft;
}

export function categoryProblems(category) {
  const problems = [];
  if (![category.id, category.icon_key].every(dbKey)) problems.push("Use 2–40 characters starting with a letter for the ID and icon key");
  if (!clean(category.label) || [...category.label].length < 2 || [...category.label].length > 40)
    problems.push("Use a 2–40 character category name");
  if (category.sort_order > 1000) problems.push("Category sort order exceeds 1000");
  return problems;
}

export function nextKey(id, used) {
  const prefix = categoryId(id) + "-";
  const last = Math.max(0, ...used.filter(k => k.startsWith(prefix)).map(k => Number(k.slice(prefix.length)) || 0));
  return prefix + String(last + 1).padStart(3, "0");
}

export function cardProblems(c, id) {
  if (!validCardId(c?.id, id))
    return ["Invalid permanent ID"];
  const problems = [];
  if (!levels.includes(c.difficulty)) problems.push("Choose a difficulty");
  if (!clean(c.question) || [...c.question].length < 10 || [...c.question].length > 240) problems.push("Use a 10–240 character question");
  if (!Array.isArray(c.distractors) || c.distractors.length !== 2 ||
      ![c.answer, ...c.distractors].every(x => clean(x) && [...x].length <= 120) ||
      new Set([c.answer, ...c.distractors].map(normal)).size !== 3) problems.push("Give three distinct, short answers");
  if (![c.subtopic, c.fact, c.evidence].every(clean)) problems.push("Record subtopic, tested fact and evidence");
  try {
    const url = new URL(c.source.url);
    if (!clean(c.source.name) || [...c.source.name].length < 2 || [...c.source.name].length > 120 ||
        !clean(c.source.url) || !c.source.url.startsWith("https://") || [...c.source.url].length > 500 ||
        url.protocol !== "https:" || url.username || url.password) throw Error();
  } catch { problems.push("Supply a named HTTPS source"); }
  const day = c.source?.verified_at;
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) problems.push("Check verification date");
  return problems;
}
