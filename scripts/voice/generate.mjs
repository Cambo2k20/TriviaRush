import { execFileSync } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { directory, plan } from "./pack.mjs";

const characters = clips => clips.reduce((n, clip) => n + [...clip.request.input.text].length, 0);
function looksLikeMP3(bytes) {
  return bytes.length > 256 && (bytes.toString("ascii", 0, 3) === "ID3" ||
    (bytes[0] === 255 && (bytes[1] & 0xe0) === 0xe0));
}

export async function pending(folder, clips = plan()) {
  const missing = [];
  for (const clip of clips) {
    try {
      if (looksLikeMP3(await readFile(join(folder, clip.file)))) continue;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    missing.push(clip);
  }
  return missing;
}

export function gcloudToken() {
  // No token files, browser keys or credential output. Use an existing gcloud session.
  try {
    return execFileSync("gcloud", ["auth", "print-access-token"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 90000,
      windowsHide: true, shell: process.platform === "win32"
    }).trim();
  } catch {
    throw new Error("Use an authenticated gcloud session or Google Cloud Shell.");
  }
}

export async function synthesise({ project, access, request, send = fetch }) {
  const response = await send("https://texttospeech.googleapis.com/v1/text:synthesize", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Bearer " + access, "x-goog-user-project": project, "Content-Type": "application/json" },
    body: JSON.stringify(request)
  });
  if (!response.ok) {
    const error = new Error("Speech request failed (HTTP " + response.status + ").");
    error.status = response.status;
    throw error;
  }
  const { audioContent } = await response.json();
  const audio = Buffer.from(audioContent || "", "base64");
  if (!looksLikeMP3(audio)) throw new Error("Expected MP3 data from Cloud Text-to-Speech.");
  return audio;
}

export async function generate({ folder = directory, project, write = false,
  token = gcloudToken, send = fetch, pause = wait } = {}) {
  const clips = plan();
  if (clips.length > 40 || characters(clips) > 1500) throw new Error("Trial generation limit exceeded.");
  const missing = await pending(folder, clips);
  const summary = { total: clips.length, missing: missing.length, characters: characters(missing) };
  if (!write || !missing.length) return summary;
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project ?? "")) throw new Error("Specify --project=<project-id>.");
  await mkdir(folder, { recursive: true });
  const access = token();
  if (!access) throw new Error("No Google Cloud session.");
  for (const [index, { file, request }] of missing.entries()) {
    if (index) await pause(350);
    const audio = await synthesise({ project, access, request, send });
    const target = join(folder, file);
    await writeFile(target + ".part", audio);
    await rename(target + ".part", target);
  }
  return { ...summary, generated: missing.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const project = args.find(x => x.startsWith("--project="))?.slice(10);
  const write = args.includes("--generate");
  try {
    const result = await generate({ project, write });
    console.log(write ? "Voice pack" : "Dry run. No API calls.", result);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
