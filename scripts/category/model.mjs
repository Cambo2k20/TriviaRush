// Shared by the offline Studio and the command line. Only serialisable content belongs here.
export const levels = ["easy", "medium", "hard"];
export const tierTotals = cards => Object.fromEntries(levels.map(t => [t, cards.filter(c => c.difficulty === t).length]));
export const targetSize = target => levels.reduce((n, t) => n + target[t], 0);
export const standardTarget = { easy: 35, medium: 45, hard: 40 };
export const normal = s => String(s).normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");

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
  if (d.retired && (!Array.isArray(d.retired) || d.retired.some(k => typeof k !== "string" || !k.startsWith(d.id + "-"))))
    throw Error("Invalid retired IDs");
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

export function nextKey(id, used) {
  const prefix = categoryId(id) + "-";
  const last = Math.max(0, ...used.filter(k => k.startsWith(prefix)).map(k => Number(k.slice(prefix.length)) || 0));
  return prefix + String(last + 1).padStart(3, "0");
}

export function cardProblems(c, id) {
  if (!c || typeof c.id !== "string" || !c.id.startsWith(id + "-") || !/^\d{3,}$/.test(c.id.slice(id.length + 1)))
    return ["Invalid permanent ID"];
  const problems = [];
  const clean = v => typeof v === "string" && v.trim() && v === v.trim() && !/[\u0000-\u001f]/.test(v);
  if (!levels.includes(c.difficulty)) problems.push("Choose a difficulty");
  if (!clean(c.question) || [...c.question].length < 10 || [...c.question].length > 240) problems.push("Use a 10–240 character question");
  if (!Array.isArray(c.distractors) || c.distractors.length !== 2 ||
      ![c.answer, ...c.distractors].every(x => clean(x) && x.length <= 240) ||
      new Set([c.answer, ...c.distractors].map(normal)).size !== 3) problems.push("Give three distinct, short answers");
  if (![c.subtopic, c.fact, c.evidence].every(clean)) problems.push("Record subtopic, tested fact and evidence");
  try {
    const url = new URL(c.source.url);
    if (!clean(c.source.name) || !clean(c.source.url) || url.protocol !== "https:" || url.username || url.password) throw Error();
  } catch { problems.push("Supply a named HTTPS source"); }
  const day = c.source?.verified_at;
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) problems.push("Check verification date");
  return problems;
}
