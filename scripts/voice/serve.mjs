import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readAssets } from "./assets.mjs";
import { categoryDeck, deal, directory, plan, recording, starWarsPacks } from "./pack.mjs";
import { pending } from "./generate.mjs";
import { createTrial } from "./round.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const types = { ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2",
  ".mp3": "audio/mpeg", ".png": "image/png" };

export async function startPreview({ port = 8791, folder = directory, host = "127.0.0.1", category, set = category ? 1 : 0 } = {}) {
  const packs = category ? deal(categoryDeck(category)) : starWarsPacks();
  if (!Number.isInteger(set) || set < (category ? 1 : 0) || set > packs.length) {
    throw new Error("Choose " + packs[0][0].category.label + " set 1-" + packs.length);
  }
  const deck = set ? packs[set - 1] : undefined;
  const trial = createTrial(Date.now, deck);
  const source = await readFile(join(root, "index.html"), "utf8");
  // Exercise the actual Solo client with a local guest. Never load the production config or SDKs.
  const page = source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<link rel="manifest"[^>]*>/, "")
    .replace("<title>Trivia Rush</title>", "<title>Trivia Rush · Solo voice playtest</title>")
    .replace("</head>", '<link rel="stylesheet" href="/trial.css"></head>')
    .replace("</body>", '<script src="/voice-answers.js"></script><script src="/player.js"></script>' +
      '<script src="/match-audio.js"></script><script src="/sound-controls.js"></script>' +
      '<script src="/trial.js"></script><script src="/app.js"></script></body>');
  const assets = new Map();
  for (const name of ["app.js", "voice-answers.js", "audio/solo-lounge.mp3", "icons/trivia-rush-192.png",
    "icons/trivia-rush-header-logo.png", "vendor/fonts/baloo-2-latin.woff2", "vendor/fonts/inter-latin.woff2",
    ...Array.from(source.matchAll(/href="([\w-]+\.css)/g), match => match[1])]) {
    assets.set("/" + name, join(root, name));
  }
  assets.set("/player.js", join(root, "voice-player.js"));
  for (const name of ["match-audio.js", "sound-controls.js"]) assets.set("/" + name, join(root, name));
  for (const cue of ["party-rush", "countdown", "question", "lock", "miss", "correct", "streak", "round-win"]) {
    const path = "/audio/match/" + cue + ".mp3";
    assets.set(path, join(root, path));
  }
  for (const name of ["trial.js", "trial.css"]) assets.set("/" + name, join(root, "scripts/voice", name));
  const clips = plan(deck);
  for (const { file } of clips) assets.set("/clips/" + file, join(folder, file));
  // Preserve local demo overrides, otherwise use the approved packs for every preview.
  const bundled = category || folder === directory ? await readAssets(new Set(clips.map(c => c.file))) : new Map();
  const missing = await pending(folder, clips.filter(c => !bundled.has(c.file)));
  const voice = encodeURIComponent(JSON.stringify(recording("").request));
  const title = encodeURIComponent(deck?.[0].category.label || "");
  const server = createServer(async (req, res) => {
    res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      if (req.method === "POST" && path === "/solo" && req.headers["content-type"] === "application/json" &&
          (!req.headers["sec-fetch-site"] || req.headers["sec-fetch-site"] === "same-origin")) {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 2048) return res.writeHead(413).end();
        }
        const { method, params } = JSON.parse(body);
        const result = trial(method, params);
        return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
      }
      if (req.method !== "GET") return res.writeHead(405).end();
      if (path === "/") {
        return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
          .end(page.replace("<body>", '<body data-voice="' + voice + '" data-title="' + title + '" data-sets="' + packs.length + '" data-size="' + (deck?.length || 10) + '" data-set="' + set + '" data-clips="' + clips.length + '" data-missing="' + missing.length + '">'));
      }
      const file = assets.get(path);
      if (!file) return res.writeHead(404).end();
      const bytes = (path.startsWith('/clips/') && bundled.get(path.slice(7))) || await readFile(file);
      if (path.startsWith("/clips/")) res.setHeader("Cache-Control", "private, max-age=86400, immutable");
      res.writeHead(200, { "Content-Type": types[extname(path)] }).end(bytes);
    } catch (err) {
      res.writeHead(err.code === "ENOENT" ? 404 : 400).end();
    }
  });
  await new Promise((ok, fail) => server.once("error", fail).listen(port, host, ok));
  return { server, url: "http://" + host + ":" + server.address().port, missing: missing.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = process.argv.slice(2).find(v => v.startsWith("--star-wars="));
  const category = process.argv.find(v => v.startsWith("--category="))?.slice(11);
  const number = process.argv.find(v => v.startsWith("--set="));
  const set = Number((number || arg)?.split("=")[1] ?? (category ? 1 : 0));
  const { url, missing } = await startPreview({ port: Number(process.env.PORT || 8791), set, category });
  console.log(set ? (category || "Star Wars") + " practice set " + set : "Solo voice preview", url,
    missing ? missing + " clips missing. Browser fallback enabled." : "All Leda clips ready.");
}
