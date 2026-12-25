import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Keep title visibility independent of XP/coin eligibility. Exercise the live
// RPCs against a disposable database, including a player watching the final.
export async function testMasteryDisplay(db) {
  const guild = "712056789012345678";
  const room = randomUUID();
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const as = async (person, sql, args = []) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [person.id]);
    await db.exec("set local role authenticated");
    const { result } = await one(sql, args);
    await db.exec("reset role");
    return result;
  };
  const call = (person, action = "view", state, pick = null) =>
    as(person, "select public.party_rush($1,$2,$3,$4,$5,$6) result",
      [guild,room,person.client,"v2:"+action,state?.step ?? null,pick]);
  const competition = person => as(person, "select public.get_party_competition($1) result", [guild]);
  const equip = (person, title) => as(person, "select public.equip_mastery_title($1) result", [title]);
  const tick = async person => {
    await db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1", [room]);
    return call(person);
  };

  await db.exec("begin");
  try {
    const { rows: players } = await db.query(`
      with people as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,3) returning id)
      insert into public.profiles(id,display_name) select id,'TitleTester'||row_number() over () from people returning id`);
    const [host,guest,observer] = players;
    const grant = p => db.query("select public.confirm_daily_server_member($1,$2,$3)", [p.id,p.discord,guild]);
    for (const [i,p] of players.entries()) {
      p.client = randomUUID();
      p.discord = String(8491000+i);
      await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,$2,'Private handle')", [p.id,p.discord]);
      await grant(p);
    }
    const permissions = await one(`
      select has_function_privilege('authenticated','trivia_private.party_title(uuid)','EXECUTE') title,
        has_function_privilege('anon','trivia_private.party_with_mastery(text,text,uuid,text,uuid,int)','EXECUTE') route`);
    assert.deepEqual(permissions, {title:false,route:false});
    await db.query("insert into trivia_private.mastery_unlocks(player_id,title_id) values ($1,'science_2'),($1,'star_wars_7')", [host.id]);
    const member = s => s.players.find(p => p.seat === host.seat);
    const checkTitle = (s,title) => {
      assert.equal(member(s).title,title);
      assert.ok(s.players.filter(p => p.seat !== host.seat).every(p => !("title" in p)));
      const shared = JSON.stringify([s.players,s.session]);
      assert.doesNotMatch(shared, /science_2|star_wars_7|Private handle|category_xp|unlocked|title_id|equippedId/);
      for (const p of players) assert.ok(!shared.includes(p.id));
    };
    host.seat = (await call(host,"join")).me;
    const lobby = await call(guest,"join");
    guest.seat = lobby.me;
    checkTitle(lobby,undefined);
    await equip(host,"star_wars_7");
    checkTitle(await call(guest),"Jedi Master");

    let state = await call(host,"start",lobby,0);
    checkTitle(state,undefined);
    await call(observer,"join");
    for (const picker of [host,guest]) {
      await call(picker,"pick",state,0);
      for (let i=0;i<3;i++) {
        const q = await tick(host);
        checkTitle(q,undefined);
        const { answer } = await one("select cards->((qno-1)%3)->>'answer' answer from trivia_private.party_rooms where instance_id=$1",[room]);
        const hit = q.question.options.indexOf(answer);
        await call(host,"answer",q,hit);
        checkTitle(await call(guest,"answer",q,(hit+1)%3),undefined);
      }
      state = await tick(guest);
      assert.equal(state.phase,picker===host?"standings":"final");
      checkTitle(state,"Jedi Master");
      if (state.phase==="standings") state = await tick(host);
    }
    const watched = await call(observer);
    assert.equal(watched.category_xp,undefined);
    checkTitle(watched,"Jedi Master");
    assert.deepEqual(watched.session.map(s=>s.seat),[host.seat,guest.seat]);
    assert.deepEqual((await competition(observer)).weekly.map(p=>p.title),["Jedi Master",undefined]);
    await db.query("update trivia_private.daily_server_members set expires_at=clock_timestamp() where player_id=$1", [guest.id]);
    checkTitle(await call(guest),undefined);
    await grant(guest);

    // A new view reflects a change or removal without rewriting old games.
    await equip(host,"science_2");
    assert.equal((await competition(guest)).weekly[0].title,"Lab Assistant");
    await equip(host,null);
    assert.equal((await competition(guest)).weekly[0].title,undefined);
    checkTitle(await call(guest),undefined);
    await equip(host,"star_wars_7");

    state = await call(host,"back",state);
    await call(observer,"leave");
    state = await call(host,"mode",state,1);
    state = await call(host,"start",state,1);
    checkTitle(state,undefined);
    await tick(host); // A timeout ends this Climb.
    const final = await tick(guest);
    assert.equal(final.phase,"final");
    assert.equal(final.mode,"climb");
    checkTitle(final,"Jedi Master");

    for (const [from,to] of [[host,guest],[guest,host]]) {
      await db.query("insert into trivia_private.player_blocks(owner_id,blocked_id) values ($1,$2)",[from.id,to.id]);
      const blocked = await competition(guest);
      assert.equal(blocked.weekly[0].name,"Hidden player");
      assert.ok(!JSON.stringify(blocked).includes("Jedi Master"));
      await db.query("delete from trivia_private.player_blocks where owner_id=$1",[from.id]);
    }
    await db.query("delete from public.discord_links where user_id=$1",[host.id]);
    assert.ok(!JSON.stringify(await competition(guest)).includes("Jedi Master"));
  } finally {
    await db.exec("rollback");
  }
  console.log("PASS Equipped title privacy in lobbies, standings, Rush and Climb finals, blocks, unlink and membership grace");
}
