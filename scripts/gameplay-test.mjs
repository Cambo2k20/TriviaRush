import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Simulate the upgrade, including an old saved card that already has the
// wrong option order. Only the local fixtures have their grades set by hand.
export async function testReviewUpgrade(db, sql) {
  await db.exec("begin");
  try {
    const {rows:[host,guest]} = await db.query(`
      with u as (insert into auth.users(id) values (gen_random_uuid()), (gen_random_uuid()) returning id)
      insert into public.profiles(id,display_name) select id,'Legacy'||row_number() over () from u returning id`);
    const {rows:[run]} = await db.query(`insert into public.game_runs(player_id,game_mode,category_id,started_at,ends_at,status)
      values ($1,'rush_60','mixed',now()-interval '1 minute',now(),'completed') returning id`,[host.id]);
    const {rows:[duel]} = await db.query(`insert into public.duel_matches(room_code,host_id,guest_id,game_mode,category_id,status)
      values ('REVIEWED',$1,$2,'rush_60','mixed','completed') returning id`,[host.id,guest.id]);
    await db.query(`insert into public.duel_players(match_id,player_id,player_role)
      values ($1,$2,'host'),($1,$3,'guest')`,[duel.id,host.id,guest.id]);
    await db.query(`insert into public.game_run_questions(run_id,position,question_id,card)
      select $1,n,q.id,case when n=1 then jsonb_build_object('prompt',q.question_text,
        'options',q.answers,'answer',q.answers->>q.correct_index) end
      from (values (1,'got_023'),(2,'hp_089'),(3,'hp_012')) t(n,k)
      join public.trivia_questions q on q.question_key=k`,[run.id]);
    await db.query(`insert into public.game_run_answers(run_id,position,question_id,request_id,selected_index,is_correct,response_ms,points_awarded)
      select run_id,position,question_id,gen_random_uuid(),
        case position when 1 then (q.correct_index+1)%3 when 2 then q.correct_index end,
        position=1,500,case when position=1 then 150 else 0 end
      from public.game_run_questions d join public.trivia_questions q on d.question_id=q.id where run_id=$1`,[run.id]);
    await db.query(`insert into public.duel_match_questions(match_id,position,question_id)
      select $1,n,q.id from (values (1,'entertainment-090'),(2,'entertainment-095'),(3,'entertainment-097'),(4,'science-040')) t(n,k)
      join public.trivia_questions q on q.question_key=k`,[duel.id]);
    await db.query(`insert into public.duel_answers(match_id,player_id,position,question_id,request_id,selected_index,
        is_correct,response_ms,points_awarded,answered_at)
      select match_id,$2,position,question_id,gen_random_uuid(),case when position=2 then 1 else 0 end,
        position<>1,500,case when position=1 then 0 else 125 end,'2026-07-17 04:00Z'
      from public.duel_match_questions where match_id=$1`,[duel.id,host.id]);
    const read = async (id,format) => (await db.query("select public.get_round_review($1,$2) as result",[id,format])).rows[0].result;
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[host.id]);
    const before = await read(duel.id,"duel");
    assert.ok(before.every(r => (r.choice === r.correct_answer) !== r.is_correct));
    await db.exec(sql);
    const after = await read(duel.id,"duel");
    assert.deepEqual(after.map(r => r.choice),["F. W. Murnau","Blue Note Records","New Jersey","Chloroplasts"]);
    assert.ok(after.every(r => !r.choice_unavailable && (r.choice === r.correct_answer) === r.is_correct));
    assert.deepEqual(after.map(r => [r.is_correct,r.points]),before.map(r => [r.is_correct,r.points]));
    const solo = await read(run.id,"solo");
    assert.deepEqual(solo.map(r => [r.choice_unavailable,r.choice,r.is_correct,r.points]),
      [[true,null,true,150],[true,null,false,0],[false,null,false,0]]);
    await db.exec(`update public.trivia_questions set answers=jsonb_build_array(answers->2,answers->0,answers->1),
      correct_index=(correct_index+1)%3,question_text='Later edit '||question_key
      where question_key in ('got_023','hp_089','hp_012','science-040')`);
    assert.deepEqual(await read(run.id,"solo"),solo);
    assert.deepEqual(await read(duel.id,"duel"),after);
  } finally {
    await db.exec("rollback");
  }
  await db.exec(sql);
  console.log("PASS Archived Duel order, unavailable Solo choices, passes, unchanged grades and later edits");
}

