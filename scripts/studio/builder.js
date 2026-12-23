// This runs in a private scope alongside the shared draft model.
if (mode === "snapshot") {
  $("builder").hidden = true;
  return;
}
const key = "triviarush.category.drafts.v1";
const entries = new Map();
let selectedId, index = 0, persistent = true;
const active = () => entries.get(selectedId);
const fields = ["draftScope", "draftPlan", "draftNotes"];
const cardFields = ["cardTier", "cardTopic", "cardQuestion", "cardAnswer", "cardAlt1", "cardAlt2",
  "cardFact", "cardEvidence", "sourceName", "sourceUrl", "sourceDay"];
const message = text => $("buildWarning").textContent = text;
const list = $("draftList"), picker = $("cardList");
const caption = c => c.id + (c.question ? " · " + c.question : " · New question");

function storeDrafts() {
  try { localStorage.setItem(key, JSON.stringify([...entries.values()])); }
  catch { persistent = false; }
  $("draftStorage").textContent = persistent
    ? "Saved in this browser. Export a private copy for validation or to resume elsewhere."
    : "Browser storage unavailable. Export a private copy before closing.";
}
function asEntry(data) {
  const draft = validateDraft(data.draft ?? data, definitions);
  const used = new Set(qs.map(q => q[6]));
  for (const c of draft.cards) {
    if (!c || typeof c.id !== "string" || !c.id.startsWith(draft.id + "-") || !/^\d{3,}$/.test(c.id.slice(draft.id.length + 1)) ||
        used.has(c.id) || !Array.isArray(c.distractors) || c.distractors.length !== 2 ||
        !levels.includes(c.difficulty) || ![c.question,c.answer,...c.distractors,c.fact,c.subtopic,c.evidence,
          c.source?.name,c.source?.url,c.source?.verified_at].every(v => typeof v === "string")) throw Error("Invalid or duplicate draft card");
    used.add(c.id);
  }
  const p = data.progress;
  const summary = [];
  if (p && p.id === draft.id && p.cards === draft.cards.length) {
    summary.push("Last imported check · " + (p.errors?.length ?? 0) + " blockers · " + (p.warnings?.length ?? 0) + " warnings");
    if (p.voice) summary.push("Leda · " + p.voice.missing + " missing of " + p.voice.unique + " recordings");
    if (p.sets) summary.push(p.sets.length + " playtest sets prepared");
    if (p.audioChecks) summary.push(p.audioChecks.longerThan12s + " over 12s · " +
      p.audioChecks.silent + " silent · " + p.audioChecks.peaks + " peak warnings");
  }
  return { draft, summary: summary.join("  •  ") };
}
function refreshStats() {
  const { draft: d, summary } = active();
  const counts = tierTotals(d.cards);
  $("buildStats").replaceChildren(...levels.map(t => {
    const cell = elem("div", "", label(t));
    const bar = elem("progress");
    bar.max = Math.max(1, d.target[t]);
    bar.value = counts[t];
    cell.append(elem("b", "", counts[t] + " / " + d.target[t]), bar);
    return cell;
  }));
  const incomplete = d.cards.filter(c => cardProblems(c, d.id).length).length;
  const errors = levels.filter(t => counts[t] > d.target[t]).map(t => label(t) + " exceeds target");
  $("buildState").textContent = [d.cards.length + " of " + targetSize(d.target) + " cards · " + incomplete +
    " incomplete · " + Math.ceil(targetSize(d.target) / 10) + " planned sets", ...errors,
    summary || "Export to check against the full bank and inventory Leda recordings."].join("\n");
  const card = d.cards[index];
  if (card) $("cardCheck").textContent = cardProblems(card, d.id).join(" · ") || "Fields complete · Confirm facts independently";
}
function showCard(i) {
  index = i;
  const d = active().draft, c = d.cards[i];
  picker.replaceChildren(...d.cards.map((card, n) => new Option(caption(card), String(n))));
  if (!c) picker.add(new Option("No questions yet", ""));
  else {
    picker.value = String(i);
    const values = [c.difficulty,c.subtopic,c.question,c.answer,...c.distractors,c.fact,c.evidence,
      c.source.name,c.source.url,c.source.verified_at];
    cardFields.forEach((field, n) => $(field).value = values[n]);
  }
  $("editCard").hidden = !c;
  refreshStats();
}
function showDraft(id) {
  selectedId = id;
  message("");
  list.replaceChildren(new Option("New category", ""));
  for (const { draft } of entries.values()) list.add(new Option(draft.label, draft.id));
  list.value = selectedId;
  $("draftStart").hidden = !!id;
  $("draftView").hidden = $("saveDraft").disabled = !id;
  if (!id) return;
  const d = active().draft;
  fields.forEach((field, i) => $(field).value = [d.scope,d.plan,d.notes][i]);
  $("planning").open = !d.cards.length;
  showCard(0);
}
function changed() {
  active().summary = "";
  storeDrafts();
  refreshStats();
}
function load(entry) {
  const { id } = entry.draft;
  if (entries.has(id) && !confirm("Replace this browser draft with the imported copy? Export any changes you need first.")) return;
  entries.set(id, entry);
  storeDrafts();
  showDraft(id);
}
$("builder").onclick = () => {
  showDraft(selectedId || entries.keys().next().value || "");
  $("workshop").showModal();
};
$("newDraft").onclick = () => showDraft("");
list.onchange = () => showDraft(list.value);
$("draftName").oninput = () => {
  $("draftId").value = normal($("draftName").value).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
};
$("createDraft").onclick = () => {
  try {
    const id = $("draftId").value.trim();
    if (entries.has(id)) throw Error("Choose the existing draft above.");
    const target = Object.fromEntries(levels.map(t => [t, $("goal" + label(t)).valueAsNumber]));
    const entry = asEntry(startDraft(id, $("draftName").value.trim(), target));
    load(entry);
    $("draftName").value = $("draftId").value = "";
  } catch (e) { message(e.message); }
};
$("loadDraft").onclick = () => $("draftFile").click();
$("draftFile").onchange = async () => {
  const file = $("draftFile").files[0];
  if (!file) return;
  try {
    if (file.size > 8000000) throw Error();
    load(asEntry(JSON.parse(await file.text())));
  } catch { message("Could not import this private draft. Check the ID, targets and card format."); }
  finally { $("draftFile").value = ""; }
};
$("saveDraft").onclick = () => {
  const d = active().draft;
  downloadFile(JSON.stringify(d, null, 2), d.id + ".trivia-draft.json", "application/json");
};
for (const field of fields) $(field).oninput = () => {
  const d = active().draft;
  [d.scope, d.plan, d.notes] = fields.map(f => $(f).value);
  changed();
};
$("newCard").onclick = () => {
  const { draft: d } = active();
  const counts = tierTotals(d.cards);
  const difficulty = levels.find(t => counts[t] < d.target[t]);
  if (!difficulty) return message("All difficulty targets are filled.");
  message("");
  const id = nextKey(d.id, [...qs.map(q => q[6]), ...d.cards.map(c => c.id), ...(d.retired || [])]);
  d.cards.push({ id, difficulty, subtopic: "", question: "", answer: "", distractors: ["", ""],
    fact: "", evidence: "", source: { name: "", url: "", verified_at: "" } });
  $("planning").open = false;
  showCard(d.cards.length - 1);
  changed();
  $("cardQuestion").focus();
};
picker.onchange = () => showCard(Number(picker.value));
for (const field of cardFields) $(field).oninput = () => {
  const c = active().draft.cards[index];
  [c.difficulty,c.subtopic,c.question,c.answer,c.distractors[0],c.distractors[1],c.fact,c.evidence,
    c.source.name,c.source.url,c.source.verified_at] = cardFields.map(f => $(f).value);
  picker.options[index].text = caption(c);
  changed();
};
$("removeCard").onclick = () => {
  const d = active().draft;
  if (!confirm("Remove " + d.cards[index].id + " from this private draft?")) return;
  (d.retired ??= []).push(d.cards[index].id);
  d.cards.splice(index, 1);
  showCard(Math.max(0, index - 1));
  changed();
};
try {
  const saved = JSON.parse(localStorage.getItem(key) || "[]");
  for (const raw of saved) {
    const entry = asEntry(raw);
    entry.summary = typeof raw.summary === "string" ? raw.summary : "";
    entries.set(entry.draft.id, entry);
  }
} catch {
  persistent = false;
  $("draftStorage").textContent = "Browser storage unavailable or outdated. Use private draft files.";
}
