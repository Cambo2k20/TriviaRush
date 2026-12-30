import assert from "node:assert/strict";

// Use the public game actions and the production settlement triggers. The
// fixture controls the clocks and reads dealt cards to choose hits or misses.
export async function testWalletIndividualRewards(db) {
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const play = async (player, call, args = []) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [player.id]);
    await db.exec("set local role authenticated");
    const { result } = await one("select public." + call + " as result", args);
    await db.exec("reset role");
    return result;
  };
  const receipt = (result, total, rewards = {}, notice) => {
    const items = Object.entries(rewards).map(([reason, amount]) => ({ reason, amount, units: 1 }));
    assert.deepEqual(result.reward, { total, pending: false, items, ...(!total && {notice}) });
  };
  const check = async (player, id, mode, coins) => {
    const row = await one(`select c.mode, c.settled_at is not null as settled,
      coalesce(sum(e.amount),0)::int as coins
      from trivia_private.wallet_completions c
      left join trivia_private.wallet_entries e on e.player_id=c.player_id and e.source_id=c.run_id
      where c.player_id=$1 and c.run_id=$2 group by c.mode,c.settled_at`, [player.id, id]);
    assert.deepEqual(row, { mode, settled: true, coins });
  };

  await db.exec("begin");
  try {
    const { rows: grants } = await db.query(`select role_name from (values ('anon'),('authenticated')) roles(role_name)
      where has_column_privilege(role_name, 'public.duel_players', 'wallet_turn_timeout', 'select,insert,update')
         or has_function_privilege(role_name, 'trivia_private.record_duel_rewards(public.duel_matches)', 'execute')`);
    assert.deepEqual(grants, []);
    const { rows: [host, guest] } = await db.query(`
      with people as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,2) returning id)
      insert into public.profiles(id, display_name) select id, 'Player' || row_number() over () from people
      returning id, account_number`);
    // Enabling payments mid-game must leave that run on the zero rate.
    const solo = async (picks, coins, enable = false) => {
      const { run_id: id } = await play(host, "start_solo_game('rush_60','sport')");
      if (enable) await db.exec("select trivia_private.set_earnings_enabled(true)");
      for (const [i, pick] of picks.entries()) {
        await db.query("update public.game_runs set next_question_at=null where id=$1", [id]);
        await play(host, "get_current_solo_question($1)", [id]);
        await play(host, "submit_solo_answer($1,$2,$3,gen_random_uuid())", [id, i+1, pick]);
      }
      await db.query(`update public.game_runs set started_at=now()-interval '61 seconds',
        ends_at=now()-interval '1 second' where id=$1`, [id]);
      // A late submission can finalise a game but cannot add an eligible answer.
      await play(host, "submit_solo_answer($1,$2,0,gen_random_uuid())", [id, picks.length+1]);
      await check(host, id, "solo", coins);
      const result = await play(host, "finish_solo_game($1)", [id]);
      assert.equal(!!result.achievements, picks.filter(x => x !== null).length >= 3);
      if (enable) assert.equal(result.reward, undefined);
      else receipt(result, coins, coins ? { solo_finish: 10 } : {}, "solo_minimum");
      await check(host, id, "solo", coins);
    };
    await solo([0, 1, 2], 0, true);
    await solo([0, null, 1], 0);
    await solo([0, null, 1, 2], 10);

    // A timed-out card has a stored choice but no submitted answer. Simulate
    // several servers to check that only an eligible pack uses the daily award.
    for (const [player, discord] of [[host, "81112121"], [guest, "81112122"]]) {
      await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,$2,'Test')",
        [player.id, discord]);
    }
    const daily = async (player, guild, submitted, coins) => {
      await db.query("select public.confirm_daily_server_member($1,$2,$3)",
        [player.id, player === host ? "81112121" : "81112122", guild]);
      const action = (kind, pos = null, pick = null) => play(player,
        "daily_server_challenge($1,$2,(statement_timestamp() at time zone 'UTC')::date,$3,$4)",
        [guild, kind, pos, pick]);
      let state = await action("start");
      assert.equal(state.reward, undefined);
      const { id, questions } = await one(`select a.wallet_run_id as id, q.questions
        from trivia_private.daily_server_attempts a join trivia_private.daily_server_challenges q
        using(guild_id,challenge_day) where a.guild_id=$1 and a.player_id=$2`, [guild, player.id]);
      for (let n = 1; n <= 5; n++) {
        if (n > 1) state = await action("next", n-1);
        if (n > submitted) {
          await db.query(`update trivia_private.daily_server_attempts set opened_at=now()-interval '16 seconds'
            where guild_id=$1 and player_id=$2`, [guild, player.id]);
        }
        state = await action("answer", n, state.question.options.indexOf(questions[n-1].correct_answer));
      }
      assert.equal(state.score, submitted);
      assert.equal(!!state.achievements, coins > 0);
      assert.equal(state.achievements?.goals?.payouts, coins > 0 ? false : undefined);
      assert.doesNotMatch(JSON.stringify(state.board), /achievements/);
      receipt(state, coins, coins === 50 ? { daily_finish: 30, daily_perfect: 20 } : coins ? { daily_finish: 30 } : {},
        submitted >= 3 ? "already_paid" : "participation");
      assert.doesNotMatch(JSON.stringify(state.board), /"reward"|"wallet/);
      assert.deepEqual((await action("answer", 5, 0)).reward, state.reward);
      await check(player, id, "daily", coins);
    };
    await daily(host, "933322211", 2, 0);
    await daily(host, "933322212", 3, 30);
    await daily(host, "933322213", 5, 0);
    await daily(guest, "933322211", 2, 0);
    await daily(guest, "933322213", 5, 50);
    await daily(guest, "933322212", 5, 0);
    // The first eligible server owns the day, even if the first finish was ineligible.
    for (const [p, expected] of [[host,0],[guest,1]]) {
      const state = await play(p, "rush_collection('{}'::jsonb)");
      assert.equal(state.counts.portrait_solar_eclipse, expected);
    }

    const duel = async (turn, hostPicks, guestPicks, winner, forfeit = false) => {
      const game = turn ? await play(host, "create_turn_challenge('science',30,$1)", [guest.account_number])
        : await play(host, "create_duel('science',30)");
      const id = game.match_id;
      const state = player => play(player, turn ? "get_turn_challenge_state($1)" : "get_duel_state($1)", [id]);
      if (!turn) {
        await play(guest, "join_duel($1)", [game.room_code]);
        await db.query(`update public.duel_matches set starts_at=now()-interval '1 second',
          ends_at=now()+interval '29 seconds' where id=$1`, [id]);
      }
      const round = async (player, picks) => {
        if (turn) {
          if (player === guest) await play(guest, "start_turn_challenge($1)", [id]);
          await db.query(`update public.duel_players set round_starts_at=now()-interval '1 second',
            round_ends_at=now()+interval '29 seconds' where match_id=$1 and player_id=$2`, [id, player.id]);
        }
        for (const [i, pick] of picks.entries()) {
          await db.query("update public.duel_players set next_question_at=null where match_id=$1 and player_id=$2",
            [id, player.id]);
          const { question, reward } = await state(player);
          assert.equal(reward, undefined);
          if (pick === "timeout") break;
          const { answer } = await one("select card->>'answer' as answer from public.duel_match_questions where match_id=$1 and position=$2",
            [id, i+1]);
          const key = question.answers.indexOf(answer);
          assert.ok(key >= 0);
          const choice = pick === "pass" ? null : pick === "hit" ? key : (key+1) % 3;
          const submit = turn ? "submit_turn_challenge_answer" : "submit_duel_answer";
          const accepted = await play(player, submit + "($1,$2,$3,gen_random_uuid())", [id, i+1, choice]);
          assert.equal(accepted.is_correct, pick === "hit");
        }
        if (turn) {
          await db.query(`update public.duel_players set round_starts_at=now()-interval '31 seconds',
            round_ends_at=now()-interval '1 second' where match_id=$1 and player_id=$2`, [id, player.id]);
          await state(player);
        }
      };
      await round(host, hostPicks);
      await round(guest, guestPicks);
      if (forfeit) {
        await play(guest, "leave_live_duel($1,true)", [id]);
      } else if (!turn) {
        await db.query(`update public.duel_matches set starts_at=now()-interval '31 seconds',
          ends_at=now()-interval '1 second' where id=$1`, [id]);
        await db.exec("select trivia_private.settle_overdue_live_duels()");
      }
      const mode = turn ? "turn_based" : "live_duel";
      await check(host, id, mode, winner === host ? 20 : 0);
      await check(guest, id, mode, winner === guest ? 20 : 0);
      for (const player of [host, guest]) {
        const result = await state(player);
        assert.equal(result.status, "completed");
        assert.equal(result.opponent.reward, undefined);
        assert.equal(result.opponent.achievements, undefined);
        assert.equal(result.achievements?.goals ?? null, null);
        assert.doesNotMatch(JSON.stringify(result), /"wallet_turn_timeout"/);
        receipt(result, winner === player ? 20 : 0, winner === player ? { duel_win: 20 } : {}, "duel");
      }
      await check(host, id, mode, winner === host ? 20 : 0);
    };
    for (const turn of [false, true]) {
      await duel(turn, ["hit","pass"], ["miss","timeout"], host); // both exactly half
      await duel(turn, ["miss","miss"], ["hit"], guest);
      await duel(turn, ["hit"], ["miss","pass","timeout"], null); // opponent below half
      await duel(turn, ["hit","pass","timeout"], ["miss"], null); // winner below half
      await duel(turn, ["miss"], ["miss"], null); // draw
    }
    await duel(false, ["hit"], ["miss"], null, true);
    const cancelled = await play(host, "create_duel('science',30)");
    await play(host, "cancel_duel($1)", [cancelled.match_id]);
    const expired = await play(host, "create_turn_challenge('science',30,$1)", [guest.account_number]);
    await db.exec("select trivia_private.advance_due_turn_challenges(clock_timestamp()+interval '73 hours')");
    const { status, closed_reason } = await play(host, "get_turn_challenge_state($1)", [expired.match_id]);
    assert.equal(status, "cancelled");
    assert.equal(closed_reason, "expired");
    assert.equal(await one("select 1 from trivia_private.wallet_completions where run_id in ($1, $2)",
      [cancelled.match_id, expired.match_id]), undefined);
    assert.equal(await one("select * from trivia_private.wallet_discrepancies()"), undefined);
    console.log("PASS timed Solo, UTC Daily across servers, both duel formats, passes, timeouts, draws, forfeit and expired invites");
  } finally {
    await db.exec("rollback");
  }
}
