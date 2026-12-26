import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { compileBank, LOCAL_REFERENCE_SEED } from "./build-question-seed-core.mjs";

const root = resolve(import.meta.dirname, "..");
const dir = resolve(root, "supabase", "sql");
const read = name => JSON.parse(readFileSync(resolve(root, "data", name + ".json"), "utf8"));
const { sql, verificationSql, prepared, categories, categoryCounts, positionCounts } =
  compileBank(read("questions"), id => read("categories/" + id));
const write = process.argv.includes("--write");
if (write) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "phase-5-question-seed.sql"), sql);
  writeFileSync(resolve(dir, "phase-5-category-verification.sql"), verificationSql);
  writeFileSync(resolve(root, "supabase", "seed.sql"), LOCAL_REFERENCE_SEED + sql);
}

console.log(
  JSON.stringify(
    {
      questions: prepared.length,
      active_categories: Object.fromEntries(categoryCounts),
      planned_categories: categories
        .filter((category) => category.status === "planned")
        .map((category) => category.id),
      correct_positions: positionCounts,
      wrote_output: write,
      output: "phase-5-question-seed.sql",
      verification_output: "phase-5-category-verification.sql"
    },
    null,
    2
  )
);
