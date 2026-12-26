// Optional local replay with separate PostgreSQL sessions. With PostgreSQL 17
// initdb and pg_ctl on PATH, in a disposable checkout after npm ci:
//   npm install --no-save pg@8.23.1
//   R5E_NATIVE=1 node --test scripts/r5e/clients.test.mjs
// Never accept a database URL, existing cluster or caller-supplied port.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

const host = "127.0.0.1";
async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, host, resolve));
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

export async function nativeDatabase() {
  const port = await freePort();
  const folder = mkdtempSync(join(tmpdir(), "trivia-r5e-"));
  const data = join(folder, "data");
  const secret = join(folder, "password");
  const password = randomUUID();
  const ctl = (...args) => execFileSync("pg_ctl", ["-D", data, "-w", ...args]);
  let started = false, pool;
  let active = 0, peak = 0;
  async function close() {
    try {
      await pool?.end();
    } finally {
      if (started) ctl("stop", "-m", "fast");
      rmSync(folder, { force: true, recursive: true });
    }
  }
  try {
    writeFileSync(secret, password + "\n", { mode: 0o600 });
    execFileSync("initdb", ["-D", data, "-U", "postgres", "--auth-host=scram-sha-256",
      "--auth-local=reject", "--pwfile=" + secret, "--no-locale", "-E", "UTF8"]);
    ctl("start", "-l", join(folder, "postgres.log"), "-o",
      `-p ${port} -c listen_addresses=${host} -c unix_socket_directories='' -c wal_level=logical`);
    started = true;
    pool = new pg.Pool({ host, port, password, user: "postgres", database: "postgres", ssl: false,
      max: 17, statement_timeout: 15000, connectionTimeoutMillis: 10000 });
    const { rows: [server] } = await pool.query(`select current_setting('data_directory') path,
      current_setting('listen_addresses') address, inet_server_port() port`);
    assert.equal(realpathSync(server.path), realpathSync(data));
    assert.equal(server.address, host);
    assert.equal(server.port, port);
  } catch (error) {
    await close();
    throw error;
  }

  const query = (sql, args) => pool.query(sql, args);
  return {
    query, exec: query, close,
    port,
    get peak() { return peak; },
    async transaction(run) {
      const client = await pool.connect();
      const execute = (sql, args) => client.query(sql, args);
      try {
        await execute("begin");
        peak = Math.max(peak, ++active);
        try {
          const result = await run({ query: execute, exec: execute });
          await execute("commit");
          return result;
        } catch (error) {
          await execute("rollback");
          throw error;
        } finally {
          active--;
        }
      } finally {
        client.release();
      }
    }
  };
}
