import { randomUUID } from "node:crypto";

// Each call opens a separate connection to the disposable PostgreSQL instance.
// The first writer holds its changes until PostgreSQL confirms the second writer
// is blocked by it. A pair of sequential successes would miss this regression.
export async function race(sql, first, second) {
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
  if (errors.length) throw new AggregateError(errors, "Concurrent transactions failed");
}

export async function testWalletConcurrency(sql) {
  await testConcurrentClaims(sql);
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

// Complete two real packs on separate connections for the same account.
// The second pack must keep its score even though the first one claimed
// the player's only Daily award. Rush wins have a separate daily slot.
async function testConcurrentClaims(sql) {
  const player = randomUUID();
  const guilds = ["94477101", "94477102"];
  const day = "(statement_timestamp() at time zone 'UTC')::date";
  const identify = `select set_config('request.jwt.claim.sub','${player}',true);`;
  await sql(`
    select trivia_private.set_earnings_enabled(true);
    insert into auth.users(id) values ('${player}');
    insert into public.profiles(id,display_name) values ('${player}','Test daily');
    insert into public.discord_links(user_id,discord_user_id,discord_username)
      values ('${player}','91711173','Test');
    do $setup$
    declare guild text;
    begin
      perform set_config('request.jwt.claim.sub','${player}',true);
      foreach guild in array array['${guilds[0]}','${guilds[1]}'] loop
        perform public.confirm_daily_server_member('${player}','91711173',guild);
        perform public.daily_server_challenge(guild,'start',${day});
        for n in 1..4 loop
          perform public.daily_server_challenge(guild,'answer',${day},n,0);
          perform public.daily_server_challenge(guild,'next',${day},n);
        end loop;
      end loop;
    end $setup$;`);
  const lastAnswer = guild => `
    ${identify}
    set local role authenticated;
    select public.daily_server_challenge('${guild}','answer',${day},5,0);
    reset role;`;
  await race(sql, ...guilds.map(lastAnswer));
  const win = () => `select trivia_private.finish_rewards('${player}','party_rush','${randomUUID()}',
    trivia_private.current_wallet_version(),'{"rush_finish":1,"rush_hit":5,"rush_win":1,"first_win":1}',${day});`;
  await race(sql, win(), win());
  await sql(`
    do $verify$
    declare expected int;
    begin
      select 30 + case when score=5 then 20 else 0 end into strict expected
      from trivia_private.daily_server_attempts where player_id='${player}' and guild_id='${guilds[0]}';
      if (select count(*) from trivia_private.daily_server_attempts where player_id='${player}'
            and finished_at is not null) <> 2
         or (select count(*) from trivia_private.wallet_completions where player_id='${player}'
            and settled_at is not null) <> 4
         or (select count(*) from trivia_private.wallet_entries where player_id='${player}' and reason='daily_finish') <> 1
         or (select count(*) from trivia_private.wallet_entries where player_id='${player}' and reason='first_win') <> 1
         or (select balance from trivia_private.wallets where player_id='${player}') is distinct from expected + 70 + 45
         or exists(select from trivia_private.wallet_discrepancies()) then
        raise exception 'Expected two finished packs, one daily payout, two wins and one first-win bonus';
      end if;
    end $verify$;
    select trivia_private.set_earnings_enabled(false);`);
  console.log("PASS simultaneous Daily finishes in two servers and simultaneous first wins");
}
