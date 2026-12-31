import assert from "node:assert/strict";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync,readdirSync} from "node:fs";
const db=await PGlite.create();
try {
  await db.exec(readFileSync("scripts/test-supabase-bootstrap.sql","utf8"));
  // Hosted service_role already has BYPASSRLS. Only the disposable fixture needs it.
  await db.exec("alter role service_role bypassrls");
  const migration=readdirSync("supabase/migrations").filter(n=>n.endsWith("_discord_web_confirmations.sql"));
  assert.equal(migration.length,1);
  await db.exec(readFileSync("supabase/migrations/"+migration[0],"utf8"));
  const table="public.discord_web_confirmations";
  for(const role of ["anon","authenticated"]){
    await db.exec("set role "+role);
    for(const action of ["select * from "+table,"insert into "+table+" values(repeat('1',64))","delete from "+table]){
      await assert.rejects(db.exec(action),e=>e.code==="42501");
    }
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  const digest="b".repeat(64);
  await db.query("insert into "+table+"(digest) values($1)",[digest]);
  await assert.rejects(db.query("insert into "+table+"(digest) values($1)",[digest]),e=>e.code==="23505");
  await assert.rejects(db.query("insert into "+table+"(digest) values('arbitrary')"),e=>e.code==="23514");
  await assert.rejects(db.exec("update "+table+" set expires_at=now()"),e=>e.code==="42501");
  const claim=hash=>db.query("delete from "+table+" where digest=$1 and expires_at>now() returning digest",[hash]);
  await db.exec("insert into "+table+" values(repeat('a',64),now()-interval '1 minute')");
  assert.deepEqual((await claim("a".repeat(64))).rows,[]);
  const both=await Promise.all([claim(digest),claim(digest)]);
  assert.deepEqual(both.flatMap(x=>x.rows),[{digest}]);
  console.log("PASS no guest or player access, expiry, uniqueness, single-use service role and no updates");
} finally {await db.close()}
