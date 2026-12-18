import assert from "node:assert/strict";

export async function testDuelAdmission(db) {
  const { rows: players } = await db.query(`
    with people as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,3) returning id)
    insert into public.profiles(id, display_name) select id, 'Duel' || row_number() over () from people
    returning id, account_number
  `);
  const [host, guest, other] = players;
  async function as(player, sql, params = []) {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [player.id]);
    await db.exec("set role authenticated");
    try {
      return (await db.query(sql, params)).rows[0]?.result;
    } finally {
      await db.exec("reset role");
    }
  }
  const create = player => as(player, "select public.create_duel() as result");
  const page=(user,format="all",opponent=null,last=null)=>as(user,
    "select public.get_duel_history_page($1,$2,$3,$4) result",
    [opponent,format,last?.played_at??null,last?.match_id??null]);
  await db.exec("set role anon");
  try {await assert.rejects(db.query("select public.get_duel_history_page()"),{code:"42501"});}
  finally {await db.exec("reset role");}
  await assert.rejects(page(host,"bad"),{code:"22023"});
  await assert.rejects(page(host,"all",null,{match_id:host.id}),{code:"22023"});
  await db.exec("begin");
  try {
    // Equal timestamps span pages. The timestamp alone cannot be the cursor.
    await db.query(`with games as (
      insert into public.duel_matches(room_code,host_id,guest_id,game_mode,category_id,match_format,status,completed_at)
      select 'HIST'||lpad(i::text,4,'0'),$1,$2,'rush_60','science',
        case when i%2=0 then 'live' else 'turn_based' end,
        case when i>37 then 'cancelled' else 'completed' end,now()-interval '1 minute'
      from generate_series(1,38) i returning id,room_code
    ) insert into public.duel_players(match_id,player_id,player_role,outcome)
      select id,$1,'host',(array['win','loss','draw','forfeit'])[1+((right(room_code,4)::int-1)%4)] from games
      union all select id,$2,'guest','draw' from games`,[host.id,guest.id]);
    let data=await page(host);
    assert.deepEqual([data.total,data.wins,data.draws,data.losses,data.matches.length],[37,10,9,18,5]);
    const ids=[];
    for (;;) {
      ids.push(...data.matches.map(m=>m.match_id));
      if (!data.more) break;
      assert.ok(ids.length<37);
      data=await page(host,"all",null,data.matches.at(-1));
      assert.equal(data.total,37);
    }
    assert.equal(new Set(ids).size,37);
    assert.deepEqual(ids,[...ids].sort().reverse());
    assert.equal((await page(host,"live")).total,18);
    assert.equal((await page(host,"turn_based",guest.account_number)).total,19);
    assert.equal((await page(host,"all",other.account_number)).total,0);
    assert.equal((await page(other)).total,0);
    assert.equal((await page(guest)).draws,37);
    console.log("PASS Private lifetime duel totals, forfeits, cancelled matches, account filters and eight stable pages");
  } finally {await db.exec("rollback");}
  const join = (player, room) => as(player, "select public.join_duel($1) as result", [room.room_code]);
  async function expire(room, status) {
    await db.query(`update public.duel_matches set status = $2, starts_at = now() - interval '62 seconds',
      ends_at = now() - interval '2 seconds' where id = $1`, [room.match_id, status]);
  }
  async function assertSettled(room) {
    const { rows: [result] } = await db.query(`
      select dm.status, dm.completed_at = dm.ends_at as on_time,
        (select count(*)::int from public.game_sessions s where s.duel_match_id = dm.id) as sessions
      from public.duel_matches dm where dm.id = $1`, [room.match_id]);
    assert.deepEqual(result, { status: "completed", on_time: true, sessions: 2 });
  }
  const first = await create(host);
  const waiting = await create(other);
  await join(guest, first);
  await assert.rejects(create(host), /active duel/);
  await assert.rejects(join(guest, waiting), /active duel/);
  await expire(first, "countdown");
  const next = await create(host);
  await assertSettled(first);
  await join(guest, next);
  await expire(next, "active");
  await join(guest, waiting);
  await assertSettled(next);
  await assertSettled(first);
  const live = await as(guest, "select public.get_duel_state($1) as result", [waiting.match_id]);
  assert.equal(live.opponent.score, 0, "Live participants retain the live scoreboard");

  await expire(waiting, "active");
  const turn = await as(guest, "select public.create_turn_challenge('science', 30, $1) as result", [host.account_number]);
  await assertSettled(waiting);
  const turnState = player => as(player, "select public.get_turn_challenge_state($1) as result", [turn.match_id]);
  async function playTurn(player, correct) {
    await db.query(`update public.duel_players set round_starts_at = now() - interval '1 second',
      current_question_started_at = now() - interval '1 second', round_ends_at = now() + interval '29 seconds'
      where match_id = $1 and player_id = $2`, [turn.match_id, player.id]);
    const { question } = await turnState(player);
    const { rows: [key] } = await db.query("select answers ->> correct_index as answer from public.trivia_questions where id = $1", [question.question_id]);
    const answer = await as(player, "select public.submit_turn_challenge_answer($1, 1, $2, gen_random_uuid()) as result",
      [turn.match_id, correct ? question.answers.indexOf(key.answer) : (question.answers.indexOf(key.answer) + 1) % 3]);
    assert.equal(answer.is_correct, correct);
    await db.query(`update public.duel_players set round_starts_at = now() - interval '31 seconds',
      round_ends_at = now() - interval '1 second' where match_id = $1 and player_id = $2`, [turn.match_id, player.id]);
    return turnState(player);
  }

  const afterHost = await playTurn(guest, true);
  assert.ok(afterHost.self.score > 0);
  assert.equal(afterHost.status, "awaiting_response");
  const privateReview = p => as(p, "select public.get_round_review($1,'duel') as result",[turn.match_id]);
  assert.equal((await privateReview(guest)).length, 1);
  assert.deepEqual(await privateReview(host), []);
  const before = await turnState(host);
  assert.equal(before.opponent.score, null);
  assert.equal(before.opponent.questions_answered, null);
  await assert.rejects(as(host, "select public.get_duel_state($1) as result", [turn.match_id]), /not available/);
  const historySql = "select count(*)::int as result from public.get_duel_match_history_v2() where match_id = $1";
  assert.equal(await as(host, historySql, [turn.match_id]), 0);
  assert.equal(await as(host, "select count(*)::int as result from public.duel_live_progress where match_id = $1", [turn.match_id]), 0);
  await as(host, "select public.start_turn_challenge($1) as result", [turn.match_id]);
  assert.equal((await turnState(host)).opponent.score, null);
  const afterBoth = await playTurn(host, false);
  assert.equal(afterBoth.status, "completed");
  assert.equal(afterBoth.opponent.score, afterHost.self.score);
  assert.equal((await turnState(guest)).opponent.score, 0);
  assert.equal(await as(host, historySql, [turn.match_id]), 1);

  await db.query(`insert into public.discord_links(discord_user_id, user_id, discord_username, discord_handle)
    values ('test-1', $1, 'Display Name', 'unique.name'), ('test-2', $2, 'Legacy Name', null)`, [host.id, guest.id]);
  const handle = { username: "unique.name", display_name: "Display Name" };
  assert.deepEqual(await as(host, "select public.get_my_discord_identity() as result"), handle);
  assert.equal(await as(other, "select public.get_my_discord_identity() as result"), null);
  for (const format of ["all", "live", "turn_based"]) {
    const { rows } = await db.query("select * from public.get_duel_leaderboard_v2($1)", [format]);
    assert.equal(rows.find(r => r.account_number === host.account_number).discord_identity, null);
    assert.equal(rows.find(r => r.account_number === guest.account_number).discord_identity, null);
  }
  await db.query(`insert into public.game_sessions(player_id, questions_answered, correct_answers, incorrect_answers,
    score, category) values ($1,1,1,0,100,'science')`, [host.id]);
  const ownRank = await as(host, "select discord_identity as result from public.get_my_leaderboard_rank_v2('today','science')");
  assert.equal(ownRank, null);
  await db.exec("set role anon");
  try {
    const { rows } = await db.query("select discord_identity from public.get_leaderboard_v2('all', 'science', 100) where account_number = $1", [host.account_number]);
    assert.equal(rows[0].discord_identity, null);
    await assert.rejects(db.query("select * from public.discord_links"), { code: "42501" });
    await assert.rejects(db.query("select public.get_my_discord_identity()"), { code: "42501" });
  } finally { await db.exec("reset role"); }


  const share = (value) => as(host, "select public.set_discord_visibility($1)", [value]);
  await assert.rejects(share("wrong.handle"));
  await share(handle.username);
  for (const rpc of ["get_duel_leaderboard_v2()", "get_leaderboard_v2('all','science',100)"]) {
    await db.exec("set role anon");
    try {
      const { rows } = await db.query(`select discord_identity from public.${rpc} where account_number=$1`,[host.account_number]);
      assert.deepEqual(rows[0].discord_identity,{username:handle.username});
    } finally { await db.exec("reset role"); }
  }
  await share(null);
  assert.equal((await as(host,"select public.get_player_privacy() result")).shared,false);
  await share(handle.username);
  await db.query("update public.discord_links set discord_handle='new.handle' where user_id=$1",[host.id]);
  assert.equal((await as(host,"select public.get_player_privacy() result")).shared,false);

  // The real auth.users cascade must preserve the opponent's match summary.
  const getHistory=()=>as(guest,"select row_to_json(h) as result from public.get_duel_match_history_v2() h where match_id=$1",[turn.match_id]);
  const original=await getHistory();
  await db.query("delete from auth.users where id=$1",[host.id]);
  assert.deepEqual(await getHistory(),{...original,opponent_display_name:"Deleted player",opponent_account_number:null});
  const deleted=(await page(guest,"turn_based")).matches.find(m=>m.match_id===turn.match_id);
  assert.equal(deleted.opponent_display_name,"Deleted player");
  assert.equal(deleted.opponent_account_number,null);
  assert.equal(deleted.opponent_score,original.opponent_score);
  assert.equal((await db.query("select count(*)::int n from public.discord_links where user_id=$1",[host.id])).rows[0].n,0);
  await db.query("delete from auth.users where id=$1",[guest.id]);
  assert.equal((await db.query("select count(*)::int n from trivia_private.departed_scores where match_id=$1",[turn.match_id])).rows[0].n,0);
}
