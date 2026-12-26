import { createHash } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync } from "node:fs";
import { link, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { bank, directory, plan } from "./pack.mjs";
import { gcloudToken, pending, synthesise } from "./generate.mjs";

// Chirp 3 HD at USD 30 per million. Reserve UTF-8 bytes, rounding conservatively.
// The limit covers the entire run including failed calls and all restarts in this folder.
const defaultLimit = 4_000_000;
const charge = clip => Buffer.byteLength(clip.request.input.text) * 30;
const cost = list => list.reduce((sum, clip) => sum + charge(clip), 0);
const characters = list => list.reduce((sum, clip) => sum + [...clip.request.input.text].length, 0);
export const fingerprint = clips => createHash("sha256").update(clips.map(c => c.file).sort().join("\n")).digest("hex");

function ledger(folder, clips, limit) {
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > defaultLimit) throw new Error("Invalid spending limit.");
  const file = join(folder, "attempts.tsv");
  const amounts = new Map(clips.map(c => [c.file, charge(c)]));
  const lines = existsSync(file) ? readFileSync(file, "utf8") : "";
  let spent = 0, attempts = 0;
  if (lines && !lines.endsWith("\n")) throw new Error("Incomplete spending record.");
  for (const line of lines.split("\n").slice(0, -1)) {
    const [name, amount, total, ...rest] = line.split("\t");
    if (rest.length || !amounts.has(name) || String(amounts.get(name)) !== amount ||
        String(spent + Number(amount)) !== total) throw new Error("Inconsistent spending record.");
    spent += Number(amount);
    attempts++;
  }
  return {
    stats: () => ({ attempts, reservedMicroUSD: spent, maxMicroUSD: limit }),
    check(remaining) {
      if (spent + remaining > limit) throw new Error("USD " + limit / 1e6 + " limit would be exceeded.");
    },
    reserve(clip, remaining) {
      const amount = charge(clip);
      this.check(remaining);
      appendFileSync(file, [clip.file, amount, spent + amount].join("\t") + "\n", { flush: true, mode: 0o600 });
      spent += amount;
      attempts++;
    }
  };
}

export async function recordBank({ folder = directory, clips = plan(bank()), project, confirm,
  reused = new Set(), maxMicroUSD = defaultLimit, token = gcloudToken, send = fetch, pause = wait, progress = () => {} } = {}) {
  const digest = fingerprint(clips);
  const write = confirm !== undefined;
  const lock = join(folder, "recording.lock");
  if (write) {
    if (confirm !== digest || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project ?? "")) {
      throw new Error("Check the reviewed fingerprint and billing project.");
    }
    mkdirSync(folder, { recursive: true });
    closeSync(openSync(lock, "wx", 0o600));
  }
  try {
    const account = ledger(folder, clips, maxMicroUSD);
    const queue = await pending(folder, clips.filter(c => !reused.has(c.file)));
    const count = queue.length;
    const summary = () => ({ fingerprint: digest, total: clips.length, missing: queue.length,
      characters: characters(queue), pendingMicroUSD: cost(queue), ...account.stats() });
    if (!write || !count) return summary();
    for (const clip of queue) {
      const target = join(folder, clip.file);
      if (existsSync(target) || existsSync(target + ".part"))
        throw Error("Review the existing incomplete recording before retrying.");
    }
    let remaining = cost(queue);
    account.check(remaining);
    let access, refreshed = 0, completed = 0, cooldown = 0, failure;
    const retries = new Map(), running = new Set();
    async function record(clip, credential) {
      try {
        const audio = await synthesise({ project, access: credential, request: clip.request, send });
        const target = join(folder, clip.file);
        await writeFile(target + ".part", audio, { mode: 0o600, flag: "wx", flush: true });
        await link(target + ".part", target);
        await unlink(target + ".part");
        completed++;
        if (completed % 100 === 0 || completed === count) progress({ completed, count, ...account.stats() });
      } catch (error) {
        const times = retries.get(clip.file) || 0;
        const transient = [401, 429, 500, 502, 503, 504].includes(error.status) ||
          error.name === "TimeoutError" || (error.name === "TypeError" && error.message === "fetch failed");
        if (!transient || times >= 2) { failure ||= error; return; }
        if (error.status === 401 && credential === access) access = null;
        cooldown = Math.max(cooldown, error.status === 429 ? 15000 : 2000 * (times + 1));
        retries.set(clip.file, times + 1);
        remaining += charge(clip);
        queue.unshift(clip);
      }
    }
    // One scheduler spaces starts below 200 requests/minute even with slow responses.
    let next = 0;
    try {
      while ((queue.length || running.size) && !failure) {
        if (!queue.length || running.size >= 8) { await Promise.race(running); continue; }
        const delay = Math.max(cooldown, next - Date.now());
        cooldown = 0;
        if (delay > 0) await pause(delay);
        if (failure || cooldown) continue;
        account.check(remaining);
        if (!access || Date.now() - refreshed > 20 * 60 * 1000) {
          access = token();
          if (!access) throw new Error("No Google Cloud session.");
          refreshed = Date.now();
        }
        const clip = queue.shift();
        account.reserve(clip, remaining);
        remaining -= charge(clip);
        next = Date.now() + 315;
        const task = record(clip, access).finally(() => running.delete(task));
        running.add(task);
      }
    } finally {
      await Promise.allSettled(running);
    }
    if (failure) throw failure;
    return { ...summary(), generated: completed };
  } finally {
    if (write) unlinkSync(lock);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = name => process.argv.slice(2).find(v => v.startsWith("--" + name + "="))?.split("=")[1];
  try {
    const result = await recordBank({ folder: arg("folder"), project: arg("project"),
      confirm: process.argv.includes("--generate") ? arg("confirm") || "" : undefined,
      progress: stats => console.log(new Date().toISOString(), JSON.stringify(stats)) });
    console.log(JSON.stringify(result));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
