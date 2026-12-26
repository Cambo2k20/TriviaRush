// This runs in a private scope alongside the shared draft model.
if (mode === "snapshot") {
  $("builder").hidden = true;
  return;
}
const key = "triviarush.category.drafts.v1";
const entries = new Map();
let selectedId, index = 0, persistent = true, stored;
const active = () => entries.get(selectedId);
const fields = ["draftScope", "draftPlan", "draftNotes"];
const cardFields = ["cardTier", "cardTopic", "cardQuestion", "cardAnswer", "cardAlt1", "cardAlt2",
  "cardFact", "cardEvidence", "sourceName", "sourceUrl", "sourceDay"];
const message = text => $("buildWarning").textContent = text;
const list = $("draftList"), picker = $("cardList");
const caption = c => c.id + (c.question ? " · " + c.question : " · New question");

function sessionOnly(reason) {
  persistent = false;
  $("draftStorage").textContent = reason + " Edits are in memory only. Export a private copy before closing.";
}
function storeDrafts() {
  if (!persistent) return;
  try {
    if (localStorage.getItem(key) !== stored) return sessionOnly("Saved drafts changed in another window.");
    const json = JSON.stringify([...entries.values()]);
    localStorage.setItem(key, json);
    stored = json;
    $("draftStorage").textContent = "Saved in this browser. Export a private copy for validation or to resume elsewhere.";
  } catch { sessionOnly("Browser storage unavailable."); }
}
function asEntry(data) {
  const draft = checkImport(data.draft ?? data, definitions, qs.map(q => q[6]));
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
  if (!d.expand) {
    try { checkMastery(d.masteryTitles); $("masteryCheck").textContent = "Five titles ready for review"; }
    catch (err) { $("masteryCheck").textContent = err.message; }
  }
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
  for (const { draft } of entries.values()) list.add(new Option(draft.label + (draft.expand ? " · Expansion" : ""), draft.id));
  list.value = selectedId;
  $("draftStart").hidden = !!id;
  $("draftView").hidden = $("saveDraft").disabled = !id;
  if (!id) return;
  const d = active().draft;
  fields.forEach((field, i) => $(field).value = [d.scope,d.plan,d.notes][i]);
  $("masteryPlan").hidden = d.expand;
  $("masteryPlan").open = false;
  titleFields.forEach((input, i) => { input.value = d.masteryTitles?.[i] ?? ""; });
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
  if (entries.has(id)) {
    if (!confirm("Download a private backup of the existing draft and replace it with this import?")) return;
    exportDraft(entries.get(id).draft);
  }
  entries.set(id, entry);
  storeDrafts();
  showDraft(id);
}
const titleFields = masteryLevels.map(level => {
  const row = elem("label", "", "Level " + level);
  const input = elem("input");
  input.maxLength = 32;
  input.oninput = () => {
    active().draft.masteryTitles = titleFields.map(el => el.value);
    changed();
  };
  row.append(input);
  $("masteryFields").append(row);
  return input;
});
$("draftType").onchange = () => {
  const expand = Boolean($("draftType").value);
  $("draftIdentity").hidden = expand;
  $("goalHint").textContent = expand ? "Count new questions only. Existing cards and titles stay unchanged."
    : "Aim for 120 questions across six batches of 20.";
  levels.forEach(t => { $("goal" + label(t)).value = expand ? (t === "hard" ? 20 : 0) : standardTarget[t]; });
};
$("builder").onclick = () => {
  $("draftType").replaceChildren(new Option("New category", ""),
    ...definitions.filter(c => c.status === "active").map(c => new Option("Expand " + c.label, c.id)));
  $("draftType").onchange();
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
    const existing = definitions.find(c => c.id === $("draftType").value);
    const id = existing?.id ?? $("draftId").value.trim();
    if (entries.has(id)) throw Error("Choose the existing draft above.");
    const target = Object.fromEntries(levels.map(t => [t, $("goal" + label(t)).valueAsNumber]));
    const entry = asEntry(startDraft(id, $("draftName").value.trim(), target, existing));
    const problems = categoryProblems(entry.draft);
    if (problems.length) throw Error(problems.join(" · "));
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
function exportDraft(d) {
  downloadFile(JSON.stringify(d, null, 2), d.id + ".trivia-draft.json", "application/json");
}
$("saveDraft").onclick = () => exportDraft(active().draft);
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
  stored = localStorage.getItem(key);
  const saved = JSON.parse(stored ?? "[]");
  if (!Array.isArray(saved)) throw Error();
  for (const raw of saved) {
    try {
      const entry = asEntry(raw);
      if (entries.has(entry.draft.id)) throw Error();
      entry.summary = typeof raw.summary === "string" ? raw.summary : "";
      entries.set(entry.draft.id, entry);
    } catch { sessionOnly("Some saved drafts need review. Original storage preserved."); }
  }
} catch {
  sessionOnly("Saved drafts could not be read.");
}