export async function testGameplay(db) {
  const { rows: [host, guest, observer] } = await db.query(`
    with people as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,3) returning id)
    insert into public.profiles(id, display_name) select id, 'Replay' || row_number() over () from people
    returning id, account_number`);
  async function as(person, call, args = []) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [person.id]);
    await db.exec("set role authenticated");
    try { return (await db.query("select public." + call + " result", args)).rows[0].result; }
    finally { await db.exec("reset role"); }
  }
  const review = (person, id, format) => as(person, "get_round_review($1,$2)", [id, format]);
  const correct = async q => {
    assert.equal(q.correct_index, undefined);
    assert.equal(q.correct_answer, undefined);
    const { rows: [bank] } = await db.query("select answers, correct_index from public.trivia_questions where id=$1", [q.question_id]);
    assert.deepEqual([...q.answers].sort(), [...bank.answers].sort());
    return q.answers.indexOf(bank.answers[bank.correct_index]);
  };
  const seen = new Set();
  for (const person of [host, guest]) {
    const { run_id: id, question } = await as(person, "start_solo_game('rush_60','sport')");
    const { rows: [stats] } = await db.query(`
      select count(*)::int as size, count(*) filter (where d.card->'options' <> q.answers)::int as changed
      from public.game_run_questions d join public.trivia_questions q on q.id=d.question_id
      where d.run_id=$1`, [id]);
    assert.equal(stats.size, 80);
    assert.ok(stats.changed > 0 && stats.changed < 80);
    assert.deepEqual((await as(person, "get_current_solo_question($1)",[id])).question, question);
    const key = await correct(question);
    const request = randomUUID();
    const submit = i => as(person,"submit_solo_answer($1,1,$2,$3)", [id, i, request]);
    const first = await submit((key + 1) % 3);
    assert.equal(first.is_correct, false);
    assert.equal(first.correct_answer, question.answers[key]);
    assert.equal(Date.parse(first.next_question_at) - Date.parse(first.server_now), 1500);
    const replay = await submit(key);
    assert.equal(replay.idempotent_replay, true);
    assert.equal(replay.is_correct, false);
    assert.deepEqual(await review(person, id, "solo"), []);
    await db.query("update public.game_runs set next_question_at = now() where id=$1",[id]);
    const second = (await as(person,"get_current_solo_question($1)",[id])).question;
    await as(person,"submit_solo_answer($1,2,null,gen_random_uuid())",[id]);
    seen.add(question.question_id);
    seen.add(second.question_id);
    await db.query("update public.game_runs set started_at=now()-interval '61 seconds',ends_at=now()-interval '1 second' where id=$1",[id]);
    await as(person,"finish_solo_game($1)",[id]);
    const own = await review(person, id, "solo");
    assert.equal(own.length, 2);
    assert.equal(own[0].prompt, question.question);
    assert.equal(own[0].choice, question.answers[(key + 1) % 3]);
    assert.equal(own[0].correct_answer, question.answers[key]);
    assert.equal(own[1].choice, null);
    assert.deepEqual(await review(observer, id, "solo"), []);
  }

  async function checkDeck(room) {
    const { rows } = await db.query("select question_id::int id from public.duel_match_questions where match_id=$1",[room.match_id]);
    assert.equal(rows.length, 80);
    assert.equal(new Set(rows.map(r => r.id)).size, 80);
    assert.ok(rows.every(r => !seen.has(r.id)), "Avoid both players' recent answers and passes");
  }
  const live = await as(host, "create_duel('sport',60)");
  const id = live.match_id;
  await as(guest, "join_duel($1)", [live.room_code]);
  await checkDeck(live);
  await db.query("update public.duel_matches set status='active', starts_at=now()-interval '2 seconds', ends_at=now()+interval '58 seconds' where id=$1",[id]);
  await db.query("update public.duel_players set current_question_started_at=now()-interval '1 second' where match_id=$1",[id]);
  const question = (await as(guest,"get_duel_state($1)",[id])).question;
  assert.deepEqual((await as(host, "get_duel_state($1)",[id])).question, question);
  const key = await correct(question);
  seen.add(question.question_id);
  const answer = (p, i) => as(p, "submit_duel_answer($1,1,$2,gen_random_uuid())", [id, i]);
  assert.equal((await answer(host, key)).is_correct, true);
  assert.equal((await answer(guest, (key + 1) % 3)).is_correct, false);
  assert.deepEqual(await review(guest, id, "duel"), []);
  await as(guest,"leave_live_duel($1,true)",[id]);
  assert.equal((await review(host, id, "duel"))[0].choice, question.answers[key]);
  assert.equal((await review(guest, id, "duel"))[0].choice, question.answers[(key + 1) % 3]);
  assert.deepEqual(await review(observer, id, "duel"), []);
  const turn = await as(host,"create_turn_challenge('sport',60,$1)",[guest.account_number]);
  await checkDeck(turn);
  await db.exec("set role anon");
  try { await assert.rejects(db.query("select public.get_round_review($1,'duel')",[id]), {code:"42501"}); }
  finally { await db.exec("reset role"); }
  await db.exec("set role authenticated");
  try {
    await assert.rejects(db.query("select card from public.duel_match_questions"), {code:"42501"});
    await assert.rejects(db.query("select * from trivia_private.draw_questions(array[auth.uid()],'sport',10)"), {code:"42501"});
  } finally { await db.exec("reset role"); }
  console.log("PASS Shuffled decks, server scoring, duplicate requests, two-player history, private reviews and hidden keys");
}

// Exercise both real upgrade paths: the old seed and the older option order.
export async function testChoiceMigration(db, sql) {
  const edits = sql.split("select * from (values")[1].split(") as edits")[0];
  await db.exec(`create temp table edited_cards as select * from (values ${edits})
    as edits(key, old_prompt, old_answers, idx, prompt, answers)`);
  await db.exec(`update public.trivia_questions q set answers=e.old_answers,
    correct_index=e.idx, question_text=e.old_prompt from edited_cards e where e.key=q.question_key;
    update public.trivia_questions set answers=jsonb_build_array(answers->2,answers->0,answers->1),
      correct_index=(correct_index+1)%3 where question_key='got_021';`);
  await db.exec(sql);
  await db.exec(sql);
  const { rows: [r] } = await db.query(`select count(*)::int as fixed from public.trivia_questions q
    join edited_cards e on q.question_key=e.key where (q.question_text,q.answers,q.correct_index)=(e.prompt,e.answers,e.idx)`);
  assert.equal(r.fixed, 158);
  await db.exec("drop table edited_cards");
  console.log("PASS Rebalanced 158 cards, accepted legacy ordering and safely reapplied the update");
}
