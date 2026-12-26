import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { plan, recording } from "../voice/pack.mjs";
import { fingerprint, recordBank } from "../voice/bank.mjs";
import { readAssets } from "../voice/assets.mjs";
import { pending } from "../voice/generate.mjs";
import { localPath } from "./storage.mjs";

export function capValue(value) {
  if (typeof value !== "string" || !/^[0-4](?:\.\d{1,2})?$/.test(value) || Number(value) <= 0 || Number(value) > 4)
    throw Error("Supply an explicit US dollar cap, up to 4.00");
  return Math.round(Number(value) * 1e6);
}

export async function inventory(folder, deck, approval) {
  const clips = plan(deck);
  const audio = await readAssets(new Set(clips.map(c => c.file)));
  const needed = clips.filter(c => !audio.has(c.file));
  const digest = fingerprint(needed);
  const cache = localPath(folder, "voice");
  const batch = localPath(cache, digest);
  const reused = audio.size;
  // Keep the original fingerprint and ledger. Reuse clips in place, even after edits.
  const additions = new Map();
  const ledger = localPath(batch, "attempts.tsv");
  if (needed.length && existsSync(cache)) {
    if (existsSync(join(batch, "recording.lock"))) throw Error("Recording in progress. Check the current writer.");
    if (approval && existsSync(batch) && readdirSync(batch).length &&
        (!existsSync(ledger) || !readFileSync(ledger, "utf8")))
      throw Error("Missing spending record. Reconcile the original batch before recording.");
    let missing = await pending(batch, needed);
    for (const entry of readdirSync(cache, { withFileTypes: true })) {
      if (!missing.length) break;
      if (!entry.isDirectory() || !/^[a-f0-9]{64}$/.test(entry.name) || entry.name === digest) continue;
      const from = join(cache, entry.name);
      if (existsSync(join(from, "recording.lock"))) continue;
      const absent = new Set((await pending(from, missing)).map(c => c.file));
      for (const { file } of missing) if (!absent.has(file)) {
        additions.set(file, readFileSync(localPath(from, file)));
      }
      missing = missing.filter(c => absent.has(c.file));
    }
  }
  const opts = { folder: batch, clips: needed, reused: new Set(additions.keys()) };
  if (approval) {
    const { confirm, project, cap } = approval;
    if (!confirm || confirm !== digest || !project) throw Error("Confirm the inventory fingerprint and project");
    await recordBank({ ...opts, confirm, project, maxMicroUSD: capValue(cap) });
  }
  const { characters, pendingMicroUSD, attempts, reservedMicroUSD } = await recordBank(opts);
  const missing = await pending(batch, needed.filter(c => !additions.has(c.file)));
  const absent = new Set(missing.map(c => c.file));
  for (const { file } of needed) if (!absent.has(file)) {
    const bytes = additions.get(file) ?? readFileSync(localPath(batch, file));
    additions.set(file, bytes);
    audio.set(file, bytes);
  }
  const summary = { unique: clips.length, reused, local: additions.size, missing: missing.length,
    characters, estimateUSD: characters * 30 / 1e6, conservativeUSD: pendingMicroUSD / 1e6,
    attempts, reservedUSD: reservedMicroUSD / 1e6, fingerprint: digest };
  return { summary, audio, additions, missing };
}

export async function timings(deck, audio) {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage();
    const measurements = new Map();
    const clips = [...audio];
    for (let i = 0; i < clips.length; i += 32) {
      const group = clips.slice(i, i + 32);
      const results = await page.evaluate(async encoded => {
        const ctx = new OfflineAudioContext(1, 1, 24000);
        return Promise.all(encoded.map(async value => {
          const buffer = await ctx.decodeAudioData(Uint8Array.from(atob(value), c => c.charCodeAt(0)).buffer);
          const samples = buffer.getChannelData(0);
          let peak = 0, nearLimit = 0;
          for (const sample of samples) {
            peak = Math.max(peak, Math.abs(sample));
            if (Math.abs(sample) >= 0.999) nearLimit++;
          }
          return { seconds: buffer.duration, silent: peak < 0.005, hot: nearLimit > 0 };
        }));
      }, group.map(([, bytes]) => bytes.toString("base64")));
      group.forEach(([key], j) => measurements.set(key, results[j]));
    }
    const cards = deck.map(card => {
      const lines = [card.question, ...card.choices].map(s => measurements.get(recording(s).file));
      const seconds = lines.reduce((sum, m) => sum + m.seconds, 3 * 0.34);
      return { id: card.id, seconds: +seconds.toFixed(2), littleTime: seconds > 12,
        silent: lines.some(m => m.silent), hot: lines.some(m => m.hot) };
    });
    return { cards, review: cards.filter(c => c.littleTime || c.silent || c.hot) };
  } finally { await browser.close(); }
}
