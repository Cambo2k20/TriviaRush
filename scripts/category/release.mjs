import { mkdirSync, writeFileSync, readFileSync, readdirSync, renameSync, mkdtempSync } from "node:fs";
import { join, dirname } from "node:path";
import { LOCAL_REFERENCE_SEED } from "../build-question-seed-core.mjs";
import { supplementAssets } from "../voice/assets.mjs";
import { root, hash } from "./bank.mjs";
import { checkMastery, masteryLevels } from "./model.mjs";
import { checkMigrations } from "../integration/migrations.mjs";

const q = s => "'" + s.replaceAll("'", "''") + "'";

function titleSql(id, names) {
  checkMastery(names);
  const values = masteryLevels.map((level, i) =>
    "    (" + q(id + "_" + level) + ", " + level + ", " + q(names[i]) + ")").join(",\n");
  // Titles have no category FK. Install them even on a fresh reset, before the question seed.
  return `
  for tier in select * from (values
${values}
  ) as tiers(id, level, name)
  loop
    if exists (select from trivia_private.mastery_titles m
               where m.id <> tier.id and lower(m.name) = lower(tier.name))
       or exists (select from trivia_private.achievement_titles a where lower(a.name) = lower(tier.name)) then
      raise exception 'Title name already used for %', tier.id;
    end if;
    insert into trivia_private.mastery_titles (id, category_id, level, name)
      values (tier.id, ${q(id)}, tier.level, tier.name) on conflict do nothing;
    if not exists (select from trivia_private.mastery_titles m
                   where m.id = tier.id and m.category_id = ${q(id)}
                     and m.level = tier.level and m.name = tier.name) then
      raise exception 'Mastery title % differs from the reviewed definition', tier.id;
    end if;
  end loop;
`;
}

export function migration({ category: { id, label, icon_key, color, sort_order }, newRows, expand, masteryTitles }) {
  if (!newRows?.length) throw Error("A validated batch is required");
  const titles = expand ? "" : titleSql(id, masteryTitles);
  if ([label, titles, ...newRows].some(s => s.includes("$batch$"))) throw Error("SQL delimiter in content");
  return `-- A fresh local reset gets the entire bank from seed.sql after migrations.
-- Upgrade a populated bank in one statement. Never replace a previously dealt card.
do $batch$
declare
  card record;
  existing public.trivia_questions%rowtype;${expand ? "" : "\n  tier record;"}
begin${titles}
  if not exists (select 1 from public.question_categories) then return; end if;

${expand ? "" : `  insert into public.question_categories (id, label, sort_order, icon_key, color, is_active)
  values
  (${q(id)}, ${q(label)}, ${sort_order}, ${q(icon_key)}, ${q(color)}, true)
  on conflict (id) do nothing;
`}  if not exists (
    select 1 from public.question_categories
    where id = ${q(id)} and label = ${q(label)} and sort_order = ${sort_order}
      and icon_key = ${q(icon_key)} and color = ${q(color)} and is_active
  ) then
    raise exception 'Category differs from the reviewed definition';
  end if;

  for card in select * from (values
${newRows.join(",\n")}
  ) as batch(question_key, category_id, difficulty, question_text, answers, correct_index,
             source_name, source_url, verified_at, is_active)
  loop
    select * into existing from public.trivia_questions where question_key = card.question_key for update;
    if found then
      if (existing.category_id, existing.difficulty, existing.question_text, existing.answers,
          existing.correct_index, existing.source_name, existing.source_url, existing.verified_at, existing.is_active)
         is distinct from
         (card.category_id, card.difficulty, card.question_text, card.answers,
          card.correct_index, card.source_name, card.source_url, card.verified_at, card.is_active) then
        raise exception 'Card % differs from the reviewed batch', card.question_key;
      end if;
      continue;
    end if;

    insert into public.trivia_questions (
      question_key, category_id, difficulty, question_text, answers, correct_index,
      source_name, source_url, verified_at, is_active
    ) values (
      card.question_key, card.category_id, card.difficulty, card.question_text, card.answers, card.correct_index,
      card.source_name, card.source_url, card.verified_at, card.is_active
    );
  end loop;
end;
$batch$;
`;
}

// Keep the checked-in manifest's compact records and stable ordering.
function formatManifest(bank) {
  const source = readFileSync(join(root, "data/questions.json"), "utf8").replaceAll("\r\n", "\n");
  const original = JSON.parse(source);
  const extra = Object.entries(bank.sources).filter(([key]) => !Object.hasOwn(original.sources, key));
  const pos = source.lastIndexOf("\n  },\n  \"categories\":");
  if (pos < 0) throw Error("Review changed manifest format");
  const output = source.slice(0, pos) + extra.map(([k, v]) => ',\n    ' + JSON.stringify(k) + ': ' + JSON.stringify(v)).join("") +
    '\n  },\n  "categories": [\n' + bank.categories.map(c => "    " + JSON.stringify(c)).join(",\n") + "\n  ]\n}\n";
  if (hash(JSON.parse(output)) !== hash(bank)) throw Error("Mismatch writing manifest");
  return output;
}

export async function prepare(folder, candidate, additions, stamp = new Date()) {
  const { compiled, bank, category, pages, report } = candidate;
  if (!compiled || report.errors.length) throw Error("Resolve blockers and meet all difficulty targets first");
  const { id } = category;
  const version = stamp.toISOString().replace(/\D/g, "").slice(0, 14);
  const filename = version + "_add_" + id + "_questions.sql";
  const existing = new Map(readdirSync(join(root, "supabase/migrations")).map(name => [name, true]));
  const errors = checkMigrations(existing, new Map([...existing, [filename, false]]));
  if (errors.length) throw Error(errors.join("\n"));
  const sql = migration(candidate);
  const pending = mkdtempSync(join(folder, ".preparing-"));
  const write = (name, value) => {
    const file = join(pending, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value, { mode: 0o600, flag: "wx" });
  };
  write("data/questions.json", formatManifest(bank));
  write("data/categories/" + id + ".json", JSON.stringify(pages.get(id), null, 2) + "\n");
  write("supabase/sql/phase-5-question-seed.sql", compiled.sql);
  write("supabase/sql/phase-5-category-verification.sql", compiled.verificationSql);
  write("supabase/seed.sql", LOCAL_REFERENCE_SEED + compiled.sql);
  write("supabase/migrations/" + filename, sql);
  if (additions.size) await supplementAssets(join(pending, "scripts/voice/assets"),
    id.replaceAll("_", "-") + "-" + report.revision.slice(0, 10), additions);
  const name = "release-" + report.revision.slice(0, 10) + "-" + version + "-" + pending.slice(-6);
  renameSync(pending, join(folder, name));
  return name;
}
