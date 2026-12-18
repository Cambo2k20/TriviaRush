import assert from "node:assert/strict";

export async function testDailyServer(db) {
  const guild = "123456789012345678";
  const otherGuild = "223456789012345678";
  const players = (await db.query(`
    with people as (
      insert into auth.users(id) select gen_random_uuid() from generate_series(1,3) returning id
    )
    insert into public.profiles(id,display_name) select id, 'Daily' || row_number() over () from people returning id
  `)).rows.map(p => p.id);
  const [alice, bob, unlinked] = players;
  await db.query(`insert into public.discord_links(discord_user_id,user_id,discord_username,discord_handle)
    values ('101',$1,'Alice','daily.alice'),('102',$2,'Bob','daily.bob')`, [alice, bob]);

  async function asRole(role, work) {
    await db.exec("set role " + role);
    try { return await work(); } finally { await db.exec("reset role"); }
  }
  const grant = (id, discord, server = guild) => asRole("service_role", () =>
    db.query("select public.confirm_daily_server_member($1,$2,$3)", [id, discord, server]));
  async function play(id, server = guild, action = "view", day = null, position = null, choice = null) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    const result = await asRole("authenticated", () => db.query(
      "select public.daily_server_challenge($1,$2,$3,$4,$5) as data", [server, action, day, position, choice]));
    return result.rows[0].data;
  }

  await assert.rejects(play(alice), { code: "PT403" });
  await assert.rejects(grant(unlinked, "101"), { code: "PT403" });
  await assert.rejects(asRole("authenticated", () => db.query("select public.confirm_daily_server_member($1,'101',$2)", [alice,guild])), { code: "42501" });
  await assert.rejects(asRole("anon", () => db.query("select public.daily_server_challenge($1)", [guild])), { code: "42501" });
  await assert.rejects(asRole("authenticated", () => db.query("select * from trivia_private.daily_server_attempts")), { code: "42501" });
  await assert.rejects(asRole("authenticated", () => db.query("select trivia_private.daily_question_pack($1,current_date)", [guild])), { code: "42501" });
  await grant(alice, "101");
  await grant(bob, "102");
  await assert.rejects(play(alice, otherGuild), { code: "PT403" });
  const ready = await play(alice);
  const day = ready.day;
  assert.equal(ready.status, "ready");
  assert.deepEqual(ready.board, []);
  assert.equal(ready.recap, null);
  assert.equal(ready.question, undefined);
  assert.equal((await db.query("select count(*)::int as n from trivia_private.daily_server_attempts")).rows[0].n, 0);
  await assert.rejects(play(alice, guild, "answer", day, 1, 0), { code: "PT409" });

  // Model a pack issued before the timed release. Its members keep the old rules.
  await db.query(`insert into trivia_private.daily_server_challenges(guild_id, challenge_day, questions, timed)
    values ($1, $2, trivia_private.daily_question_pack($1,$2), false)`, [guild,day]);
  let a = await play(alice, guild, "start", day);
  let b = await play(bob, guild, "start", day);
  const pack = (await db.query(`select questions from trivia_private.daily_server_challenges
    where guild_id = $1 and challenge_day = $2`, [guild, day])).rows[0].questions;
  assert.equal(new Set(pack.map(q => q.prompt)).size, 5);
  assert.equal(new Set(pack.map(q => q.category)).size, 5);
  await assert.rejects(play(alice, guild, "answer", day, 2, 0), { code: "PT409" });
  await assert.rejects(play(alice, guild, "answer", day, 1, 3), { code: "22023" });
  for (let i = 0; i < 5; i++) {
    assert.equal(a.status, "playing");
    assert.equal(a.question.position, i + 1);
    assert.deepEqual(a.question, b.question);
    assert.deepEqual(Object.keys(a.question).sort(), ["category", "options", "position", "prompt"]);
    assert.equal(a.score, undefined);
    const correct = a.question.options.indexOf(pack[i].correct_answer);
    assert.ok(correct >= 0);
    const pick = i === 2 ? (correct + 1) % 3 : correct;
    a = await play(alice, guild, "answer", day, i + 1, pick);
    const replay = await play(alice, guild, "answer", day, i + 1, (pick + 1) % 3);
    assert.equal(replay.status, a.status);
    assert.deepEqual(replay.question, a.question);
    const resumed = await play(alice, guild, "start", day);
    assert.deepEqual(resumed.question, a.question);
    if (i === 4) {
      assert.equal(a.status, "complete");
      assert.equal(a.score, 4);
      assert.equal(a.board.length, 1);
      assert.equal(a.board[0].discord_identity, null);
      assert.equal(a.recap.prompt, pack[2].prompt);
      assert.equal(a.recap.misses, 1);
      const unfinished = await play(bob);
      assert.equal(unfinished.score, undefined);
      assert.equal(unfinished.recap, undefined);
    }
    b = await play(bob, guild, "answer", day, i + 1, pick);
  }
  assert.deepEqual(b.board.map(x => x.place), [1,1]);
  assert.equal(b.board.filter(x => x.is_you).length, 1);
  assert.deepEqual(b.recap, { prompt: pack[2].prompt, answer: pack[2].correct_answer, misses: 2, finishers: 2 });
  assert.equal((await play(alice, guild, "start", day)).score, 4);
  await grant(alice, "101", otherGuild);
  assert.deepEqual((await play(alice, otherGuild)).board, []);
  assert.equal((await play(alice, otherGuild, "start", day)).status, "playing");
  await assert.rejects(play(bob, otherGuild), { code: "PT403" });

  // Simulate the UTC rollover without depending on the machine's time zone.
  await db.query(`insert into trivia_private.daily_server_challenges(guild_id,challenge_day,questions,timed)
    select guild_id,challenge_day-1,questions,timed from trivia_private.daily_server_challenges where guild_id=$1`, [guild]);
  await db.query(`insert into trivia_private.daily_server_attempts
    select guild_id,challenge_day-1,player_id,choices,score,finished_at from trivia_private.daily_server_attempts
    where guild_id=$1`, [guild]);
  await db.query("delete from trivia_private.daily_server_challenges where guild_id=$1 and challenge_day=$2", [guild,day]);
  const yesterday = (await db.query("select ($1::date - 1)::text as day", [day])).rows[0].day;
  const rolled = await play(alice, guild, "answer", yesterday, 5, 0);
  assert.equal(rolled.status, "ready");
  assert.deepEqual(rolled.board, []);
  assert.equal(rolled.recap, null);
  assert.deepEqual(rolled.yesterday, b.recap);
  assert.equal((await play(alice, guild, "start", day)).question.position, 1);
  const nextPack = (await db.query("select questions from trivia_private.daily_server_challenges where guild_id=$1 and challenge_day=$2", [guild,day])).rows[0].questions;
  assert.ok(nextPack.every(q => !pack.some(old => old.prompt === q.prompt)));
  await db.query("update trivia_private.daily_server_members set expires_at=now() where player_id=$1 and guild_id=$2", [alice,guild]);
  const expiring = await play(alice);
  assert.equal(expiring.question.position, 1);
  assert.ok(Date.parse(expiring.membership_expires_at) <= Date.parse(expiring.server_now));
  await assert.rejects(play(alice, guild, "start", day), { code: "PT403" });
  await db.query("update trivia_private.daily_server_members set expires_at=now()-interval '181 seconds' where player_id=$1 and guild_id=$2", [alice,guild]);
  await assert.rejects(play(alice), { code: "PT403" });
  await grant(alice, "101");
  assert.equal((await play(alice)).question.position, 1);
  // New packs use server time. Dismissals, stale tabs and late requests must
  // neither reveal a future card nor restart an existing timer.
  const timedGuild = "909000000000000000";
  await grant(alice, "101", timedGuild);
  await grant(bob, "102", timedGuild);
  const timed = (id, action = "view", position, choice) =>
    play(id, timedGuild, action, day, position, choice);
  let current = await timed(alice, "start");
  const firstQuestion = current.question;
  assert.equal(current.timed, true);
  assert.equal(Date.parse(current.deadline) - Date.parse(current.server_now), 15000);
  assert.equal((await timed(alice, "start")).deadline, current.deadline);
  assert.equal(current.review, undefined);
  const cards = (await db.query("select questions from trivia_private.daily_server_challenges where guild_id=$1", [timedGuild])).rows[0].questions;
  const key = i => cards[i].options.indexOf(cards[i].correct_answer);
  const age = (player, ms) => db.query(`update trivia_private.daily_server_attempts
    set opened_at=clock_timestamp()-$3 * interval '1 millisecond' where guild_id=$1 and player_id=$2`,[timedGuild,player,ms]);
  await age(alice, 15500);
  const missed = await timed(alice, "answer", 1, key(0));
  assert.equal(missed.status, "reveal");
  assert.equal(missed.question, undefined);
  assert.equal(missed.review.length, 1);
  assert.equal(missed.review[0].choice, null);
  assert.equal(missed.review[0].is_correct, false);
  await assert.rejects(timed(alice, "answer", 2, key(1)), { code: "PT409" });
  assert.equal((await timed(alice, "next", 2)).status, "reveal");
  for (const id of [alice,bob]) {
    if (id === bob) {
      const started = await timed(bob, "start");
      assert.deepEqual(started.question, firstQuestion);
      await age(bob, 18000);
      assert.equal((await timed(bob)).status, "reveal");
    }
    for (let i = 1; i < 5; i++) {
      const opened = await timed(id, "next", i);
      assert.equal(opened.question.position, i + 1);
      assert.equal((await timed(id, "next", i)).deadline, opened.deadline);
      assert.equal((await timed(id, "answer", i, 0)).deadline, opened.deadline);
      await age(id, id === alice ? 1200 : 7000);
      if (id === alice && i === 2) {
        await db.query("update trivia_private.daily_server_members set expires_at=now() where player_id=$1 and guild_id=$2", [id,timedGuild]);
      }
      current = await timed(id, "answer", i + 1, key(i));
      if (id === alice && i === 2) await grant(alice, "101", timedGuild);
      assert.equal(current.review.length, i + 1);
      assert.equal(current.review[i].is_correct, true);
      assert.equal(current.review[i].correct_answer, cards[i].correct_answer);
      assert.ok(current.review[i].bonus > 0);
      assert.deepEqual((await timed(id, "answer", i + 1, (key(i) + 1) % 3)).review, current.review);
    }
    assert.equal(current.status, "complete");
    assert.equal(current.score, 4);
    assert.equal(current.points, 400 + current.review.reduce((sum, r) => sum + r.bonus, 0));
    assert.equal(current.recap.prompt, cards[0].prompt);
  }
  assert.deepEqual(current.board.map(r => r.place), [1, 2]);
  assert.equal(current.board[1].is_you, true);
  assert.ok(current.board[0].points > current.board[1].points);
  await db.query("update trivia_private.daily_server_attempts set points=440 where guild_id=$1", [timedGuild]);
  assert.deepEqual((await timed(alice)).board.map(r => r.place), [1, 2]);
  await db.query("update trivia_private.daily_server_attempts set elapsed_ms=30000 where guild_id=$1", [timedGuild]);
  assert.deepEqual((await timed(alice)).board.map(r => r.place), [1, 1]);
  console.log("PASS Daily server deadlines, reconnects, choice locking, reveal privacy, speed and tied places");
  console.log("PASS Daily server membership, shared questions, resume, replay, ties, recap and UTC rollover");
}
