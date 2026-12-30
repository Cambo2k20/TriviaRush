import { readFile, readdir } from "node:fs/promises";
import { deepStrictEqual } from "node:assert/strict";
import path from "node:path";
import { JSDOM } from "jsdom";
import {
  createRuntimeConfigSource,
  parseSupabaseStatus,
  startLocalServer
} from "./serve-local.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");

// Compare the deployment sequence by name so hosted migration timestamps
// can be reconciled without loosening the order or completeness check.
const migrations = (await readdir(path.join(ROOT, "supabase", "migrations")))
  .filter(file => /^\d{14}_.+\.sql$/.test(file) && file >= "20261218003511_").sort()
  .map(file => file.slice(15));
const readme = await readFile(path.join(ROOT, "README.md"), "utf8");
const deployment = readme.split("## Database deployment")[1]?.split("\n## ")[0] ?? "";
const names = Array.from(deployment.matchAll(/^\d+\. `(?:\*|\d{14})_([a-z0-9_]+\.sql)`/gm), m => m[1]);
deepStrictEqual(names, migrations, "List each migration from Phase 1 onwards in README deployment order");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const parsed = parseSupabaseStatus([
  'API_URL="http://127.0.0.1:54321"',
  'ANON_KEY="local-public-key"'
].join("\n"));
assert(parsed.supabaseUrl === "http://127.0.0.1:54321", "Local API URL was not parsed");
assert(parsed.supabasePublishableKey === "local-public-key", "Local public key was not parsed");

const localSource = createRuntimeConfigSource(parsed);
assert(localSource.includes('"environment":"local"'), "Injected config is not marked local");
assert(!localSource.includes("kgdnuzasbeavpqharbpf"), "Local config leaked the production project ref");
assert(localSource.includes('"dailyHubEnabled":false'), "Local Dailies must be opt-in");
assert(createRuntimeConfigSource({...parsed,dailyHubEnabled:true}).includes('"dailyHubEnabled":true'), "Isolated local opt-in missing");

const [index, app, runtimeConfig, localSupabaseConfig, gitignore, packageJson] = await Promise.all([
  readFile(path.join(ROOT, "index.html"), "utf8"),
  readFile(path.join(ROOT, "app.js"), "utf8"),
  readFile(path.join(ROOT, "runtime-config.js"), "utf8"),
  readFile(path.join(ROOT, "supabase", "config.toml"), "utf8"),
  readFile(path.join(ROOT, ".gitignore"), "utf8"),
  readFile(path.join(ROOT, "package.json"), "utf8").then(JSON.parse)
]);

assert(index.includes('src="runtime-config.js?v=2"'), "Production page does not load runtime config");
assert(index.indexOf("runtime-config.js") < index.indexOf("app.js"), "Runtime config must load before app.js");
assert(app.includes("window.TRIVIA_RUSH_CONFIG"), "App does not consume runtime config");
assert(!app.includes("https://kgdnuzasbeavpqharbpf.supabase.co"), "App still hardcodes production Supabase");
assert(runtimeConfig.includes("kgdnuzasbeavpqharbpf.supabase.co"), "Production runtime config is incomplete");
assert(
  /\[auth\][\s\S]*enable_anonymous_sign_ins\s*=\s*true/.test(localSupabaseConfig),
  "Local Supabase must allow the temporary player accounts used by Trivia Rush"
);
const localDom = new JSDOM("", { url: "http://127.0.0.1:9000", runScripts: "outside-only" });
localDom.window.eval(runtimeConfig);
assert(
  localDom.window.TRIVIA_RUSH_CONFIG.environment === "local-unconfigured"
    && !localDom.window.TRIVIA_RUSH_CONFIG.supabaseUrl
    && localDom.window.TRIVIA_RUSH_CONFIG.dailyHubEnabled === false,
  "Generic localhost serving must fail closed instead of using production"
);
for (const url of ["https://triviarush.cameron-brown00.workers.dev/", "https://1527828246291550268.discordsays.com/"]) {
  const hosted = new JSDOM("", { url, runScripts: "outside-only" });
  hosted.window.eval(runtimeConfig);
  const config = hosted.window.TRIVIA_RUSH_CONFIG;
  assert(config.environment === "production" && typeof config.dailyHubEnabled === "boolean", "Invalid Dailies flag on " + url);
  assert(config.supabaseUrl === "https://kgdnuzasbeavpqharbpf.supabase.co", "Unexpected hosted project");
  hosted.window.close();
}
assert(gitignore.includes("supabase/.branches/"), "Supabase branch state is not ignored");
assert(gitignore.includes("supabase/.temp/"), "Supabase temporary state is not ignored");
assert(packageJson.scripts["dev:local"] === "node scripts/serve-local.mjs", "Local server command is missing");

process.env.TRIVIA_RUSH_LOCAL_SUPABASE_URL = parsed.supabaseUrl;
process.env.TRIVIA_RUSH_LOCAL_SUPABASE_KEY = parsed.supabasePublishableKey;
const { server, url } = await startLocalServer({ port: 0 });
try {
  const [configResponse, pageResponse] = await Promise.all([
    fetch(`${url}/runtime-config.js?v=2`),
    fetch(`${url}/`)
  ]);
  const servedConfig = await configResponse.text();
  const servedPage = await pageResponse.text();
  assert(configResponse.ok, "Local runtime config request failed");
  assert(configResponse.headers.get("cache-control") === "no-store", "Local config may be cached");
  assert(servedConfig.includes("local-public-key"), "Local server did not inject the local key");
  assert(!servedConfig.includes("kgdnuzasbeavpqharbpf"), "Local server returned production config");
  assert(pageResponse.ok && servedPage.includes("Trivia Rush"), "Local page request failed");
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

console.log(JSON.stringify({ status: "passed", local_api: parsed.supabaseUrl }, null, 2));
