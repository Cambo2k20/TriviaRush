import assert from "node:assert/strict";

export async function testGuestOnboardingAndSoloRecovery(db) {
  const { rows: [guest, other] } = await db.query(
    "insert into auth.users(id, is_anonymous) values (gen_random_uuid(), true), (gen_random_uuid(), true) returning id"
  );
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [guest.id]);

  async function asGuest(sql, params = []) {
    await db.exec("set role authenticated");
    try {
      const { rows } = await db.query(sql, params);
      return rows;
    } finally {
      await db.exec("reset role");
    }
  }

  // Match saveProfileUsername's insert/update, filter and returned columns.
  const createProfile = "insert into public.profiles (id, display_name) values ($1, $2) returning id, display_name, account_number";
  const renameProfile = "update public.profiles set display_name = $2 where id = $1 returning id, display_name, account_number";
  const [created] = await asGuest(createProfile, [guest.id, "New Guest"]);
  assert.equal(created.id, guest.id);
  assert.equal(created.display_name, "New Guest");
  assert.ok(Number(created.account_number) > 0);
  const [renamed] = await asGuest(renameProfile, [guest.id, "Renamed Guest"]);
  assert.deepEqual(renamed, { ...created, display_name: "Renamed Guest" });
  await assert.rejects(asGuest(createProfile, [other.id, "Other Guest"]), { code: "42501" });
  await db.query("insert into public.profiles(id, display_name) values ($1, 'Other Guest')", [other.id]);
  assert.deepEqual(await asGuest(renameProfile, [other.id, "Wrong Guest"]), []);
  const writable = await asGuest(`
    select column_name,
           has_column_privilege(current_user, 'public.profiles', column_name, 'INSERT') as insertable,
           has_column_privilege(current_user, 'public.profiles', column_name, 'UPDATE') as updatable
    from information_schema.columns where table_schema = 'public' and table_name = 'profiles' order by column_name
  `);
  assert.deepEqual(writable.filter(c => c.insertable).map(c => c.column_name), ["display_name", "id"]);
  assert.deepEqual(writable.filter(c => c.updatable).map(c => c.column_name), ["display_name"]);

  async function start() {
    const [row] = await asGuest("select public.start_solo_game('rush_60', 'science') as run");
    return row.run;
  }
  async function finish(id) {
    const [row] = await asGuest("select public.finish_solo_game($1) as result", [id]);
    return row.result;
  }
  async function advancePastDeadline(id) {
    await db.query(`update public.game_runs set started_at = now() - interval '61 seconds',
      ends_at = now() - interval '1 second' where id = $1`, [id]);
  }
  async function creditedResult() {
    const { rows: [result] } = await db.query(`
      select (select count(*)::int from public.game_sessions where player_id = $1) as sessions,
             (select count(*)::int from public.global_xp_awards where player_id = $1) as global_awards,
             (select count(*)::int from public.category_xp_awards where player_id = $1) as category_awards,
             (select total_xp::int from public.player_global_progress where player_id = $1) as total_xp,
             (select xp::int from public.player_category_progress where player_id = $1 and category_id = 'science') as science_xp
    `, [guest.id]);
    return result;
  }

  const first = await start();
  const { rows: [key] } = await db.query("select answers ->> correct_index as answer from public.trivia_questions where id = $1", [first.question.question_id]);
  const [{ answer }] = await asGuest("select public.submit_solo_answer($1, 1, $2, gen_random_uuid()) as answer", [first.run_id, first.question.answers.indexOf(key.answer)]);
  assert.ok(answer.points_awarded > 0);
  await assert.rejects(start(), /already has an active game/);
  assert.equal((await creditedResult()).sessions, 0);

  // Disconnect before finish_solo_game. Starting again is the only recovery action.
  await advancePastDeadline(first.run_id);
  const second = await start();
  assert.notEqual(second.run_id, first.run_id);
  const { rows: [original] } = await db.query("select status, completed_session_id from public.game_runs where id = $1", [first.run_id]);
  assert.equal(original.status, "completed", "An overdue answered run must be saved when the next round starts");
  assert.ok(original.completed_session_id);
  const { rows: [session] } = await db.query(`
    select s.played_at = r.ends_at as recorded_at_deadline
    from public.game_runs r join public.game_sessions s on s.id = r.completed_session_id where r.id = $1
  `, [first.run_id]);
  assert.equal(session.recorded_at_deadline, true);
  const [rank] = await asGuest(`select high_score::int, games_played::int from public.get_leaderboard_v2('all', 'science', 20) where is_current_player`);
  assert.deepEqual(rank, { high_score: answer.points_awarded, games_played: 1 });
  const credit = await creditedResult();
  assert.equal(credit.sessions, 1);
  assert.equal(credit.global_awards, 1);
  assert.equal(credit.category_awards, 1);
  assert.ok(credit.total_xp > 0 && credit.science_xp > 0);

  const delayed = await finish(first.run_id);
  assert.equal(delayed.status, "completed");
  assert.equal(delayed.session_id, original.completed_session_id);
  assert.equal(delayed.score, answer.points_awarded);
  assert.deepEqual(await creditedResult(), credit);

  await advancePastDeadline(second.run_id);
  const third = await start();
  assert.notEqual(third.run_id, second.run_id);
  const empty = await finish(second.run_id);
  assert.equal(empty.status, "expired");
  assert.equal(empty.session_id, null);
  assert.deepEqual(await creditedResult(), credit);
  console.log("PASS Guest profile creation and rename, Solo disconnect recovery, idempotent delayed finish and empty expiry");
}
