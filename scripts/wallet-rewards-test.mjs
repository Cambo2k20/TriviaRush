import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function testRewardUpgrade(db, migrations) {
  // Apply the exact R2 files to an R1 database with one saved score and a
  // live run. Roll this fixture back, then let the normal fresh install run.
  const [player, other] = [randomUUID(), randomUUID()];
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const select = async (sql, args) => (await one("select " + sql + " as value", args)).value;
  const identify = id => select("set_config('request.jwt.claim.sub',$1,true)", [id]);
  const enable = yes => select("trivia_private.set_earnings_enabled($1)", [yes]);
  const run = async () => {
    const { run_id: id } = await select("public.start_solo_game('rush_60','sport')");
    for (let position = 1; position <= 3; position++) {
      await db.query("update public.game_runs set next_question_at=null where id=$1", [id]);
      await select("public.get_current_solo_question($1)", [id]);
      await select("public.submit_solo_answer($1,$2,1,gen_random_uuid())", [id, position]);
    }
    return id;
  };
  const finish = async id => {
    await db.query("update public.game_runs set started_at=now()-interval '61 seconds', ends_at=now()-interval '1 second' where id=$1", [id]);
    return select("public.finish_solo_game($1)", [id]);
  };
  const previous = () => one(`select
    (select jsonb_agg(s) from public.game_sessions s where s.player_id=$1) scores,
    (select jsonb_agg(g) from public.player_global_progress g where g.player_id=$1) xp,
    (select jsonb_agg(c) from public.player_category_progress c where c.player_id=$1) categories,
    public.get_my_wallet() wallet`, [player]);

  await db.exec("begin");
  try {
    await db.query("insert into auth.users(id) values ($1),($2)", [player, other]);
    await db.query("insert into public.profiles(id,display_name) values ($1,'Wallet A'),($2,'Wallet B')", [player, other]);
    await identify(player);
    const saved = await finish(await run());
    assert.ok(saved.session_id);
    const active = await run();
    const before = await previous();
    assert.equal(before.scores.length, 1);
    for (const sql of migrations) await db.exec(sql);
    assert.deepEqual(await previous(), before);
    assert.equal(await enable(false), 1);
    assert.equal(await enable(true), 2);
    assert.equal(await enable(true), 2);
    assert.equal((await finish(active)).reward, undefined);
    assert.equal((await select("public.finish_solo_game($1)", [saved.run_id])).reward, undefined);
    const paying = await run();
    assert.equal(await enable(false), 3);
    assert.equal((await finish(paying)).reward.total, 10);
    assert.equal((await finish(await run())).reward, undefined);
    assert.equal((await select("public.get_my_wallet()")).balance, 10);

    const { rows: grants } = await db.query(`
      select r, p.proname from unnest(array['anon','authenticated','service_role']) r
      cross join pg_proc p where p.pronamespace='trivia_private'::regnamespace
        and p.proname in ('set_earnings_enabled','finish_rewards','reward_fields','record_party_rewards',
          'record_daily_rewards','record_solo_rewards','record_duel_rewards','finish_solo_game',
          'get_duel_state','get_turn_challenge_state','daily_server_state','daily_server_summary')
        and has_function_privilege(r,p.oid,'execute')`);
    assert.deepEqual(grants, []);
    const version = await enable(true);
    assert.equal(version, 4);
    const rush = async (id, won, day = "2026-12-25") => {
      const units = { rush_finish: 1, rush_hit: 5, ...(won && { rush_win: 1, first_win: 1 }) };
      await db.query("select trivia_private.finish_rewards($1,'party_rush',$2,$3,$4,$5)",
        [player, id, version, units, day]);
    };
    // A failed first win keeps the daily claim. No partial awards can show
    // in another game or be taken by the next winner during recovery.
    await db.exec(`
      create function pg_temp.stop_win() returns trigger language plpgsql as $$
      begin
        if new.reason='rush_win' then raise exception 'Injected failure'; end if;
        return new;
      end $$;
      create trigger interrupt_win before insert on trivia_private.wallet_entries
        for each row execute function pg_temp.stop_win();`);
    const first = randomUUID();
    const receipt = id => select("trivia_private.reward_fields($1,'participation')", [id]);
    await rush(first, true);
    assert.deepEqual(await receipt(first), { reward: { pending: true, total: 0, items: [] } });
    await db.exec("drop trigger interrupt_win on trivia_private.wallet_entries");
    const second = randomUUID();
    await rush(second, true);
    assert.equal((await receipt(second)).reward.total, 45);
    await db.query("update trivia_private.wallet_completions set retry_at=now()-interval '1 minute' where run_id=$1", [first]);
    await db.exec("select trivia_private.retry_wallet_completions()");
    assert.equal((await receipt(first)).reward.total, 70);
    await rush(first, true, "2026-12-26");
    for (let i = 0; i < 3; i++) await rush(randomUUID(), false);
    assert.equal((await select("public.get_my_wallet()")).balance, 10 + 205);
    const tomorrow = randomUUID();
    await rush(tomorrow, true, "2026-12-26");
    assert.equal((await receipt(tomorrow)).reward.total, 70);
    await identify(other);
    assert.deepEqual(await receipt(first), {});
    assert.equal((await select("public.get_my_wallet()")).balance, 0);
    assert.equal(await one("select * from trivia_private.wallet_discrepancies()"), undefined);
    console.log("PASS R1 upgrade, score and XP preservation, activation, pause, private receipts, first-win retry and UTC rollover");
  } finally {
    await db.exec("rollback");
  }
}
