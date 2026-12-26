import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Use the real party RPC for decisions, disconnects and finishes. The only
// test-only reads of a private card are made outside the authenticated role.
export async function partyFixture(db, count = 5) {
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const guild = "971560030821";
  const { rows: people } = await db.query(`
    with ids as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,$1::int) returning id)
    insert into public.profiles(id,display_name) select id,'Mastery'||row_number() over () from ids returning id`, [count]);
  const [host] = people;
  for (const [i, player] of people.entries()) {
    player.client = randomUUID();
    const discord = String(82639400 + i);
    await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,$2,'Test')", [player.id,discord]);
    await db.query("select public.confirm_daily_server_member($1,$2,$3)", [player.id,discord,guild]);
  }

  let room;
  const call = async (p, action = "view", s, pick = null) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [p.id]);
    await db.exec("set local role authenticated");
    const { result } = await one("select public.party_rush($1,$2,$3,$4,$5,$6) result",
      [guild,room,p.client,"v2:"+action,s?.step ?? null,pick]);
    await db.exec("reset role");
    assert.doesNotMatch(JSON.stringify(result), /"mastery_grades"|"source_id"|"answer_key"|"wallet_run_id"/);
    assert.doesNotMatch(JSON.stringify([result.players,result.session]), /category_xp|xp_awarded|unlocked_titles/);
    if (result.phase !== "final") assert.equal(result.category_xp, undefined);
    return result;
  };
  const start = async (mode, roster) => {
    room = randomUUID();
    let s;
    for (const p of roster) s = await call(p, "join");
    s = await call(host, "mode", s, mode);
    return call(host, roster.length === 1 ? "solo" : "start", s, mode);
  };
  const tick = async () => {
    await db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1",[room]);
    return call(host);
  };
  const card = async s => {
    const { item } = await one(`select cards->(case when phase='question' then (qno-1)%3 else qno-1 end) item
      from trivia_private.party_rooms where instance_id=$1`, [room]);
    const right = s.question.options.indexOf(item.answer);
    assert.ok(right >= 0);
    return { ...item, right, wrong: (right + 1) % 3 };
  };
  const awards = async () => (await one(`select count(*)::int n from public.category_xp_awards a
    join trivia_private.party_rooms r on r.wallet_run_id=a.source_id where r.instance_id=$1`, [room])).n;
  return { people, one, call, start, tick, card, awards, get room() { return room; } };
}

// A Climb already in progress during the migration keeps its old deck and
// payout. Only the next game starts recording mastery grades.
export async function testPartyMasteryUpgrade(db, migration) {
  await db.exec("begin");
  try {
    const { people:[host], call, start, tick, card, awards } = await partyFixture(db);
    await db.exec("select trivia_private.set_earnings_enabled(true)");
    let s = await start(1,[host]);
    const q = await card(s);
    await call(host,"suggest",s,q.right);
    await db.exec(migration);
    await db.exec(migration);
    assert.deepEqual(await card(s), q);
    await call(host,"lock",s,q.right);
    s = await call(host,"bank",await tick());
    assert.equal(s.reward.total,2);
    assert.equal(await awards(),0);
    s = await call(host,"again",s);
    const fresh = await card(s);
    assert.ok(fresh.category_id && fresh.difficulty === "easy");
    await call(host,"suggest",s,fresh.right);
    await call(host,"lock",s,fresh.right);
    s = await call(host,"bank",await tick());
    assert.equal(s.reward.total,2);
    assert.equal(await awards(),1);
    console.log("PASS Live R2 Climb upgrade, repeat installation and first R3 rematch");
  } finally {
    await db.exec("rollback");
  }
}

