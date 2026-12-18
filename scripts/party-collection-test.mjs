import assert from "node:assert/strict";

export async function testPartyCollection({db,query,one,as,people,grant,guild}) {
  const [a,b,watcher]=people;
  const read=(p,page=0,server=guild)=>as(p,
    "select public.get_party_collection($1,$2) result",[server,page]);
  const empty={rivals:[],pages:0,awards:{}};
  const original=await read(a);
  const other=await read(b);
  // One real Party Rush behind six newer Climbs and two pages of history.
  assert.equal(original.pages,1);
  assert.equal(original.rivals.length,1);
  assert.deepEqual(original.rivals[0].recent,["W"]);
  assert.deepEqual(other.rivals[0].recent,["L"]);
  assert.equal(original.rivals[0].yours,other.rivals[0].theirs);
  assert.equal(original.awards.champion.best,original.rivals[0].yours);
  assert.deepEqual(original.awards.mastermind,{count:1,best:15});
  assert.equal(other.awards.champion,undefined);
  assert.equal(other.awards.wrong.count,1);
  assert.deepEqual(await read(watcher),empty);
  assert.deepEqual(await read(a,0,"999"),empty);
  await assert.rejects(read(b,0,"999"),{code:"PT403"});
  await assert.rejects(read(a,-1),{code:"22023"});
  await assert.rejects(read(a,null),{code:"22023"});
  await query("update trivia_private.daily_server_members set expires_at=now() where player_id=$1",[a.id]);
  await assert.rejects(read(a),{code:"PT403"});
  await grant(a);
  await db.exec("set role anon");
  try {
    await assert.rejects(query("select public.get_party_collection($1)",[guild]),{code:"42501"});
  } finally {await db.exec("reset role");}

  await db.exec("begin");
  try {
    await query("update trivia_private.party_games set counts_for_server=false where guild_id=$1",[guild]);
    assert.deepEqual(await read(a),original,"Earlier games remain in private totals");
    await query("update public.profiles set display_name='RivalAlias' where id=$1",[b.id]);
    const pairs=[
      [300,300,{champion:300,wrong:1300,comeback:1}],
      [0,0,{}],
      [200,20,{champion:200,wrong:0,comeback:3}],
      [100,200,{quick:0}],
      [300,250,{champion:300,quick:50}],
      [600,700,{slow:15000,comeback:2}]
    ];
    let last;
    for(const [x,y,awards] of pairs) {
      last=await one(`insert into trivia_private.party_games(guild_id,room_id,started_at,mode,outcome)
        values ($1,gen_random_uuid(),now(),'rush','complete') returning id`,[guild]);
      await query(`insert into trivia_private.party_results(game_id,position,player_id,score,awards)
        values ($1,1,$2,$3,$4),($1,2,$5,$6,'{}')`,[last.id,a.id,x,awards,b.id,y]);
    }
    // Seven additional opponents in a single race must not multiply awards.
    await query(`insert into trivia_private.party_results(game_id,position,player_id,score)
      select $1,n+2,id,10 from unnest($2::uuid[]) with ordinality as t(id,n)`,
      [last.id,people.slice(2,9).map(p=>p.id)]);
    const first=await read(a);
    const second=await read(a,1);
    assert.deepEqual(first.rivals[0],{name:"RivalAlias",wins:3,draws:2,losses:2,
      yours:600,theirs:700,recent:["D","W","L","W","L"]});
    assert.equal(first.rivals.length,6);
    assert.equal(first.pages,2);
    assert.equal(second.rivals.length,2);
    assert.equal(new Set([...first.rivals,...second.rivals].map(r=>r.name)).size,8);
    assert.deepEqual(first.awards,second.awards);
    assert.deepEqual(first.awards.wrong,{count:2,best:0});
    assert.deepEqual(first.awards.comeback,{count:3,best:3});
    assert.equal(first.awards.quick.best,0);
    assert.equal(first.awards.slow.best,15000);
    assert.equal(first.awards.champion.count,4);
    assert.equal(Object.keys(first.awards).length,7);
    for (const key of [a.id,b.id,guild,a.discord,b.discord,"private.handle",'"game_id"','"player_id"','"room_id"']) {
      assert.ok(!JSON.stringify(first).includes(key),"Unexpected field "+key);
    }
    await query("delete from trivia_private.party_rooms where guild_id=$1",[guild]);
    assert.deepEqual(await read(a),first,"Room cleanup cannot change the collection");
    await query("insert into trivia_private.player_blocks(owner_id,blocked_id) values ($1,$2)",[b.id,a.id]);
    const blocked=await read(a);
    assert.deepEqual(blocked.awards,first.awards);
    assert.ok(!JSON.stringify(blocked).includes("RivalAlias"));
    assert.equal((await read(a,1)).rivals.length,1);
    assert.equal((await read(b)).rivals.filter(r=>r.draws>0).length,0);
    await query("delete from trivia_private.player_blocks where owner_id=$1",[b.id]);
    await query("delete from public.discord_links where user_id=$1",[b.id]);
    assert.deepEqual(await read(a),blocked,"Unlinked opponents must disappear");
    await query("select set_config('request.jwt.claim.sub',$1,true)",[b.id]);
    await db.exec("set local role authenticated");
    await assert.rejects(query("select public.get_party_collection($1)",[guild]),{code:"PT403"});
  } finally {await db.exec("rollback");}
  console.log("PASS Private rivalries, seven award types, ties, five-game form, paging, expiry, blocks and unlinking");
}
