import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { JSDOM } from "jsdom";
import { privatePaths } from "./integration/sources.mjs";
import { bank, plan } from "./voice/pack.mjs";
import {
  buildCloudflareDist,
  collectLocalReferences,
  DIST_DIR,
  patchNumber,
  ROOT_DIR
} from "./build-cloudflare.mjs";

function toPosix(value) {
  return value.split(path.sep).join("/");
}

async function listDistributionEntries(directory, baseDirectory = directory) {
  const entries = [];
  const children = await readdir(directory, { withFileTypes: true });

  for (const child of children.sort((left, right) => left.name.localeCompare(right.name))) {
    const absolutePath = path.join(directory, child.name);
    const relativePath = toPosix(path.relative(baseDirectory, absolutePath));
    const fileStat = await lstat(absolutePath);

    if (fileStat.isSymbolicLink()) {
      throw new Error(`Distribution contains a symbolic link: ${relativePath}`);
    }

    if (fileStat.isDirectory()) {
      entries.push(...await listDistributionEntries(absolutePath, baseDirectory));
    } else if (fileStat.isFile()) {
      entries.push(relativePath);
    } else {
      throw new Error(`Distribution contains an unsupported filesystem entry: ${relativePath}`);
    }
  }

  return entries;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function isForbiddenDistributionPath(relativePath) {
  const pathSegments = relativePath.split("/");
  const basename = path.posix.basename(relativePath);
  const forbiddenSegments = new Set([
    ".agents",
    ".git",
    ".github",
    ".supabase",
    ".wrangler",
    "artifacts",
    "data",
    "docs",
    "node_modules",
    "scripts",
    "supabase",
    "tests"
  ]);
  const forbiddenFiles = new Set([
    ".assetsignore",
    ".gitignore",
    "package-lock.json",
    "package.json",
    "README.md",
    "AGENTS.md",
    "wrangler.json",
    "wrangler.jsonc",
    "wrangler.toml"
  ]);

  // The build verifies each distributed Leda filename against the public bank separately.
  return (!relativePath.startsWith("audio/leda/") && privatePaths([relativePath]).length > 0)
    || pathSegments.some((segment) => forbiddenSegments.has(segment))
    || forbiddenFiles.has(basename)
    || basename === ".env"
    || basename.startsWith(".env.")
    || basename === ".dev.vars"
    || basename.startsWith(".dev.vars.")
    || relativePath.endsWith(".sql")
    || relativePath.endsWith(".mjs")
    || relativePath.endsWith(".yml")
    || relativePath.endsWith(".yaml");
}

async function assertLocalReferencesExist(files) {
  const fileSet = new Set(files);

  for (const relativePath of files) {
    const extension = path.posix.extname(relativePath).toLowerCase();
    if (![".html", ".css", ".json", ".webmanifest"].includes(extension)) continue;

    const content = await readFile(path.join(DIST_DIR, relativePath), "utf8");
    for (const reference of collectLocalReferences(content, relativePath)) {
      assert(
        fileSet.has(reference),
        `${relativePath} references missing distribution asset ${reference}`
      );
    }
  }
}

async function checkAppBranding() {
  const manifest = JSON.parse(await readFile(path.join(DIST_DIR, "manifest.webmanifest"), "utf8"));
  const expected = [
    ["icons/trivia-rush-192.png?v=2", 192, "any"],
    ["icons/trivia-rush-512.png?v=2", 512, "any"],
    ["icons/trivia-rush-maskable-192.png", 192, "maskable"],
    ["icons/trivia-rush-maskable-512.png", 512, "maskable"]
  ];
  assert(manifest.icons.length === expected.length, "Use separate standard and maskable install icons");
  for (const [src, size, purpose] of expected) {
    const entry = manifest.icons.find(icon => icon.src === src);
    assert(entry?.sizes === `${size}x${size}` && entry.type === "image/png" && entry.purpose === purpose,
      `Missing or invalid manifest icon: ${src}`);
  }

  // These fingerprints identify the approved Discord artwork and its generated variants.
  // A deliberate brand change must regenerate the family and update these checks together.
  const artwork = [
    ["icons/trivia-rush-discord-original.png", 256, "84a27766e72a1e3659e6cf7afdf6c46ba370237588e0b81600230f7d2f0704ae"],
    ["icons/trivia-rush-192.png", 192, "11876ea89fff0a6ef207193c907d0c6d92a878a0f86223e87168e090e60e5aff"],
    ["icons/trivia-rush-512.png", 512, "ee13cd2d25511b9efbd59293edb55819099e253a3d89193af12f06f2e968ac74"],
    ["icons/apple-touch-icon.png", 180, "ccbff8fe60ad5776a9812ad03714eb0d65b86760327f95d3272fd644d140f81a"],
    ["icons/trivia-rush-maskable-192.png", 192, "02e1dfa37d6da6102656e9dae372713dca6e413baad18878e6827538fb64d07c"],
    ["icons/trivia-rush-maskable-512.png", 512, "4e17fef3cf4835fd319212a9d9a7bcce2f630bb89aaf243a297441faa6a2b3e4"]
  ];
  for (const [file, size, digest] of artwork) {
    const png = await readFile(path.join(DIST_DIR, file));
    assert(png.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
      && png.readUInt32BE(16) === size && png.readUInt32BE(20) === size, `Invalid PNG dimensions: ${file}`);
    assert(createHash("sha256").update(png).digest("hex") === digest, `Unexpected branding artwork: ${file}`);
  }

  const favicon = await readFile(path.join(DIST_DIR, "favicon.ico"));
  assert(createHash("sha256").update(favicon).digest("hex") ===
    "df0cfde908b84ae8728a9f83fea66f50b200e3e1a216fbc4327a52692e1c03fd", "Unexpected favicon artwork");
  assert(favicon.readUInt16LE(2) === 1 && favicon.readUInt16LE(4) === 3, "Favicon must contain three icon sizes");
  const faviconSizes = Array.from({ length: 3 }, (_, i) => [favicon[6 + i * 16], favicon[7 + i * 16]]);
  assert([16, 32, 48].every(size => faviconSizes.some(([w, h]) => w === size && h === size)),
    "Favicon must contain 16, 32 and 48 px images");

  for (const file of ["index.html", "terms.html", "privacy.html", "wardrobe.html", "profile.html"]) {
    const doc = new JSDOM(await readFile(path.join(DIST_DIR, file), "utf8")).window.document;
    assert(doc.querySelector('link[rel="icon"]')?.getAttribute("href") === "favicon.ico?v=2",
      `Missing matching favicon in ${file}`);
    if (file === "index.html") {
      assert(doc.querySelector('link[rel="manifest"]')?.getAttribute("href") === "manifest.webmanifest?v=2",
        "Home must link the refreshed manifest");
      const apple = doc.querySelector('link[rel="apple-touch-icon"]');
      assert(apple?.getAttribute("href") === "icons/apple-touch-icon.png" && apple.getAttribute("sizes") === "180x180",
        "Home must link the 180 px Apple Touch Icon");
    }
  }
  console.log("Discord branding verified: original artwork, PWA variants, Apple Touch Icon and favicons.");
}

async function checkPlayerPolicies() {
  const load = async (file) => new JSDOM(await readFile(path.join(DIST_DIR, file), "utf8")).window.document;
  const home = await load("index.html");
  const stamp = new Date("2027-01-02T03:04:05Z");
  assert(patchNumber("Publish update (#155)\n", stamp) === "155", "Use the release number");
  assert(patchNumber("Review #155", stamp) === "270102.030405", "Unnumbered build needs a UTC patch");
  const { patch } = JSON.parse(await readFile(path.join(DIST_DIR, "patch.json"), "utf8"));
  const label = home.querySelector("footer .legal-links a[href='privacy.html'] + #patchNumber");
  assert(/^\d{1,10}(?:\.\d{6})?$/.test(patch) && label?.dataset.patch === patch &&
    label.textContent === "Patch " + patch && !label.hidden, "Footer and update marker must agree");
  for (const [file, title] of [["terms.html", "Terms of Service"], ["privacy.html", "Privacy Policy"]]) {
    const doc = await load(file);
    assert(doc.querySelector("h1")?.textContent === title, `${file} must load its own public page`);
    assert(!doc.querySelector("script"), `${file} must not start a game or authenticate visitors`);
    for (const area of ["footer", "#accountDialog", "#discordSignInDialog"]) {
      const link = home.querySelector(`${area} .legal-links a[href="${file}"]`);
      assert(link?.textContent === title && link.target === "_blank", `Missing ${title} link in ${area}`);
    }
    for (const link of doc.querySelectorAll('a[href^="#"]')) {
      assert(doc.getElementById(link.hash.slice(1)), `Broken section link ${link.hash} in ${file}`);
    }
    const contact = doc.querySelector('a.email[href^="mailto:"]');
    assert(contact?.getAttribute("href").split("?")[0] === `mailto:${contact?.textContent.trim()}`,
      `Missing or inconsistent support address in ${file}`);
    if (file === "privacy.html") {
      assert(doc.querySelector("#deletion a.email"), "Provide a direct data deletion contact");
    }
  }
}

async function main() {
  const builtFiles = await buildCloudflareDist();
  const files = await listDistributionEntries(DIST_DIR);
  assert(!files.some(file => /(^|\/)TriviaRush-(Studio.*\.html|Questions.*\.(xlsx|csv))$/i.test(file)),
    "Keep Studio and question exports outside the live build");
  assert(!files.some(file => /^(artifacts|clips|scripts\/voice)\/|^(trial\.(js|css)|player\.js)$/.test(file)),
    "Keep the private voice preview outside the live build");
  const audio = files.filter(file => file.startsWith("audio/leda/")).sort();
  const match = ["party-rush", "the-climb", "category-pick", "rush-1", "rush-2", "rush-3", "rush-4",
    "climb-1", "climb-2", "climb-3", "climb-summit", "show-victory",
    "countdown", "question", "lock", "correct", "miss", "streak",
    "captain-lock", "fifty-fifty", "second-chance", "swap", "checkpoint", "round-win"];
  const expectedMatch = match.map(key => "audio/match/" + key + ".mp3").sort();
  assert(JSON.stringify(files.filter(file => file.startsWith("audio/match/")).sort()) === JSON.stringify(expectedMatch),
    "The match audio folder must contain exactly the approved music and effects");
  const expected = plan(bank()).map(({ file }) => "audio/leda/" + file).sort();
  assert(JSON.stringify(audio) === JSON.stringify(expected), "Leda must cover the active bank without shipping a catalogue");

  assert(
    JSON.stringify([...files].sort()) === JSON.stringify([...builtFiles].sort()),
    "Build result and on-disk distribution inventory differ"
  );

  const requiredFiles = [
    "index.html",
    "terms.html",
    "privacy.html",
    "legal.css",
    "manifest.webmanifest",
    "sw.js",
    "app.js",
    "client-updates.js",
    "patch.json",
    "party-rush.js",
    "party-history.js",
    "party-competition.js",
    "party-competition.css",
    "party-collection.css",
    "party-social.css",
    "party-social.js",
    "server-membership.js",
    "the-climb.js",
    "party-rush.css",
    "social-auth-guard.css",
    "voice-answers.js",
    "voice-player.js",
    "match-audio.js",
    "sound-controls.js",
    "sound-controls.css",
    "leda-host.js",
    "runtime-config.js",
    "styles.css",
    "vendor/supabase.js",
    "vendor/discord-embedded-app-sdk.js",
    "icons/trivia-rush-192.png",
    "icons/trivia-rush-512.png",
    "icons/trivia-rush-header-logo.png"
  ];

  for (const requiredFile of requiredFiles) {
    assert(files.includes(requiredFile), `Distribution is missing required asset ${requiredFile}`);
  }

  const forbiddenFiles = files.filter(isForbiddenDistributionPath);
  assert(
    forbiddenFiles.length === 0,
    `Distribution contains forbidden files: ${forbiddenFiles.join(", ")}`
  );

  await assertLocalReferencesExist(files);
  await checkPlayerPolicies();
  await checkAppBranding();

  const wrangler = JSON.parse(await readFile(path.join(ROOT_DIR, "wrangler.jsonc"), "utf8"));
  assert(
    wrangler?.assets?.directory === "./dist",
    "wrangler.jsonc must deploy only ./dist"
  );

  const packageJson = JSON.parse(await readFile(path.join(ROOT_DIR, "package.json"), "utf8"));
  assert(
    packageJson?.scripts?.["build:cloudflare"] === "node scripts/build-cloudflare.mjs",
    "package.json is missing the expected build:cloudflare command"
  );
  assert(
    packageJson?.scripts?.["test:cloudflare"] === "node scripts/cloudflare-dist-smoke-test.mjs",
    "package.json is missing the expected test:cloudflare command"
  );

  console.log(`Cloudflare distribution verified: ${files.length} files, no forbidden deployment content.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
