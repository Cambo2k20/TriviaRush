import assert from "node:assert/strict";

export async function testSoloQuestionOrder(db) {
  const players = await db.query("insert into auth.users(id) values (gen_random_uuid()), (gen_random_uuid()) returning id");
  const [newPlayer, returningPlayer] = players.rows.map(row => row.id);
  await db.query("insert into public.profiles(id, display_name) values ($1, 'Solo Rookie'), ($2, 'Solo Veteran')", [newPlayer, returningPlayer]);

  async function playerQuery(sql, args = []) {
    await db.exec("set role authenticated");
    try {
      const result = await db.query(sql, args);
      return result.rows[0].payload;
    } finally {
      await db.exec("reset role");
    }
  }

  async function start(player, category = "mythology") {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [player]);
    return playerQuery("select public.start_solo_game('rush_60', $1) as payload", [category]);
  }

  async function submit(runId, question, correct) {
    const { rows: [key] } = await db.query("select answers ->> correct_index as answer from public.trivia_questions where id = $1", [question.question_id]);
    const choice = correct ? question.answers.indexOf(key.answer) : (question.answers.indexOf(key.answer) + 1) % 3;
    const answer = await playerQuery("select public.submit_solo_answer($1, $2, $3, gen_random_uuid()) as payload", [runId, question.position, choice]);
    assert.equal(answer.is_correct, correct);
  }

  // Advance the local fixture's timers, then use the same next/finish calls as the game.
  async function next(runId) {
    await db.query("update public.game_runs set next_question_at = clock_timestamp() where id = $1", [runId]);
    const state = await playerQuery("select public.get_current_solo_question($1) as payload", [runId]);
    assert.equal(state.status, "active");
    return state.question;
  }

  async function finish(runId) {
    await db.query("update public.game_runs set started_at = now() - interval '61 seconds', ends_at = now() - interval '1 second' where id = $1", [runId]);
    const result = await playerQuery("select public.finish_solo_game($1) as payload", [runId]);
    assert.equal(result.status, "completed");
  }

  async function deck(runId) {
    const result = await db.query("select question_id::int as id from public.game_run_questions where run_id = $1 order by position", [runId]);
    return result.rows.map(row => row.id);
  }

  const first = await start(newPlayer);
  const answered = new Set();
  let question = first.question;
  for (let i = 0; i < 3; i++) {
    answered.add(question.question_id);
    await submit(first.run_id, question, i !== 1);
    if (i < 2) question = await next(first.run_id);
  }
  await finish(first.run_id);
  const replay = await start(newPlayer);
  const replayIds = await deck(replay.run_id);
  assert.equal(answered.size, 3);
  assert.equal(replayIds.length, 80);
  assert.equal(new Set(replayIds).size, replayIds.length);
  assert.ok(replayIds.every(id => !answered.has(id)), "Replay must exclude every previous answer while fresh questions remain");

  // The returning player answered all but one in Online and passed the last. Their opponent answered that last one.
  const { rows: [match] } = await db.query(`
    insert into public.duel_matches(room_code, host_id, guest_id, game_mode, category_id)
    values ('DRAWTEST', $1, $2, 'rush_60', 'mythology') returning id`, [returningPlayer, newPlayer]);
  await db.query("insert into public.duel_players(match_id, player_id, player_role) values ($1, $2, 'host'), ($1, $3, 'guest')", [match.id, returningPlayer, newPlayer]);
  const { rows: bank } = await db.query("select id::int as id from public.trivia_questions where category_id = 'mythology' and is_active order by id");
  const lastId = bank.at(-1).id;
  await db.query(`
    insert into public.duel_answers(match_id, player_id, position, question_id, request_id, selected_index, is_correct, response_ms, points_awarded, answered_at)
    select $1, $2, pos, id, gen_random_uuid(), case when id <> $3 then (correct_index + 1) % 3 end,
           false, 400, 0, now() - interval '2 days' + pos * interval '1 minute'
    from (select id, correct_index, row_number() over (order by id) as pos
          from public.trivia_questions where category_id = 'mythology' and is_active) q`, [match.id, returningPlayer, lastId]);
  await db.query(`
    insert into public.duel_answers(match_id, player_id, position, question_id, request_id, selected_index, is_correct, response_ms, points_awarded)
    select $1, $2, $4, id, gen_random_uuid(), correct_index, true, 400, 100 from public.trivia_questions where id = $3`, [match.id, newPlayer, lastId, bank.length]);

  async function coverage() {
    const result = await playerQuery("select public.get_my_category_progression() as payload");
    return result.categories.find(category => category.category_id === "mythology").distinct_questions_answered;
  }

  const nearComplete = await start(returningPlayer);
  assert.equal(await coverage(), bank.length - 1);
  assert.equal(nearComplete.question.question_id, lastId, "The sole unanswered question must be first");
  await submit(nearComplete.run_id, nearComplete.question, false);
  assert.equal(await coverage(), bank.length);
  const oldest = await next(nearComplete.run_id);
  assert.ok(bank.slice(0, 10).some(q => q.id === oldest.question_id), "Repeat within the oldest group");
  await submit(nearComplete.run_id, oldest, true);
  await finish(nearComplete.run_id);

  const completedBank = await start(returningPlayer);
  const repeats = await deck(completedBank.run_id);
  const expected = bank.map(q => q.id).filter(id => id !== oldest.question_id && id !== lastId);
  for (let i = 0; i < 80; i += 10) {
    assert.deepEqual(new Set(repeats.slice(i, i + 10)), new Set(expected.slice(i, i + 10)),
      "Each group must contain the least recent remaining answers across Solo and Online");
  }
  await submit(completedBank.run_id, completedBank.question, true);
  await finish(completedBank.run_id);
  const mixed = await start(returningPlayer, "mixed");
  const mythology = new Set(bank.map(q => q.id));
  assert.ok((await deck(mixed.run_id)).every(id => !mythology.has(id)), "Mixed rounds must prioritize unanswered questions across categories");
  console.log("PASS Solo selection: 0/80 replay repeats after 3 answers, full category coverage, shuffled replay groups and mixed rounds");
}
