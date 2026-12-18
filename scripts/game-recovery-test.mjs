import assert from "node:assert/strict";

export async function testGameRecovery(db) {
  const { rows: [host, guest, spectator] } = await db.query(`
    with people as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,3) returning id)
    insert into public.profiles(id, display_name) select id, 'Player ' || left(id::text,8) from people
    returning id, account_number`);
  const first = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  async function as(user, expression, params = []) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user.id]);
    await db.exec("set role authenticated");
    try {
      return (await first("select public." + expression + " as data", params)).data;
    } finally {
      await db.exec("reset role");
    }
  }
  const recovery = (p, id = null) => as(p, "get_game_recovery($1)", [id]);
  const leave = (p, room, forfeit = false) => as(p, "leave_live_duel($1,$2)", [room.match_id, forfeit]);
  const join = (room) => as(guest, "join_duel($1)", [room.room_code]);
  const create = () => as(host, "create_duel('science', 60)");
  const settle = () => db.exec("select trivia_private.settle_overdue_live_duels()");
  await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,'test-recovery','Private')",[host.id]);
  assert.equal((await recovery(host)).choose_nickname, true);
  assert.equal((await recovery(guest)).choose_nickname, false);
  await as(host, "keep_game_alias()");
  assert.equal((await recovery(host)).choose_nickname, false);
  assert.equal((await first("select share_handle_since from public.discord_links where user_id=$1",[host.id])).share_handle_since,null);

  const solo = await as(spectator,"start_solo_game('rush_60','science')");
  const keySolo = await first("select answers ->> correct_index as answer from public.trivia_questions where id=$1",[solo.question.question_id]);
  const answer = await as(spectator,"submit_solo_answer($1,1,$2,gen_random_uuid())",[solo.run_id,solo.question.answers.indexOf(keySolo.answer)]);
  const { solo: restored } = await recovery(spectator);
  assert.equal(restored.run_id,solo.run_id);
  assert.equal(restored.ends_at,solo.ends_at);
  assert.equal(restored.score,answer.points_awarded);
  assert.equal(restored.questions_answered,1);
  assert.equal(restored.category_id,"science");
  assert.equal((await recovery(guest)).solo,null);
  await db.query("update public.game_runs set next_question_at=now() where id=$1",[solo.run_id]);
  const next = await as(spectator,"get_current_solo_question($1)",[solo.run_id]);
  assert.equal(next.question.position,2);
  assert.equal(next.ends_at,solo.ends_at);
  await db.query("update public.game_runs set started_at=now()-interval '62 seconds', ends_at=now()-interval '2 seconds' where id=$1",[solo.run_id]);
  assert.equal((await recovery(spectator)).solo,null);

  const countdown = await create();
  assert.equal((await recovery(host,countdown.match_id)).duel.status,"waiting");
  assert.equal((await recovery(guest,countdown.match_id)).duel,null);
  await join(countdown);
  assert.equal((await recovery(guest)).duel.is_host,false);
  assert.equal((await leave(guest,countdown)).status,"cancelled");
  assert.equal((await recovery(host,countdown.match_id)).duel,null);
  const forced = await create();
  await join(forced);
  async function play(room) {
    await db.query(`update public.duel_matches set status='active', starts_at=now()-interval '5 seconds',
      ends_at=now()+interval '55 seconds' where id=$1`,[room.match_id]);
    await db.query(`update public.duel_players set current_question_started_at=now()-interval '1 second'
      where match_id=$1`,[room.match_id]);
    const {question}=await as(host,"get_duel_state($1)",[room.match_id]);
    const key=await first("select answers ->> correct_index as answer from public.trivia_questions where id=$1",[question.question_id]);
    const hit=await as(host,"submit_duel_answer($1,1,$2,gen_random_uuid())",[room.match_id,question.answers.indexOf(key.answer)]);
    assert.ok(hit.points_awarded>0);
  }
  await play(forced);
  await assert.rejects(leave(spectator,forced,true),/unavailable/);
  assert.equal((await leave(host,forced)).status,"confirm_forfeit");
  const lost=await leave(host,forced,true);
  assert.equal(lost.winner_id,guest.id);
  assert.equal(lost.result_reason,"forfeit");
  assert.equal((await leave(guest,forced,true)).status,"completed");
  assert.equal((await as(host,"get_duel_state($1)",[forced.match_id])).self.outcome,"forfeit");
  assert.equal((await first("select outcome from public.get_duel_match_history_v2() where match_id=$1",[forced.match_id])).outcome,"forfeit");
  assert.equal((await recovery(host,forced.match_id)).duel,null);
  const timed = await create();
  await join(timed);
  await play(timed);
  await settle();
  assert.equal((await recovery(host)).duel.match_id,timed.match_id);
  await db.query(`update public.duel_players set last_seen_at=now()-interval '30 seconds'
    where match_id=$1 and player_id=$2`,[timed.match_id,host.id]);
  await db.query(`update public.duel_matches set starts_at=now()-interval '62 seconds',
    ends_at=now()-interval '2 seconds' where id=$1`,[timed.match_id]);
  await settle();
  await settle();
  assert.deepEqual(await first(`select winner_id, result_reason, completed_at=ends_at as on_time
    from public.duel_matches where id=$1`,[timed.match_id]), {winner_id:host.id,result_reason:"score",on_time:true});
  for (const room of [timed, forced, countdown]) {
    const {sessions} = await first("select count(*)::int as sessions from public.game_sessions where duel_match_id=$1",[room.match_id]);
    assert.equal(sessions,room===countdown ? 0 : 2);
  }
  const stale = await create();
  await db.query("update public.duel_matches set waiting_expires_at=now()-interval '1 second' where id=$1",[stale.match_id]);
  await settle();
  assert.equal((await first("select status from public.duel_matches where id=$1",[stale.match_id])).status,"cancelled");
  const turn = await as(host,"create_turn_challenge('science',60,$1)",[guest.account_number]);
  await assert.rejects(leave(host,turn,true),/unavailable/);
  assert.equal((await recovery(host)).duel.match_format,"turn_based");
  await db.exec("set role anon");
  try {
    await assert.rejects(db.query("select public.get_game_recovery()"),{code:"42501"});
    await assert.rejects(db.query("select public.leave_live_duel($1,true)",[timed.match_id]),{code:"42501"});
  } finally { await db.exec("reset role"); }
  console.log("PASS Solo and duel recovery, explicit forfeit, stale connection, timed settlement, alias choice and access checks");
}