export async function testPartyMastery(db) {
  await db.exec("begin");
  try {
    const party = await partyFixture(db);
    const { people, one, call, start, tick, card, awards } = party;
    const [host, guest, quiet, leaver, watcher] = people;
    const check = (s, mode, xp, answers) => {
      assert.equal(s.phase, "final");
      const reward = s.category_xp;
      assert.equal(reward.status, "credited");
      assert.equal(reward.source_kind, mode);
      assert.equal(reward.total_xp_awarded, xp);
      assert.equal(reward.categories.reduce((n, c) => n + c.questions_answered, 0), answers);
      return reward.categories;
    };
    const permissions = await one(`select
      has_function_privilege('authenticated','trivia_private.party_category_fields(text,text,jsonb)','execute') receipt,
      has_function_privilege('authenticated','trivia_private.stage_party_grades(trivia_private.party_rooms)','execute') grade,
      has_function_privilege('authenticated','trivia_private.record_category_answer_progress(uuid,text,uuid,text,text,text,boolean)','execute') award,
      has_table_privilege('authenticated','public.category_xp_awards','select') ledger`);
    assert.deepEqual(permissions, { receipt:false, grade:false, award:false, ledger:false });

    // A player's existing Solo and duel work combines with a perfect round
    // to reach level 2. No title or category XP appears before settlement.
    let state = await start(0, [host, guest]);
    const category = (await one("select candidates->0->>'id' id from trivia_private.party_rooms where instance_id=$1",[party.room])).id;
    for (const source of ["solo","live_duel"]) {
      await db.query("select trivia_private.record_category_answer_progress($1,$2,gen_random_uuid(),'1',$3,'hard',true)",
        [host.id,source,category]);
    }
    const race = async (s, rivals = []) => {
      for (let i=0; i<35 && s.phase!=="final"; i++) {
        if (s.phase === "pick" && s.number === 1) s = await call(host,"pick",s,0);
        if (s.phase !== "question") {
          s = await tick();
          continue;
        }
        assert.equal(await awards(), 0);
        const { right,wrong } = await card(s);
        const previous = s;
        s = await call(host,"answer",s,right);
        if (rivals.length && previous.number === 1) {
          host.client = randomUUID();
          await call(host,"join");
          await call(host,"answer",previous,wrong);
        }
        for (const rival of rivals) s = await call(rival,"answer",previous,wrong);
        assert.equal(s.phase,"reveal");
      }
      return s;
    };
    state = await race(state, [guest]);
    const rows = check(state,"party_rush",100,6);
    assert.deepEqual(rows.map(c => c.xp_awarded), [50,50]);
    assert.equal(rows.find(c => c.category_id === category).unlocked_titles.length,1);
    check(await call(guest),"party_rush",0,6);
    assert.equal(await awards(),12);
    assert.deepEqual((await call(host)).category_xp,state.category_xp);
    assert.equal(await awards(),12);
    const progress = (await one("select public.get_my_category_progression() result")).result;
    const first = progress.categories.find(c => c.category_id === category);
    assert.deepEqual([first.xp,first.level,first.solo_questions,first.duel_questions,first.party_questions,
      first.questions_answered, first.correct_answers], [100,2,1,1,3,5,5]);
    const four = await race(await start(0,people.slice(0,4)),people.slice(1,4));
    check(four,"party_rush",100,6);
    assert.equal(await awards(),24);
    const solo = await race(await start(0,[host]));
    check(solo,"solo_rush",150,9);
    const rematch = await call(host,"again",solo);
    assert.equal(rematch.phase,"pick");
    assert.equal(await awards(),0);
    assert.deepEqual((await one(`select mastery_grades from trivia_private.party_seats s
      join trivia_private.party_rooms r on r.id=s.room_id where r.instance_id=$1`,[party.room])).mastery_grades,{});
    await call(host,"leave",rematch);
    assert.equal(await awards(),0);

    // A teammate can be right when the captain misses. A protected miss
    // clears all suggestions, but the retry must not replace anyone's grade.
    state = await start(1,people.slice(0,4));
    await call(watcher,"join");
    const q = await card(state);
    await call(host,"suggest",state,q.wrong);
    await call(guest,"suggest",state,q.wrong);
    await call(guest,"suggest",state,q.right);
    await call(leaver,"suggest",state,q.right);
    await call(leaver,"leave",state);
    guest.client = randomUUID();
    await call(guest,"join");
    await db.exec("savepoint miss");
    assert.equal((await call(host,"lock",state,q.wrong)).climb.result,"miss");
    assert.equal(await awards(),2);
    check(await tick(),"climb",0,1);
    check(await call(guest),"climb",10,1);
    check(await call(quiet),"climb",0,0);
    assert.equal((await call(watcher)).category_xp,undefined);
    assert.equal((await call(leaver,"join")).category_xp,undefined);
    await db.exec("rollback to miss; release miss");
    state = await call(host,"chance",state);
    state = await call(host,"lock",state,q.wrong);
    assert.equal(state.phase,"question");
    assert.equal(await awards(),0);
    state = await call(host,"swap",state);
    const retry = await card(state);
    for (const p of [host,quiet]) await call(p,"suggest",state,retry.right);
    await call(host,"lock",state,retry.right);
    state = await tick();
    assert.equal(await awards(),0);
    await call(guest,"suggest",state,(await card(state)).right);
    const bank = await call(guest,"bank",state);
    assert.equal(check(bank,"climb",10,1)[0].category_id,q.category_id);
    check(await call(host),"climb",0,1);
    check(await call(quiet),"climb",0,0);
    assert.equal(await awards(),2);
    assert.deepEqual((await call(guest,"bank",state)).category_xp,bank.category_xp);

    // An ordinary swap drops the original suggestion. Grading follows the
    // dealt replacement and the full ladder, independent of the coin switch.
    state = await start(1,[host]);
    await call(host,"suggest",state,(await card(state)).right);
    state = await call(host,"swap",state);
    const replacement = await card(state);
    await db.query("update public.trivia_questions set difficulty='hard' where id=$1",[replacement.id]);
    for (let i=1; i<=12; i++) {
      assert.equal(state.number,i);
      assert.equal(await awards(),0);
      const { right } = await card(state);
      await call(host,"suggest",state,right);
      if (i===1) await tick(); // captain selection on timeout
      else await call(host,"lock",state,right);
      state = await tick();
    }
    check(state,"solo_climb",200,12);
    assert.equal(await awards(),12);
    assert.equal((await one(`select count(*)::int n from public.global_xp_awards where player_id=$1`, [host.id])).n,0);
    console.log("PASS Private party mastery, personal Climb grades, level unlock, retries and all four Discord starts");
  } finally {
    await db.exec("rollback");
  }
}
