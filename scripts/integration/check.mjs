import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { checkMigrations } from "./migrations.mjs";
import { checkSources, privatePaths } from "./sources.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const pr = process.env.GITHUB_EVENT_NAME === "pull_request"
  ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")).pull_request
  : null;
const base = pr?.base.sha ?? process.argv[2];
if (base !== undefined && !/^[0-9a-f]{40}$/.test(base)) throw Error("Supply a full base commit SHA.");

function migrationTree(ref) {
  const prefix = "supabase/migrations/";
  const entries = git("ls-tree", "-rz", ref, "--", prefix).split("\0").filter(Boolean);
  return new Map(entries.map(entry => {
    const tab = entry.indexOf("\t");
    const [mode, type, sha] = entry.slice(0, tab).split(" ");
    if (mode !== "100644" || type !== "blob") throw Error("Expected a regular migration file.");
    return [entry.slice(tab + 1 + prefix.length), sha];
  }));
}

function isIncluded(sha, tip) {
  return git("merge-base", sha, tip).trim() === sha;
}

const current = migrationTree("HEAD");
const errors = checkMigrations(base ? migrationTree(base) : new Map(), current);
const tracked = git("ls-files", "-z").split("\0");
if (privatePaths(tracked).length) errors.push("Remove private artifacts and draft exports from the Git index.");

if (pr?.head.ref.toLowerCase().startsWith("integration/")) {
  // Only read GitHub's own PR refs. Never interpolate PR text into a shell command.
  const refs = git("ls-remote", "--refs", "origin", "refs/pull/*/head");
  const heads = new Map(Array.from(refs.matchAll(/^([0-9a-f]{40})\trefs\/pull\/(\d+)\/head$/gm),
    ([, sha, number]) => [number, sha]));
  errors.push(...checkSources(pr, heads, isIncluded));
}

if (errors.length) {
  for (const error of errors) console.error(JSON.stringify(error));
  process.exitCode = 1;
} else {
  console.log("Checked", current.size, "committed migrations and the Git index.");
  console.log(base ? "Compared with " + base : "No base supplied. Pass the full main SHA to compare history.");
  if (pr?.head.ref.toLowerCase().startsWith("integration/")) console.log("Verified the declared source PR heads and ancestry.");
}
