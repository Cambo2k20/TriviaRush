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
  return paths.filter(path => {
    const name = path.split("/").at(-1);
    return /(^|\/)artifacts\//i.test(path)
      || /(^|\/)(?:\.preparing-[a-z0-9]+|release-[a-f0-9]{10}-\d{14}-[a-z0-9]+)\//i.test(path)
      || /\.trivia-draft(?: ?\(\d+\))?\.json$/i.test(name)
      || /^TriviaRush-.*-(?:Playtest|Answers|Leda)(?:[- ].*)?\.(?:html|zip|mp3)$/i.test(name)
      || /^(?:attempts\.tsv|recording\.lock|builder\.lock|[a-f0-9]{64}\.mp3(?:\.part)?)$/i.test(name)
      || /^(?:draft|progress|inventory|validation|timing|backup-[a-f0-9]{64})\.json$/i.test(name)
      || /^(?:(?:Playtest|Answers|Leda)(?: ?\(\d+\))?|TriviaRush-(?:Category-)?Studio.*)\.html$/i.test(name)
      || /^TriviaRush-Questions.*\.(?:csv|xlsx)$/i.test(name);
  });
}
