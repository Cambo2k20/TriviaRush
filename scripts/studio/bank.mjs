// Shared by the builder and the GitHub reader. Only publish a complete, coherent revision.
const levels = ["easy", "medium", "hard"];
const validText = (v) => typeof v === "string" && v.trim().length > 0;
const validDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v).toISOString().startsWith(v);

export async function readBank(load) {
  const manifest = await load("questions.json");
  const active = manifest.categories
    .filter((c) => c.status === "active")
    .sort((a, b) => a.sort_order - b.sort_order);
  if (!active.length || new Set(active.map((c) => c.label)).size !== active.length)
    throw Error("Invalid category list");
  const cats = active.map((c) => {
    if (
      !/^[a-z0-9_]+$/.test(c.id) ||
      !validText(c.label) ||
      !validText(c.icon_key) ||
      !/^#[0-9a-f]{6}$/i.test(c.color)
    )
      throw Error("Invalid category");
    return [c.label, c.icon_key, c.color];
  });
  const pages = await Promise.all(active.map((c) => load("categories/" + c.id + ".json")));
  const seen = new Set(),
    qs = [],
    newids = [];
  let latest = "",
    batch = -1;
  for (const [i, category] of active.entries()) {
    const counts = { easy: 0, medium: 0, hard: 0 };
    for (const row of pages[i]) {
      if (!Array.isArray(row) || row.length !== 7 || !row.every(validText)) throw Error("Invalid question row");
      const [id, level, prompt, answer, other, last, key] = row;
      const source = manifest.sources[key];
      if (
        seen.has(id) ||
        !levels.includes(level) ||
        new Set([answer, other, last].map((x) => x.trim().toLowerCase())).size !== 3 ||
        !validText(source?.name) ||
        new URL(source.url).protocol !== "https:"
      )
        throw Error("Invalid question " + id);
      const added = source.added_on ?? manifest.verified_at;
      const verified = source.verified_at ?? added;
      const sequence = source.batch_order ?? 0;
      if (!validDate(added) || !validDate(verified) || !Number.isSafeInteger(sequence) || sequence < 0)
        throw Error("Invalid source " + key);
      if (added > latest || (added === latest && sequence > batch)) {
        latest = added;
        batch = sequence;
        newids.length = 0;
      }
      if (added === latest && sequence === batch) newids.push(id);
      seen.add(id);
      counts[level]++;
      qs.push([category.label, level, prompt, answer, other, last, id, added, verified, source.name, source.url]);
    }
    const target = category.target ?? manifest.default_target;
    if (!pages[i].length || levels.some((level) => counts[level] !== target[level]))
      throw Error("Incomplete category " + category.id);
  }
  const definitions = manifest.categories.map(({ id, label, status, color, icon_key }) =>
    ({ id, label, status, color, icon_key }));
  return { cats, qs, newids, definitions };
}
