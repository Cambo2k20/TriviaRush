import { randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { hash, root } from "./bank.mjs";

const defaults = join(root, "artifacts/categories");
const inside = (parent, path) => {
  const rel = relative(parent, path);
  return !rel.startsWith("..") && !isAbsolute(rel);
};

export function draftHome(location = process.env.TRIVIA_RUSH_DRAFTS || defaults) {
  if (!isAbsolute(location)) throw Error("Use an absolute path for private drafts");
  // Resolve links before checking the nearest Git root, even for a new subdirectory.
  let ancestor = resolve(location);
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  const home = resolve(realpathSync(ancestor), relative(ancestor, resolve(location)));
  for (let dir = home; dir !== dirname(dir); dir = dirname(dir)) {
    const git = join(dir, ".git");
    if (dir === root || existsSync(join(git, "HEAD")) || lstatSync(git, { throwIfNoEntry:false })?.isFile()) {
      if (dir !== root || !inside(defaults, home)) throw Error("Use a private drafts directory outside Git");
      break;
    }
  }
  return home;
}

export function localPath(parent, name) {
  const file = join(parent, name);
  if (lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink())
    throw Error("Refusing a linked private file or directory");
  return file;
}

export async function withWriter(dir, run) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = join(dir, "builder.lock");
  writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  try { return await run(); }
  finally { unlinkSync(lock); }
}

export function write(path, value) {
  const temp = path + "." + randomUUID() + ".tmp";
  writeFileSync(temp, value, { mode: 0o600, flag: "wx", flush: true });
  renameSync(temp, path);
}

// Keep original bytes, including review notes and progress from older versions.
export function retain(path, suffix = ".json") {
  const bytes = readFileSync(path, "utf8");
  const name = join(dirname(path), "backup-" + hash(bytes) + suffix);
  try { writeFileSync(name, bytes, { flag: "wx", mode: 0o600, flush: true }); }
  catch (err) {
    if (err.code !== "EEXIST" || readFileSync(name, "utf8") !== bytes) throw err;
  }
}
