import { readFileSync } from "node:fs";

const { categories } = JSON.parse(readFileSync(new URL("../data/questions.json", import.meta.url), "utf8"));

// Compare database fixtures against the source manifest, independently of the generated SQL.
export const categoryTargets = new Map(
  categories.filter(({ status }) => status === "active").map(({ id, target }) => [
    id, target.easy + target.medium + target.hard
  ])
);
export const bankTarget = [...categoryTargets.values()].reduce((sum, count) => sum + count, 0);
