import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function testWalletStorage(db) {
  const a = randomUUID(), b = randomUUID(), guest = randomUUID();
  const run = randomUUID(), purchase = randomUUID();
  const scalar = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0];
  async function rejects(fn, code) {
    await db.exec("savepoint wallet_failure");
    try {
      await assert.rejects(fn, { code });
    } finally {
      await db.exec("rollback to wallet_failure; release wallet_failure");
    }
  }
  const post = (player, kind, source, reason, amount, adjusts = null) =>
    scalar("select trivia_private.post_wallet_entry($1,$2,$3,$4,$5,1,$6)",
      [player, kind, source, reason, amount, adjusts]);
  const balance = () => scalar("select balance::int from trivia_private.wallets where player_id=$1", [a]);
  const reconcile = () => scalar("select count(*)::int from trivia_private.wallet_discrepancies()");

  await db.exec("begin");
  try {
    await db.query("insert into auth.users(id,is_anonymous) values ($1,false),($2,false),($3,true)", [a,b,guest]);
    await db.query("insert into public.profiles(id,display_name) values ($1,'Ari'),($2,'Tess'),($3,'Guest')", [a,b,guest]);
    assert.equal(await scalar("select trivia_private.current_wallet_version()"), 1);
    assert.deepEqual(await scalar("select rates from trivia_private.wallet_rules where version=1"), {});
    for (const rates of ['[]','{"bad":-1}','{"bad":1.5}','{"bad":"10"}','{"bad key":1}']) {
      await rejects(() => db.query("insert into trivia_private.wallet_rules(version,rates) values(2,$1)",[rates]),"23514");
    }
    await rejects(() => db.exec("update trivia_private.wallet_rules set rates='{}'"), "PT409");
    await rejects(() => db.exec("delete from trivia_private.wallet_rules"), "PT409");
    await rejects(() => post(guest,"reward",run,"win",1), "PT403");
    for (const role of ["anon","authenticated","service_role"]) {
      await db.exec("set local role " + role);
      for (const table of ["wallets","wallet_entries","wallet_rules"]) {
        await rejects(() => db.exec("select * from trivia_private." + table), "42501");
      }
      await rejects(() => post(a,"reward",run,"win",1), "42501");
      await rejects(() => db.exec("update trivia_private.wallets set balance=999"), "42501");
      await db.exec("reset role");
    }
    const earned = await post(a,"reward",run,"finish",180);
    assert.equal(await post(a,"reward",run,"finish",180), earned);
    await rejects(() => post(a,"reward",run,"finish",181), "PT409");
    await post(a,"reward",run,"win",25);
    await post(b,"reward",run,"finish",180);
    assert.equal(await balance(), 205);
    const receipt = await post(a,"purchase",purchase,"mint",-200);
    assert.equal(await post(a,"purchase",purchase,"mint",-200), receipt);
    await rejects(() => post(a,"purchase",purchase,"blue",-200), "PT409");
    await rejects(() => post(a,"purchase",randomUUID(),"frame",-10), "PT409");
    await rejects(() => post(a,"purchase",randomUUID(),"frame",5), "23514");
    await rejects(() => post(a,"reward",randomUUID(),"finish",-1), "23514");
    await rejects(() => post(a,"adjustment",randomUUID(),"refund",1), "23514");
    await rejects(() => post(b,"adjustment",randomUUID(),"refund",200,receipt), "23503");
    assert.equal(await balance(), 5);
    await post(a,"adjustment",randomUUID(),"refund",200,receipt);
    assert.equal(await balance(), 205);
    await rejects(() => db.exec("update trivia_private.wallet_entries set amount=10"), "PT409");
    await rejects(() => db.exec("delete from trivia_private.wallet_entries"), "PT409");
    assert.equal(await reconcile(), 0);
    await db.query("update trivia_private.wallets set balance=0 where player_id=$1", [a]);
    assert.equal(await reconcile(), 1);
    await db.query("delete from auth.users where id=$1", [a]);
    assert.equal(await reconcile(), 0);
    assert.equal(await scalar("select count(*)::int from trivia_private.wallet_entries where player_id=$1",[a]),0);
    assert.equal(await scalar("select balance::int from trivia_private.wallets where player_id=$1",[b]),180);
  } finally {
    await db.exec("rollback");
  }
}
