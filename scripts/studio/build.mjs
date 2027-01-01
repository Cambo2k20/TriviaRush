import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { recording } from "../voice/pack.mjs";
import { readBank } from "./bank.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (file, encoding = "utf8") => readFile(join(root, file), encoding);
const studio = (file) => read("scripts/studio/" + file);
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
function revision() {
  try {
    if (!git("status", "--porcelain", "--", "data")) return git("rev-parse", "HEAD");
  } catch {
    /* An unpacked archive can still be browsed. */
  }
  return null;
}

const bank = await readBank(async (file) => JSON.parse(await read("data/" + file)));
const commit = process.argv.includes("--local") ? null : revision();
// Keep the offline browser and exports self-contained. Remote banks supply keys only.
const icons = {};
for (const file of await readdir(join(root, "icons/categories"))) {
  if (!/^[a-z][a-z0-9_]*\.svg$/.test(file)) continue;
  const svg = await read("icons/categories/" + file);
  if (!svg.startsWith("<svg ") || /<script|on\w+=|<image|href=|<foreignObject/i.test(svg))
    throw Error("Invalid category icon " + file);
  icons[file.slice(0, -4)] = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}
if (!icons.brain) throw Error("Missing All categories icon");

const sheet = "node_modules/@e965/xlsx/dist/";
const payload = { bank, revision: commit, mode: commit ? "github" : "local", icons, voice: recording("").request };
const scripts = await Promise.all(
  ["bank.mjs", "client.js", "reviews.js", "exports.js", "audio.js", "refresh.js"].map(studio),
);
// Scope the common draft schema separately from the Studio bank filters.
const model = await read("scripts/category/model.mjs");
scripts.push("(() => {\n" + model + "\n" + await studio("builder.js") + "\n})();");
const assets = {
  LOGO: await read("icons/trivia-rush-header-logo.png", "base64"),
  INTER: await read("vendor/fonts/inter-latin.woff2", "base64"),
  BALOO: await read("vendor/fonts/baloo-2-latin.woff2", "base64"),
  RIGHTS: (
    await Promise.all(
      ["vendor/fonts/Baloo-2-OFL.txt", "vendor/fonts/Inter-OFL.txt", sheet + "LICENSE"].map((p) => read(p)),
    )
  )
    .join("\n")
    .replace(/--/g, "- -"),
  XLSX: (await read(sheet + "xlsx.mini.min.js")).replace(/<\/script/gi, "<\\/script"),
  STYLE: await studio("studio.css"),
  CLIENT: scripts.join("\n").replace(/^export /gm, ""),
  DATA: JSON.stringify(payload).replace(/</g, "\\u003c"),
};
const html = (await studio("index.html"))
  .replace("@@STYLE@@", () => assets.STYLE)
  .replace(/@@(\w+)@@/g, (m, k) => assets[k] ?? m);
if (/@@\w+@@/.test(html)) throw Error("Unfilled template");
const directory = join(root, "artifacts/studio");
await mkdir(directory, { recursive: true });
const output = join(directory, "TriviaRush-Studio.html");
await writeFile(output, html);
console.log(
  "Built",
  output,
  bank.qs.length,
  "questions",
  bank.cats.length,
  "categories",
  commit?.slice(0, 7) ?? "local only",
);
