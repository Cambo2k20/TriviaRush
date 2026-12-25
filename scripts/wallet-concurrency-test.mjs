import { randomUUID } from "node:crypto";

// Each call opens a separate connection to the disposable PostgreSQL instance.
// The first writer holds its changes until PostgreSQL confirms the second writer
// is blocked by it. A pair of sequential successes would miss this regression.
async function race(sql, first, second) {
  const waitFor = condition => `
    do $wait$ begin
      while not exists (select from pg_locks where locktype = 'advisory'
        and classid = 64201 and granted and ${condition}) loop
        perform pg_sleep(0.01);
      end loop;
    end $wait$;`;
  const begin = "begin; set local statement_timeout = '15s';";
  const results = await Promise.allSettled([
    sql(`${begin}
      ${first}
      select pg_advisory_xact_lock(64201, 1);
      ${waitFor("objid = 2 and pg_backend_pid() = any(pg_blocking_pids(pid))")}
      commit;`),
    sql(`${begin}
      ${waitFor("objid = 1")}
      select pg_advisory_xact_lock(64201, 2);
      ${second}
      commit;`)
  ]);
  const errors = results.filter(result => result.status === "rejected").map(result => result.reason);
  if (errors.length) throw new AggregateError(errors, "Concurrent wallet transactions failed");
}

export async function testWalletConcurrency(sql) {
  const player = randomUUID();
  const credit = () => `select trivia_private.complete_wallet_run(
    '${player}', 'solo', '${randomUUID()}', 20001, '{"test_reward":1}');`;
  const check = (balance, entries, completions) => sql(`
    do $check$ begin
      if (select balance from trivia_private.wallets where player_id = '${player}') is distinct from ${balance}
        or not exists (select from trivia_private.wallet_entries where player_id = '${player}'
          having count(*) = ${entries} and sum(amount) = ${balance})
        or not exists (select from trivia_private.wallet_completions where player_id = '${player}'
          having count(*) = ${completions} and count(settled_at) = ${completions})
      then raise exception 'Expected ${balance} coins, ${entries} entries and ${completions} settled runs';
      end if;
    end $check$;`);

  await sql(`
    insert into auth.users(id) values ('${player}');
    insert into public.profiles(id, display_name) values ('${player}', 'Wallet test');
    insert into trivia_private.wallet_rules(version, rates) values (20001, '{"test_reward":30}');`);

  const sameRun = credit();
  await race(sql, sameRun, sameRun);
  await check(30, 1, 1);
  await race(sql, credit(), credit());
  await check(90, 3, 3);

  // Both purchases fit the opening balance, but only one may commit.
  const debit = () => `trivia_private.post_wallet_entry(
    '${player}', 'purchase', '${randomUUID()}', 'test_purchase', -70, 20001)`;
  await race(sql, `select ${debit()};`, `
    do $spend$ begin
      perform ${debit()};
      raise exception 'Both purchases succeeded';
    exception when sqlstate 'PT409' then null;
    end $spend$;`);
  await check(20, 4, 3);
  console.log("PASS concurrent wallet retries, independent rewards and competing purchases");
}
