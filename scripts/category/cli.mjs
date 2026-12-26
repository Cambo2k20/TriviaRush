import { draftHome, localPath, retain, withWriter, write } from "./storage.mjs";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { categoryDeck, deal } from "../voice/pack.mjs";
import { categoryId, nextKey, startDraft, tierTotals, checkImport, levels } from "./model.mjs";
import { readBase, inspect, hash } from "./bank.mjs";
import { inventory, timings } from "./voice.mjs";
import { answers, quiz } from "./preview.mjs";
import { prepare } from "./release.mjs";

const options = Object.fromEntries(["label", "target", "file", "confirm", "cap", "project", "replace"]
  .map(k => [k, { type: "string" }]));
for (const k of ["expand", "audio", "bank"]) options[k] = { type: "boolean" };
const { values: opts, positionals } = parseArgs({ options, allowPositionals: true });
const read = path => JSON.parse(readFileSync(path, "utf8"));
const json = value => JSON.stringify(value, null, 2) + "\n";
const print = value => console.log(json(value).trimEnd());

async function main([action = "status", id, ...rest]) {
  if (rest.length || !["init","import","status","check","preview","inventory","voice","prepare"].includes(action))
    throw Error("See docs/category-builder.md for Category Builder commands");
  if (opts.bank && !["preview", "inventory", "status", "check"].includes(action))
    throw Error("Use --bank only for repository checks, inventory and previews");
  const home = draftHome();
  const base = readBase();
  if (action === "status" && !id) {
    const drafts = [];
    if (existsSync(home)) for (const dir of readdirSync(home, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      try {
        const folder = join(home, dir.name);
        const file = localPath(folder, "draft.json");
        if (!existsSync(file)) {
          if (existsSync(join(folder, dir.name + ".trivia-draft.json")) || existsSync(join(folder, "progress.json")))
            drafts.push({ folder: dir.name, error: "Checkpoint found without draft. Review before importing." });
          continue;
        }
        const draft = read(file);
        drafts.push({ id: draft.id, cards: draft.cards.length, target: draft.target, revision: hash(draft) });
      } catch { drafts.push({ folder: dir.name, error: "Unreadable draft" }); }
    }
    return print({ home, drafts, active: [...base.pages.keys()] });
  }
  categoryId(id);
  const dir = localPath(home, id);
  const run = () => processCategory(action, id, dir, base);
  return action === "status" ? run() : withWriter(dir, run);
}

async function processCategory(action, id, dir, base) {
  const path = localPath(dir, "draft.json");
  const checkpoint = localPath(dir, id + ".trivia-draft.json");
  const existing = base.bank.categories.find(c => c.id === id);
  const active = base.pages.has(id);
  if (action === "init" || action === "import") {
    if (opts.expand && !active) throw Error("Unknown active category");
    const target = opts.target?.split(",").map(Number);
    if (target && target.length !== 3) throw Error("Supply easy,medium,hard counts");
    const input = action === "import" ? read(resolve(opts.file)) : null;
    const draft = action === "import" ? input?.draft ?? input : startDraft(id, opts.label,
      target && Object.fromEntries(levels.map((t, i) => [t, target[i]])), opts.expand && existing || undefined);
    if (draft?.id !== id) throw Error("Wrong category ID");
    checkImport(draft, base.bank.categories, [...base.pages.values()].flat().map(row => row[0]));
    if (action === "init" && !existsSync(path) && (existsSync(checkpoint) || existsSync(join(dir, "progress.json"))))
      throw Error("Existing checkpoint found. Review and import the previous draft first.");
    if (existsSync(path)) {
      const old = read(path);
      if (action !== "import" || hash(old) !== opts.replace) throw Error("Draft already exists. Review status before replacing.");
      retain(path);
      write(path, json(draft));
    } else writeFileSync(path, json(draft), { flag: "wx", mode: 0o600 });
  }
  const local = existsSync(path) && !opts.bank;
  if (!local && !active) throw Error("Unknown category. Start a private draft with init.");
  if (!local && ["voice","prepare"].includes(action)) throw Error("Use a reviewed private draft");
  const folder = local ? dir : localPath(dir, "published");
  if (action !== "status") mkdirSync(folder, { recursive: true, mode: 0o700 });
  const draft = local ? read(path) : undefined;
  if (draft && draft.id !== id) throw Error("Wrong draft for this directory");
  const candidate = local ? inspect(base, draft) : null;
  const deck = local ? candidate.deck : categoryDeck(id);
  const label = local ? draft.label : existing.label;
  const report = candidate?.report ?? { bank: base.revision, revision: base.revision, totals: tierTotals(deck),
    target: existing.target, complete: true, errors: [], warnings: [] };
  const summary = { id, label, folder, revision: report.revision, scope: local ? "draft" : "repository",
    cards: draft?.cards.length ?? deck.length, totals: report.totals, target: report.target,
    nextId: report.nextId ?? nextKey(id, deck.map(c => c.id)), complete: report.complete,
    errors: report.errors, warnings: report.warnings };
  const progress = localPath(folder, "progress.json");
  if (existsSync(progress)) {
    const last = read(progress);
    if (last.revision === report.revision && last.bank === base.revision) {
      for (const key of ["voice", "sets", "release", "audioChecks"]) if (last[key] != null) summary[key] = last[key];
    }
  }
  if (action === "status") return print(summary);
  const save = () => {
    if (local && hash(read(path)) !== report.revision) throw Error("Draft changed. Run again.");
    const state = { ...summary, bank: base.revision, updated: new Date().toISOString() };
    if (local && existsSync(checkpoint)) {
      const old = read(checkpoint);
      if (!old.draft || hash(old.draft) !== report.revision || old.progress?.bank !== base.revision)
        retain(checkpoint, ".trivia-draft.json");
    }
    write(join(folder, "validation.json"), json(report));
    write(progress, json(state));
    if (draft) write(checkpoint, json({ draft, progress: state, report }));
  };
  save();
  if (report.errors.length) {
    print(summary);
    process.exitCode = 1;
    return;
  }
  if (["init","import","check"].includes(action)) return print(summary);
  if (!deck.length) throw Error("Add at least one card first");
  if (["voice","prepare"].includes(action) && (!candidate.compiled || !draft.scope.trim() || !draft.plan.trim()))
    throw Error("Complete the category, its scope and its coverage plan first.");
  let voice;
  if (["inventory","voice","prepare"].includes(action) || opts.audio) {
    voice = await inventory(folder, deck, action === "voice" ? opts : undefined);
    summary.voice = voice.summary;
    write(join(folder, "inventory.json"), json({ ...voice.summary, requests: voice.missing }));
    save();
    if (opts.audio && voice.summary.missing) throw Error("Missing recordings. See inventory.json or preview without --audio.");
    if (opts.audio) {
      const timing = await timings(deck, voice.audio);
      summary.audioChecks = {
        review: timing.review.length,
        longerThan12s: timing.cards.filter(c => c.littleTime).length,
        silent: timing.cards.filter(c => c.silent).length,
        peaks: timing.cards.filter(c => c.hot).length
      };
      write(join(folder, "timing.json"), json(timing));
      save();
    }
  }
  if (action === "preview") {
    summary.sets = deal(deck).map(set => set.length);
    write(join(folder, opts.audio ? "Leda.html" : "Playtest.html"), quiz(label, deck, opts.audio ? voice.audio : undefined));
    write(join(folder, "Answers.html"), answers(label, deck, report));
  }
  if (action === "prepare") {
    if (opts.confirm !== report.revision) throw Error("Confirm the current reviewed draft revision");
    summary.release = await prepare(folder, candidate, opts.audio ? voice.additions : new Map());
  }
  save();
  print(summary);
}

main(positionals).catch(err => { console.error(err.message); process.exitCode = 1; });
