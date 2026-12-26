import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Run against a populated R2 database, then roll it back before a clean install.
export async function testMasteryUpgrade(db, migration) {
  const [a, b, guest, run] = Array.from({length: 4}, () => randomUUID());
  const scalar = async (expr, args = []) => (await db.query("select " + expr + " as value", args)).rows[0].value;
  const identify = id => scalar("set_config('request.jwt.claim.sub',$1,true)", [id]);
  const read = () => scalar("public.get_my_mastery_titles()");
  const equip = id => scalar("public.equip_mastery_title($1)", [id]);
  const names = data => data.titles.filter(t => t.unlocked).map(t => t.name);
  const current = () => scalar("trivia_private.equipped_title($1)", [a]);
  const answer = (source, key, kind) => scalar(
    "trivia_private.record_category_answer_progress($1,$2,$3,$4,'science','easy',true)",
    [a, kind, source, key]);
  const before = () => scalar(`jsonb_build_object(
    'category',(select jsonb_agg(p order by category_id) from public.player_category_progress p where player_id=$1),
    'global',(select to_jsonb(g) from public.player_global_progress g where player_id=$1),
    'wallet', public.get_my_wallet(), 'rules', trivia_private.current_wallet_version())`, [a]);
  const rejected = async (fn, code) => {
    await db.exec("savepoint denied");
    try { await assert.rejects(fn, { code }); }
    finally { await db.exec("rollback to denied; release denied"); }
  };

  await db.exec("begin");
  try {
    await db.query("insert into auth.users(id,is_anonymous) values ($1,false),($2,false),($3,true)", [a,b,guest]);
    await db.query("insert into public.profiles(id,display_name) values ($1,'Player A'),($2,'Player B'),($3,'Guest')", [a,b,guest]);
    await db.query(`insert into public.player_category_progress
      (player_id,category_id,level,xp,questions_answered,correct_answers,solo_questions,duel_questions) values
      ($1,'star_wars',7,2100,140,140,110,30), ($1,'science',1,90,9,9,5,4), ($2,'sport',1,0,0,0,0,0)`, [a,b]);
    await db.query("insert into public.player_global_progress(player_id,total_xp,level) values ($1,300,3)", [a]);
    await db.query("select trivia_private.post_wallet_entry($1,'reward',$2,'rush_finish',20,1)", [a,run]);
    await identify(a);
    const snapshot = await before();
    await db.exec(migration);
    assert.deepEqual(await before(), snapshot);
    await db.exec("set local role authenticated");
    const collection = await read();
    assert.equal(collection.titles.length, 80);
    assert.equal(new Set(collection.titles.map(t => t.id)).size, 80);
    assert.equal(new Set(collection.titles.map(t => t.name)).size, 80);
    const categories = Object.groupBy(collection.titles, t => t.categoryId);
    assert.equal(Object.keys(categories).length,16);
    for (const group of Object.values(categories)) {
      assert.deepEqual(group.map(t => t.level), [2,3,5,7,10]);
      assert.deepEqual(group.map(t => t.requiredXp), [100,300,1000,2100,4500]);
      for (const t of group) assert.equal(t.id, t.categoryId + "_" + t.level);
    }
    assert.deepEqual(names(collection), ["Youngling","Padawan","Jedi Knight","Jedi Master"]);
    assert.equal(collection.equippedId, null);
    await rejected(() => equip("star_wars_10"), "PT403");
    await rejected(() => equip("invented"), "PT403");
    assert.equal((await equip("star_wars_2")).equippedId, "star_wars_2");
    assert.equal((await equip("star_wars_2")).equippedId, "star_wars_2");
    await db.exec("reset role");
    assert.equal(await current(), "Youngling");
    const granted = () => scalar("(select jsonb_agg(u order by title_id) from trivia_private.mastery_unlocks u where player_id=$1)", [a]);
    const original = await granted();
    await db.exec(migration);
    assert.deepEqual(await granted(), original);
    assert.equal(await current(), "Youngling");
    assert.deepEqual(await before(), snapshot);

    const hit = await answer(run,"q1","solo");
    assert.equal(hit.level_after,2);
    assert.equal((await answer(run,"q1","solo")).idempotent_replay, true);
    const summary = await scalar("trivia_private.category_progress_summary('solo',$1,$2)", [run,a]);
    assert.deepEqual(summary.categories[0].unlocked_titles, ["Lab Assistant"]);
    assert.equal(summary.total_xp_awarded,10);
    await answer(randomUUID(),"q1","live_duel");
    await answer(randomUUID(),"q1","turn_based");
    assert.deepEqual((await db.query(`select xp::int, solo_questions::int as solo, duel_questions::int as duel
      from public.player_category_progress where player_id=$1 and category_id='science'`,[a])).rows,
      [{xp:120,solo:6,duel:6}]);
    await db.query("update public.player_category_progress set level=5, xp=1000 where player_id=$1 and category_id='science'",[a]);
    assert.deepEqual(names(await read()).slice(0,3),["Lab Assistant","Researcher","Professor"]);
    await db.query("update public.player_category_progress set level=1, xp=0 where player_id=$1 and category_id='science'",[a]);
    assert.equal(names(await read()).length, 7, "Previously unlocked titles are permanent");
    assert.equal(await current(),"Youngling");
    assert.equal((await equip("science_5")).equippedId, "science_5");

    await identify(b);
    assert.deepEqual(names(await read()), []);
    assert.equal((await read()).equippedId,null);
    await rejected(() => equip("science_5"),"PT403");
    assert.equal(await current(),"Professor");
    await db.query("insert into trivia_private.player_blocks(owner_id,blocked_id) values($1,$2)",[a,b]);
    assert.equal(await current(), null);
    await rejected(() => db.query("insert into trivia_private.mastery_equipped values ($1,'science_5')",[b]),"23503");
    await db.exec("set local role authenticated");
    for (const who of [guest,""]) {
      await identify(who);
      await rejected(read,"P0001");
      await rejected(() => equip(null),"P0001");
    }
    await db.exec("reset role");
    for (const role of ["anon","authenticated","service_role"]) {
      await db.exec("set local role " + role);
      for (const table of ["mastery_titles","mastery_unlocks","mastery_equipped"]) {
        await rejected(() => db.exec("select * from trivia_private." + table), "42501");
      }
      await rejected(current,"42501");
      if (role !== "authenticated") await rejected(read,"42501");
      await db.exec("reset role");
    }
    await identify(a);
    assert.equal((await equip(null)).equippedId,null);
    assert.equal(await current(),null);
    await equip("science_2");
    await db.query("delete from public.profiles where id=$1",[a]);
    assert.equal(await granted(),null);
    assert.equal(await current(),null);
    console.log("PASS 80 titles, R2 upgrade and replay, saved level 7, tier jumps, receipts, ownership, blocks and deletion");
  } finally {
    await db.exec("rollback");
  }
}
