import assert from "node:assert/strict";

// These are the results of the actual RPC matches in party-rush-test and
// climb-test, including replays, a reconnect and an unpolled terminal reveal.
export async function testPartyHistory({db,query,one,as,people,grant,guild}) {
  const [a,b,c,d]=people;
  const history=(p,before=null,server=guild)=>as(p,
    "select public.get_party_history($1,$2) result",[server,before]);
  const count=async()=> (await one(
    "select count(*)::int as n from trivia_private.party_games where guild_id=$1",[guild])).n;
  assert.equal(await count(),7,"Only completed games, once each");
  const newest=await history(a);
  assert.equal(newest.games.length,5);
  assert.ok(newest.next_before);
  assert.deepEqual(newest.games.map(g=>[g.outcome,g.cleared,g.points]),[
    ["timeout",1,0],["bank",2,20],["miss",8,2000],["miss",4,100],["miss",0,0]
  ]);
  const older=await history(a,newest.next_before);
  assert.equal(older.games.length,2);
  assert.equal(older.next_before,null);
  const [summit,rush]=older.games;
  assert.equal(summit.outcome,"summit");
  assert.equal(summit.cleared,12);
  assert.equal(summit.points,100000);
  assert.deepEqual(summit.lifelines,["swap","fifty","chance"]);
  assert.equal(summit.players.length,2);
  assert.equal(summit.players[0].score,undefined);
  assert.equal(rush.mode,"rush");
  assert.equal(rush.players.length,2);
  const [winner,runner]=rush.players;
  assert.equal(winner.you,true);
  assert.equal(winner.rank,1);
  assert.equal(winner.awards.champion,winner.score);
  assert.equal(winner.awards.mastermind,6);
  assert.equal(rush.questions,6);
  assert.equal(winner.rounds_won,2);
  assert.equal(winner.awards.streak,6);
  assert.equal(runner.rank,2);
  assert.ok(Number.isInteger(runner.awards.wrong));
  assert.ok(Number.isInteger(winner.awards.quick));
  assert.equal((await history(b,newest.next_before)).games[1].players[1].you,true);
  const raw=JSON.stringify([newest,older]);
  for (const key of [a.id,b.id,"private.handle",a.discord,guild,'"seat"','"answer"','"cards"','"choice"','"connection"']) {
    assert.ok(!raw.includes(key),"History must omit "+key);
  }
  // The other seats were a spectator and a late arrival. Neither participated.
  assert.deepEqual(await history(c),{games:[],next_before:null});
  assert.deepEqual(await history(d),{games:[],next_before:null});
  await assert.rejects(history(a,null,"999"),{code:"PT403"});
  await query("select public.confirm_daily_server_member($1,$2,'999')",[a.id,a.discord]);
  assert.deepEqual((await history(a,null,"999")).games,[]);
  await query("update trivia_private.daily_server_members set expires_at=now() where player_id=$1",[a.id]);
  await assert.rejects(history(a),{code:"PT403"});
  await grant(a);
  for (const table of ["party_games","party_results"]) {
    await assert.rejects(as(a,"select * from trivia_private."+table),{code:"42501"});
    await assert.rejects(as(a,"delete from trivia_private."+table),{code:"42501"});
  }
  await db.exec("set role anon");
  try { await assert.rejects(query("select public.get_party_history($1)",[guild]),{code:"42501"}); }
  finally { await db.exec("reset role"); }

  await db.exec("begin");
  try {
    // Reuse a room for two games. Everyone ties for first, then nobody scores.
    // One player has left. A fourth seat only watches.
    const {id}=await one("select id from trivia_private.party_rooms where instance_id='small'");
    await query("insert into trivia_private.party_seats(room_id,player_id,connection,joined,seen) values ($1,$2,$3,now(),now())",
      [id,d.id,d.client]);
    for (const score of [300,0]) {
      await query("update trivia_private.party_rooms set phase='question',pick_order=null,qno=15,game_started_at=clock_timestamp() where id=$1",[id]);
      await query(`update trivia_private.party_seats set score=$2,hits=0,best=0,quickest=null,
        slowest=null,wrong_ms=null,worst_rank=1 where room_id=$1 and playing`,[id,score]);
      await query("update trivia_private.party_rooms set phase='reveal' where id=$1",[id]);
      const result=(await history(a)).games[0];
      assert.equal(result.players.length,3);
      assert.ok(result.players.every(p=>p.rank===1 && p.score===score));
      assert.ok(result.players.every(p=>score ? p.awards.champion===score : !Object.keys(p.awards).length));
      await query("update trivia_private.party_rooms set phase='final' where id=$1",[id]);
    }
    assert.equal(await count(),9);
    const collection=await as(a,"select public.get_party_collection($1) result",[guild]);
    assert.equal(collection.rivals.length,2,"The departed player counts, the spectator does not");
    assert.ok(collection.rivals.every(r=>r.draws===2),"Both shared first and zero scores are draws");
    assert.equal(collection.awards.champion.count,2,"Only the positive tie adds a Champion award");
    assert.deepEqual(await history(a,newest.next_before),older,"Stable pages during new finishes");
    await query("delete from trivia_private.party_rooms where guild_id=$1",[guild]);
    assert.equal(await count(),9);
    await query("update public.profiles set display_name='FreshAlias' where id=$1",[b.id]);
    assert.ok(JSON.stringify(await history(a)).includes("FreshAlias"));
    await query("insert into trivia_private.player_blocks(owner_id,blocked_id) values ($1,$2)",[b.id,a.id]);
    const hidden=JSON.stringify(await history(a));
    assert.ok(hidden.includes("Hidden player")&&!hidden.includes("FreshAlias"));
    await query("delete from public.discord_links where user_id=$1",[b.id]);
    assert.equal((await history(a,newest.next_before)).games[1].players[1].name,"Former player");
    assert.equal((await one("select count(*)::int n from trivia_private.party_results where player_id=$1",[b.id])).n,0);
    // This expected refusal aborts the transaction. Roll it back before resetting roles.
    await query("select set_config('request.jwt.claim.sub',$1,true)",[b.id]);
    await db.exec("set local role authenticated");
    await assert.rejects(query("select public.get_party_history($1)",[guild]),{code:"PT403"});
  } finally { await db.exec("rollback"); }
  console.log("PASS Party history, privacy, awards, shared ranks, Climb endings, room reuse, cleanup and stable pages");
}
