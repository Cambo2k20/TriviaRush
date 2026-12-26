// A handover is pinned to a PR and a particular tested revision.
export function checkSources(pr, currentHeads, isIncluded) {
  if (!pr.head.ref.toLowerCase().startsWith("integration/")) return [];
  const lines = (pr.body ?? "").split(/\r?\n/).filter(line => /^- Source PR\b/i.test(line));
  if (!lines.length) return ["List the combined sources as - Source PR #123 @ followed by the full commit SHA."];
  const errors = [];
  const seen = new Set();
  for (const line of lines) {
    const match = /^- Source PR #([1-9]\d*) @ ([0-9a-f]{40})\s*$/.exec(line);
    if (!match) {
      errors.push("Malformed source entry. Use the exact integration template and a 40-character SHA.");
      continue;
    }
    const [, number, sha] = match;
    if (seen.has(number)) errors.push("Duplicate source PR #" + number);
    seen.add(number);
    if (number === String(pr.number)) errors.push("The integration PR cannot include itself.");
    else if (currentHeads.get(number) !== sha) errors.push("Missing or changed source PR #" + number + ". Check the latest tested head.");
    else if (!isIncluded(sha, pr.head.sha)) errors.push("Source PR #" + number + " is absent from the integration branch history.");
    else if (isIncluded(sha, pr.base.sha)) errors.push("Source PR #" + number + " is already in the base history.");
  }
  return errors;
}

export function privatePaths(paths) {
  return paths.filter(path => /^(?:artifacts\/|.*\.trivia-draft\.json$)/i.test(path));
}
