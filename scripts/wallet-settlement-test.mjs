import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function testWalletSettlement(db) {
  const a = randomUUID(), b = randomUUID(), guest = randomUUID();
  const run = randomUUID();
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const finish = (player, id, version, units = {}) =>
    db.query("select trivia_private.complete_wallet_run($1,'solo',$2,$3,$4)", [player,id,version,JSON.stringify(units)]);
  const read = async player => {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [player]);
    await db.exec("set local role authenticated");
    const { wallet } = await one("select public.get_my_wallet() wallet");
    await db.exec("reset role");
    return wallet;
  };
  const empty = { balance: 0, pending: false, transactions: [] };
  const job = () => one(`select attempts, last_error_code, settled_at is not null as settled,
    retry_at is not null as retry from trivia_private.wallet_completions where player_id=$1 and run_id=$2`, [a,run]);
  async function denied(fn, code) {
    await db.exec("savepoint wallet_denied");
    try {
      await assert.rejects(fn, { code });
    } finally {
      await db.exec("rollback to wallet_denied; release wallet_denied");
    }
  }

  await db.exec("begin");
  try {
    await db.query(`insert into auth.users(id,is_anonymous,email,email_confirmed_at)
      values ($1,false,'wallet@example.test',now()),($2,false,null,null),($3,true,null,null)`, [a,b,guest]);
    await db.query("insert into public.profiles(id,display_name) values ($1,'Ada'),($2,'Ali'),($3,'Guest')", [a,b,guest]);
    assert.deepEqual(await read(a), empty);
    await denied(() => read(""), "P0001");
    await denied(() => read(guest), "P0001");
    await db.exec("set local role anon");
    await denied(() => db.exec("select public.get_my_wallet()"), "42501");
    await db.exec("reset role; set local role authenticated");
    await denied(() => db.query("select public.get_my_wallet($1::uuid)",[b]), "42883");
    await denied(() => db.exec("select * from trivia_private.wallet_completions"), "42501");
    await denied(() => finish(a, run, 1), "42501");
    await denied(() => db.exec("select trivia_private.retry_wallet_completions()"), "42501");
    await db.exec("reset role");
    await finish(guest, run, 1);
    await finish(a, run, null);
    assert.equal(await one("select 1 from trivia_private.wallet_completions where run_id=$1",[run]),undefined);

    // Fail the second posting after the first succeeded. Its sibling must roll
    // back too, leaving only one pending completion for the scheduled retry.
    await db.exec(`
      insert into trivia_private.wallet_rules(version,rates) values (2,'{"finish":20,"hit":2}');
      create function pg_temp.fail_wallet_hit() returns trigger language plpgsql as $$
      begin
        if new.reason='hit' then raise exception 'Simulated interruption'; end if;
        return new;
      end $$;
      create trigger fail_wallet_hit before insert on trivia_private.wallet_entries
        for each row execute function pg_temp.fail_wallet_hit();
    `);
    await finish(a,run,2,{finish:1,hit:4});
    assert.deepEqual(await job(), {attempts:1,last_error_code:"P0001",settled:false,retry:true});
    assert.deepEqual(await read(a), {...empty,pending:true});
    assert.deepEqual(await read(b), empty);
    await db.exec("drop trigger fail_wallet_hit on trivia_private.wallet_entries");
    await db.exec(`insert into trivia_private.wallet_rules(version,rates) values (3,'{"finish":500}')`);
    await finish(a,run,3,{finish:2});
    await db.exec("select trivia_private.retry_wallet_completions()");
    assert.equal((await job()).attempts,1, "Do not retry early or replace the original award");
    await db.query("update trivia_private.wallet_completions set retry_at=now()-interval '1 minute' where run_id=$1",[run]);
    await db.exec("select trivia_private.retry_wallet_completions(); select trivia_private.retry_wallet_completions()");
    await finish(a,run,2,{finish:1,hit:4});
    assert.deepEqual(await job(), {attempts:2,last_error_code:null,settled:true,retry:false});
    const paid = await read(a);
    assert.equal(paid.balance,28);
    assert.equal(paid.pending,false);
    assert.deepEqual(paid.transactions.map(t => t.amount).sort((x,y) => x-y), [8,20]);
    assert.deepEqual(Object.keys(paid.transactions[0]).sort(), ["amount","created_at","id","reason"]);
    assert.deepEqual(await read(b),empty);
    await finish(b,run,2);
    assert.deepEqual(await read(b), empty);
    assert.ok((await one("select settled_at from trivia_private.wallet_completions where player_id=$1",[b])).settled_at);
    for (let i=0; i<10; i++) await finish(a,randomUUID(),2,{hit:1});
    const recent = await read(a);
    assert.equal(recent.balance,48);
    assert.equal(recent.transactions.length,10);
    assert.ok(recent.transactions.every(t => t.amount===2));
    assert.equal(await one("select * from trivia_private.wallet_discrepancies()"),undefined);

    await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,'812305042','Wallet')",[a]);
    const { reference } = await one("insert into trivia_private.account_requests(player_id,action) values ($1,'unlink') returning reference",[a]);
    await db.query("select trivia_private.complete_unlink($1)",[reference]);
    assert.deepEqual(await read(a),recent);
    await db.query("delete from auth.users where id=$1",[a]);
    await denied(() => read(a), "P0001");
    for (const table of ["wallets","wallet_entries","wallet_completions"]) {
      assert.equal(await one("select 1 from trivia_private."+table+" where player_id=$1",[a]),undefined);
    }
    console.log("PASS private wallet, zero awards, interrupted multi-credit recovery, retries, unlink and deletion");
  } finally {
    await db.exec("rollback");
  }
}
