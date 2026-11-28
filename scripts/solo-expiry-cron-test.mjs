import { execFileSync, spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout } from "node:timers/promises";

const root = resolve(import.meta.dirname, "..");
const migrations = readdirSync(resolve(root, "supabase/migrations"))
  .filter(name => name.endsWith(".sql")).sort();
const files = [
  "scripts/test-supabase-bootstrap.sql",
  ...migrations.map(name => `supabase/migrations/${name}`),
  "supabase/seed.sql",
  "scripts/solo-expiry-cron-test.sql"
];
const sql = files.map(file => readFileSync(resolve(root, file), "utf8")).join("\n");
const container = execFileSync("docker", [
  "run", "--rm", "--detach", "--network", "none", "--user", "postgres", "--tmpfs", "/tmp:mode=1777",
  "--entrypoint", "sh", "public.ecr.aws/supabase/postgres:17.6.1.159", "-ec",
  "initdb -A trust -D /tmp/test-db >/dev/null && exec postgres -D /tmp/test-db -k /tmp " +
    "-c wal_level=logical -c shared_preload_libraries=pg_cron -c cron.database_name=postgres -c cron.use_background_workers=on"
], { encoding: "utf8" }).trim();

try {
  const timeout = Date.now() + 30_000;
  while (spawnSync("docker", ["exec", container, "pg_isready", "-h", "/tmp", "-U", "postgres"]).status !== 0) {
    if (Date.now() >= timeout) throw new Error("Local PostgreSQL did not become ready");
    await setTimeout(500);
  }
  console.log("Waiting for the Solo timer to expire and two scheduled executions...");
  execFileSync("docker", ["exec", "-i", container, "psql", "-h", "/tmp", "-U", "postgres", "-d", "postgres", "-Xq", "-v", "ON_ERROR_STOP=1"], {
    input: sql, stdio: ["pipe", "inherit", "inherit"]
  });
} finally {
  execFileSync("docker", ["stop", container], { stdio: "ignore" });
}
