import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const coins = [0, 2, 4, 7, 10, 15, 20, 30, 40, 50, 65, 85, 150];

// Exercise the existing party RPC, including its deadlines and captain checks.
// The test only changes time, never the roster, scores, winners or prize step.
export async function testWalletPartyRewards(db) {
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  await db.exec("begin");
  try {
    const guild = "81176543810";
    const { rows: players } = await db.query(`
      with people as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,5) returning id)
      insert into public.profiles(id, display_name) select id, 'Reward' || row_number() over () from people returning id`);
    const [host, guest, third, fourth, spectator] = players;
    const pair = [host, guest], team = players.slice(0, 4);
    for (const [i, p] of players.entries()) {
      p.client = randomUUID();
      const discord = String(717348210 + i);
      await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,$2,'Test')", [p.id, discord]);
      await db.query("select public.confirm_daily_server_member($1,$2,$3)", [p.id, discord, guild]);
    }
    let room, run;
    const call = async (player, action = "view", state, pick = null) => {
      await db.query("select set_config('request.jwt.claim.sub',$1,true)", [player.id]);
      await db.exec("set local role authenticated");
      const { result } = await one("select public.party_rush($1,$2,$3,$4,$5,$6) as result",
        [guild, room, player.client, "v2:" + action, state?.step ?? null, pick]);
      await db.exec("reset role");
      assert.doesNotMatch(JSON.stringify(result), /"wallet_(inputs|left|run_id|version)"/);
      if (result.players) assert.doesNotMatch(JSON.stringify(result.players), /"(reward|coin_preview|balance|transactions)":/);
      return result;
    };
    const refreshRun = async () => {
      const row = await one("select wallet_run_id as id from trivia_private.party_rooms where instance_id=$1", [room]);
      assert.ok(row.id);
      assert.notEqual(run, row.id);
      run = row.id;
    };
    const start = async (mode, roster) => {
      room = randomUUID();
      let s;
      for (const player of roster) {
        s = await call(player, "join");
        player.seat = s.me;
      }
      const vote = mode === "climb" ? 1 : 0;
      s = await call(host, "mode", s, vote);
      const first = await call(host, roster.length === 1 ? "solo" : "start", s, vote);
      await refreshRun();
      return first;
    };
    const tick = async (player = host) => {
      await db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1", [room]);
      return call(player);
    };
    const correct = async state => {
      const { answer } = await one(`select cards->(case when phase='question' then (qno-1)%3 else qno-1 end)->>'answer' as answer
        from trivia_private.party_rooms where instance_id=$1`, [room]);
      const index = state.question.options.indexOf(answer);
      assert.ok(index >= 0);
      return index;
    };
    const check = async (mode, expected) => {
      const { rows } = await db.query(`select c.player_id, c.mode, c.settled_at is not null as settled,
        coalesce(sum(e.amount),0)::int as total, count(e.id)::int as receipts
        from trivia_private.wallet_completions c left join trivia_private.wallet_entries e
          on e.player_id=c.player_id and e.source_id=c.run_id
        where c.run_id=$1 group by c.player_id,c.mode,c.settled_at`, [run]);
      assert.equal(rows.length, expected.length, mode);
      for (const [player, total] of expected) {
        const row = rows.find(item => item.player_id === player.id);
        assert.equal(row.mode, mode);
        assert.ok(row.settled);
        assert.equal(row.total, total, mode);
        if (mode.includes("climb") || !total) assert.equal(row.receipts, Number(total > 0));
      }
    };
    const checkReceipt = (state, total) => {
      assert.equal(state.phase, "final");
      assert.equal(state.coins_enabled, undefined);
      assert.equal(state.reward.total, total);
      assert.equal(state.reward.pending, false);
      assert.equal(state.reward.items.reduce((sum, item) => sum + item.amount, 0), total);
      if (total === 0) assert.deepEqual(state.reward.items, []);
    };
    const lock = async (s, player, hit = true) => {
      const choice = ((await correct(s)) + Number(!hit)) % 3;
      const selected = await call(player, "suggest", s, choice);
      assert.equal(selected.mine, choice);
      return call(player, "lock", selected, choice);
    };

    // A running R1 game keeps its original zero-coin rules after activation.
    let s = await start("climb", [host]);
    await db.exec("select trivia_private.set_earnings_enabled(true)");
    await lock(s, host);
    s = await tick();
    assert.equal(s.coin_preview, undefined);
    assert.equal(s.coins_enabled, undefined);
    assert.equal((await call(host, "bank", s)).reward, undefined);
    await check("solo_climb", [[host, 0]]);

    // Branch the same real solo game at each decision, then restore and climb on.
    s = await start("climb", [host]);
    for (let n = 1; n <= 12; n++) {
      assert.equal(s.number, n);
      assert.equal(s.coins_enabled, true);
      const safe = n > 8 ? 40 : n > 4 ? 10 : 0;
      assert.deepEqual(s.coin_preview, { bank: coins[n - 1], safe, target: coins[n], eligible: n > 1 });
      await check("solo_climb", []);
      if (n > 1) {
        await db.exec("savepoint bank");
        checkReceipt(await call(host, "bank", s), coins[n - 1]);
        checkReceipt(await call(host, "bank", s), coins[n - 1]);
        await check("solo_climb", [[host, coins[n - 1]]]);
        if (n === 12) {
          const { played, titles } = await one(`select facts->'played_final' as played,
            trivia_private.run_titles(player_id,run_id) as titles from trivia_private.achievement_events
            where player_id=$1 and run_id=$2`, [host.id, run]);
          assert.equal(played, false, "Banking before an answer is not playing the final");
          assert(titles.some(t => t.id === "ach_safe"));
        }
        await db.exec("rollback to bank; release bank");
      }
      if (n === 12) {
        await db.exec("savepoint protected");
        const retry = await lock(await call(host, "chance", s), host, false);
        assert.equal(retry.phase, "question");
        checkReceipt(await call(host, "bank", retry), coins[11]);
        const { played, titles } = await one(`select facts->'played_final' as played,
          trivia_private.run_titles(player_id,run_id) as titles from trivia_private.achievement_events
          where player_id=$1 and run_id=$2`, [host.id, run]);
        assert.equal(played, true, "A protected miss is a real attempt even if the captain then banks");
        assert(!titles.some(t => t.id === "ach_near"));
        await db.exec("rollback to protected; release protected");
      }
      await db.exec("savepoint miss");
      const missed = await lock(s, host, false);
      assert.equal(missed.climb.result, "miss");
      assert.equal(missed.achievements, undefined, "Keep achievements out of the reveal");
      await check("solo_climb", [[host, safe]]);
      const loss = await tick();
      checkReceipt(loss, safe);
      if (n === 12) assert(loss.achievements.titles.some(t => t.id === "ach_near"));
      if (safe === 0) assert.equal(loss.reward.notice, "no_checkpoint");
      await check("solo_climb", [[host, safe]]);
      await db.exec("rollback to miss; release miss");
      await lock(s, host);
      s = await tick();
    }
    checkReceipt(s, 150);
    assert(s.achievements.titles.some(t => t.id === "ach_clean"));
    await check("solo_climb", [[host, 150]]);

    // Every teammate receives the full summit. No intermediate or duplicate
    // credit for a lifeline, a protected miss or a repeated decision.
    s = await start("climb", team);
    const watching = await call(spectator, "join");
    assert.equal(watching.coin_preview, undefined);
    assert.equal(watching.coins_enabled, undefined);
    await db.exec("savepoint invalid_lock");
    await assert.rejects(call(host, "lock", s, 0), { code: "PT409" });
    await db.exec("rollback to invalid_lock; release invalid_lock");
    assert.equal((await call(host)).coin_preview.eligible, false);
    await check("climb", []);
    for (let n = 1; n <= 12; n++) {
      const captain = team[(n - 1) % team.length];
      if (n === 1) {
        s = await call(captain, "swap", s);
        assert.equal(s.coin_preview.eligible, true);
      }
      if (n === 2) s = await call(captain, "fifty", s);
      if (n === 3) {
        s = await call(captain, "chance", s);
        s = await lock(s, captain, false);
        assert.equal(s.phase, "question");
      }
      await check("climb", []);
      await lock(s, captain);
      s = await tick();
    }
    assert.equal(s.climb.result, "summit");
    for (const p of team) checkReceipt(await call(p), 150);
    assert.equal((await call(spectator)).reward, undefined);
    assert.equal((await call(spectator)).achievements, undefined);
    for (const player of team) {
      const { titles } = (await call(player)).achievements;
      assert.equal(titles.some(t => t.id === "ach_king"), player !== host, "Only announce a first summit");
      assert(!titles.some(t => t.id === "ach_clean"));
    }
    await check("climb", team.map(p => [p, 150]));

    // A valid suggestion survives a reconnect. A quiet player and a player
    // who explicitly leaves then rejoins receive no payout.
    s = await start("climb", team);
    await call(host, "suggest", s, await correct(s));
    await call(host, "leave", s);
    await call(third, "suggest", s, await correct(s));
    third.client = randomUUID();
    const resumed = await call(third, "join");
    assert.equal(resumed.coin_preview.eligible, true);
    assert.equal(resumed.coin_preview.left, undefined);
    s = await call(guest);
    assert.equal(s.picker, guest.seat);
    assert.equal((await tick(guest)).climb.result, "hit"); // unique team lead
    s = await tick(guest);
    const rejoined = await call(host, "join");
    assert.equal(rejoined.coin_preview.eligible, false);
    assert.equal(rejoined.coin_preview.left, true);
    assert.equal(rejoined.coins_enabled, undefined);
    // A handover immediately before banking must count the new captain's action.
    await db.query(`update trivia_private.party_seats set seen=clock_timestamp()-interval '20 seconds'
      where room_id=(select id from trivia_private.party_rooms where instance_id=$1) and player_id=$2`, [room, third.id]);
    checkReceipt(await call(fourth, "bank", s), 2);
    const voiceOnly = await call(guest);
    checkReceipt(voiceOnly, 0);
    assert.equal(voiceOnly.reward.notice, "voice_only");
    assert.equal(voiceOnly.achievements, undefined);
    assert.equal((await call(host)).achievements, undefined);
    assert.equal((await call(third)).achievements.goals.goals.length, 3);
    assert.equal((await call(host)).reward.notice, "left");
    await check("climb", [[host, 0], [guest, 0], [third, 2], [fourth, 2]]);

    s = await start("climb", pair);
    for (let n = 1; n <= 4; n++) {
      const captain = n % 2 ? host : guest;
      await call(captain, "suggest", s, await correct(s));
      assert.equal((await tick()).climb.result, "hit"); // captain at timeout
      s = await tick();
    }
    assert.equal((await tick()).climb.result, "timeout");
    await check("climb", [[host, 10], [guest, 10]]);

    // Keep both timers equal for shared fastest answers. Use the real score
    // and round winner to test a sweep, a tied rematch and a zero draw.
    const rush = async (startState, answers) => {
      let state = startState;
      for (let i = 0; i < 40 && state.phase !== "final"; i++) {
        if (state.phase === "question") {
          assert.equal(state.coins_enabled, true);
          const right = await correct(state);
          await db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()+interval '16 seconds' where instance_id=$1", [room]);
          for (const [player, hit] of answers(state.number)) {
            const pick = (right + Number(!hit)) % 3;
            await call(player, "answer", state, pick);
            await call(player, "answer", state, pick);
          }
        }
        state = await tick();
      }
      assert.equal(state.phase, "final");
      assert.equal(state.coins_enabled, undefined);
      return state;
    };
    s = await rush(await start("rush", pair), n => n <= 3 ? [[host, true], [guest, false]] : [[host, true]]);
    assert.equal(s.number, 6);
    checkReceipt(s, 72);
    assert.deepEqual(s.reward.items, [
      { reason: "rush_finish", amount: 20, units: 1 },
      { reason: "rush_hit", amount: 12, units: 6 },
      { reason: "rush_win", amount: 15, units: 1 },
      { reason: "first_win", amount: 25, units: 1 }
    ]);
    checkReceipt(await call(guest), 20);
    await check("party_rush", [[host, 72], [guest, 20]]);
    await call(guest, "again", s);
    s = await call(host, "again", s);
    await refreshRun();
    s = await rush(s, () => [[host, true], [guest, true]]);
    assert.equal(s.number, 9);
    checkReceipt(s, 53);
    checkReceipt(await call(guest), 78);
    await check("party_rush", [[host, 53], [guest, 78]]);

    s = await rush(await start("rush", team), n => [
      [host, false], [guest, false], ...(n <= 5 ? [[third, false]] : []), ...(n <= 4 ? [[fourth, false]] : [])
    ]);
    checkReceipt(s, 20);
    await check("party_rush", [[host, 20], [guest, 20], [third, 20], [fourth, 0]]);
    assert.equal((await call(fourth)).reward.notice, "participation");
    await call(fourth, "leave", s);
    assert.equal((await call(fourth, "join")).reward.notice, "participation");
    s = await rush(await start("rush", [host]), n => n <= 5 ? [[host, true]] : []);
    checkReceipt(s, 10);
    await check("solo_rush", [[host, 10]]);
    s = await call(host, "again", s);
    await refreshRun();
    s = await rush(s, n => n <= 4 ? [[host, true]] : []);
    checkReceipt(s, 0);
    assert.equal(s.reward.notice, "participation");
    await check("solo_rush", [[host, 0]]);
    assert.equal(await one("select * from trivia_private.wallet_discrepancies()"), undefined);
    console.log("PASS Party Rush payouts, participation, rematches, all Climb banks, misses, retries and summits");
  } finally {
    await db.exec("rollback");
  }
}
