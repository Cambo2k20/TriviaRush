import assert from "node:assert/strict";
import test from "node:test";
import { checkSources, privatePaths } from "./sources.mjs";

const a = "a".repeat(40), b = "b".repeat(40);
const pr = { number: 77, head: { ref: "integration/demo", sha: "head" }, base: { sha: "main" } };
const current = new Map([["11", a], ["22", b]]);
const first = "- Source PR #11 @ " + a;
const second = "- Source PR #22 @ " + b;
const run = (body, included = (_, tip) => tip === "head") => checkSources({ ...pr, body }, current, included);

test("feature PRs do not need integration metadata", () => {
  assert.deepEqual(checkSources({ head: { ref: "feature/lobby" } }), []);
});

test("accepts exact source heads present in a combined branch", () => {
  assert.deepEqual(run("## Changes\r\n" + first + "\r\n" + second + "\r\n"), []);
});

test("requires explicit sources and rejects ambiguous or malformed entries", () => {
  for (const text of [null, "", first.slice(0, -1), first + " extra", first + "\n" + first,
    first.replace("#11", "#77"), first + "\n- Source PR bad"]) {
    assert.ok(run(text).length);
  }
});

test("rejects missing, updated, omitted or previously incorporated sources", () => {
  assert.match(run(first.replace("#11", "#99"))[0], /Missing/);
  assert.match(run(first.replace(a, b))[0], /changed/);
  assert.match(run(second, () => false)[0], /absent/);
  assert.match(run(first, () => true)[0], /already/);
});

test("private outputs are excluded even if force-added", () => {
  const privateFiles = ["artifacts/categories/private.json", "sub/topic.trivia-draft.json"];
  assert.deepEqual(privatePaths([...privateFiles, "docs/integration.md", "data/categories/history.json"]), privateFiles);
});
