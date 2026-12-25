import assert from "node:assert/strict";

// Start and finish through the existing RPCs. Only advance the test clocks,
// simulate an unversioned run and publish a new rule in the rolled-back fixture.
export async function testWalletGameEvents(db) {
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  await db.exec("begin");
  try {
    const { rows: players } = await db.query(`
      with people as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,5) returning id)
      insert into public.profiles(id, display_name) select id, 'Coins' || row_number() over () from people
      returning id, account_number, gen_random_uuid() as client`);
    const [host, guest, third, fourth, spectator] = players;
    const pair = [host, guest];
    const team = [host, guest, third, fourth];
    const guild = "811223344556";
    const rpc = async (p, call, args = []) => {
      await db.query("select set_config('request.jwt.claim.sub',$1,true)", [p.id]);
      await db.exec("set local role authenticated");
      const { result } = await one("select public." + call + " as result", args);
      assert.doesNotMatch(JSON.stringify(result), /"wallet_(version|run_id)"/);
      await db.exec("reset role");
      return result;
    };
    // Confirm neither player role can write the rule stamp or the opaque run key.
    const { rows: writable } = await db.query(`
      select attrelid::regclass, attname from pg_attribute
      where attrelid in ('public.game_runs'::regclass, 'public.duel_matches'::regclass,
        'trivia_private.daily_server_attempts'::regclass, 'trivia_private.party_rooms'::regclass)
        and attname in ('wallet_version', 'wallet_run_id')
        and (has_column_privilege('authenticated', attrelid, attname, 'insert,update')
          or has_column_privilege('anon', attrelid, attname, 'insert,update'))`);
    assert.deepEqual(writable, []);
    const { version } = await one("select trivia_private.current_wallet_version() as version");
    const check = async (id, mode, people, rules = version) => {
      assert.ok(id, "Run ID required");
      const { rows } = await db.query(`select player_id, mode, rule_version, settled_at is not null as settled
        from trivia_private.wallet_completions where run_id=$1 order by player_id`, [id]);
      assert.deepEqual(rows, people.map(p => p.id).sort().map(player_id =>
        ({ player_id, mode, rule_version: rules, settled: true })), mode);
    };

    for (const legacy of [true, false]) {
      const { run_id } = await rpc(host, "start_solo_game('rush_60','sport')");
      if (legacy) await db.query("update public.game_runs set wallet_version=null where id=$1", [run_id]);
      await rpc(host, "submit_solo_answer($1,1,0,gen_random_uuid())", [run_id]);
      await db.query(`update public.game_runs set started_at=now()-interval '61 seconds',
        ends_at=now()-interval '1 second' where id=$1`, [run_id]);
      await rpc(host, "finish_solo_game($1)", [run_id]);
      await rpc(host, "finish_solo_game($1)", [run_id]);
      await check(run_id, "solo", legacy ? [] : [host]);
    }

    const duelVersion = async id => (await one("select wallet_version from public.duel_matches where id=$1", [id])).wallet_version;
    // A countdown or second turn in progress during migration must stay unversioned.
    for (const legacy of [true, false]) {
      const live = await rpc(host, "create_duel('science',60)");
      assert.equal(await duelVersion(live.match_id), null);
      await rpc(guest, "join_duel($1)", [live.room_code]);
      assert.equal(await duelVersion(live.match_id), version);
      if (legacy) await db.query("update public.duel_matches set wallet_version=null where id=$1", [live.match_id]);
      await db.query(`update public.duel_matches set status='active', starts_at=now()-interval '61 seconds',
        ends_at=now()-interval '1 second' where id=$1`, [live.match_id]);
      await db.exec("select trivia_private.settle_overdue_live_duels()");
      await check(live.match_id, "live_duel", legacy ? [] : pair);

      const turn = await rpc(host, "create_turn_challenge('science',30,$1)", [guest.account_number]);
      assert.equal(await duelVersion(turn.match_id), version);
      const finishTurn = async player => {
        await db.query(`update public.duel_players set round_starts_at=now()-interval '31 seconds',
          round_ends_at=now()-interval '1 second' where match_id=$1 and player_id=$2`, [turn.match_id, player.id]);
        await rpc(player, "get_turn_challenge_state($1)", [turn.match_id]);
      };
      if (legacy) await db.query("update public.duel_matches set wallet_version=null where id=$1", [turn.match_id]);
      await finishTurn(host);
      await check(turn.match_id, "turn_based", []);
      await rpc(guest, "start_turn_challenge($1)", [turn.match_id]);
      await finishTurn(guest);
      await check(turn.match_id, "turn_based", legacy ? [] : pair);
    }

    for (const [i, p] of players.entries()) {
      const discord = String(71314100 + i);
      await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,$2,'Test')", [p.id, discord]);
      await db.query("select public.confirm_daily_server_member($1,$2,$3)", [p.id, discord, guild]);
    }
    const daily = (act, n = null) => rpc(host,
      "daily_server_challenge($1,$2,(now() at time zone 'UTC')::date,$3,0)", [guild, act, n]);
    await daily("start");
    const { id: attempt } = await one("select wallet_run_id as id from trivia_private.daily_server_attempts where player_id=$1", [host.id]);
    await daily("start");
    for (let n = 1; n <= 5; n++) {
      if (n > 1) await daily("next", n - 1);
      await check(attempt, "daily", []);
      await daily("answer", n);
    }
    await daily("answer", 5);
    await check(attempt, "daily", [host]);

    const party = (p, action, state, pick = null) => rpc(p, "party_rush($1,'wallet',$2,$3,$4,$5)",
      [guild, p.client, "v2:" + action, state?.step ?? null, pick]);
    const room = () => one("select wallet_run_id as id, wallet_version from trivia_private.party_rooms where guild_id=$1", [guild]);
    const tick = async () => {
      await db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where guild_id=$1", [guild]);
      return party(host, "view");
    };
    const race = async (mode, roster) => {
      const { id } = await room();
      // Time out every round so a tied race lasts all nine questions.
      for (let i = 0; i < 32 && state.phase !== "final"; i++) state = await tick();
      assert.equal(state.phase, "final");
      await check(id, mode, roster);
      return party(host, "back", state);
    };
    let state = await party(host, "join");
    state = await party(host, "solo", state, 0);
    state = await race("solo_rush", [host]);
    state = await party(host, "mode", state, 1);
    state = await party(host, "solo", state, 1);
    const solo = await room();
    assert.equal(solo.wallet_version, version);
    await party(spectator, "join");
    await tick();
    await check(solo.id, "solo_climb", [host]); // Terminal reveal, before polling the final.
    state = await tick();
    await check(solo.id, "solo_climb", [host]);
    state = await party(host, "back", state);
    await party(spectator, "watch", await party(spectator, "view"));
    for (const p of team.slice(1)) await party(p, "join");
    state = await party(host, "start", state, 0);
    state = await race("party_rush", team);
    state = await party(host, "mode", state, 1);
    state = await party(host, "start", state, 1);
    const climb = await room();
    const { answer } = await one(`select cards->0->>'answer' as answer from trivia_private.party_rooms where guild_id=$1`, [guild]);
    const choice = state.question.options.indexOf(answer);
    await party(host, "suggest", state, choice);
    await party(host, "lock", state, choice);
    state = await tick();
    await check(climb.id, "climb", []);
    await db.query("insert into trivia_private.wallet_rules(version,rates) values ($1,'{}')", [version + 1]);
    state = await party(guest, "bank", state);
    await check(climb.id, "climb", team);
    for (const p of team) state = await party(p, "again", state);
    const rematch = await room();
    assert.notEqual(rematch.id, climb.id);
    assert.equal(rematch.wallet_version, version + 1);
    await db.query("update trivia_private.party_seats set seen=now()-interval '20 seconds' where player_id=$1", [fourth.id]);
    await tick();
    await check(rematch.id, "climb", team, version + 1);
    assert.deepEqual(await rpc(host, "get_my_wallet()"), { balance: 0, pending: false, transactions: [] });
    console.log("PASS Wallet game starts, all eight completion paths, old games, version rollover, spectator and disconnection");
  } finally {
    await db.exec("rollback");
  }
}
