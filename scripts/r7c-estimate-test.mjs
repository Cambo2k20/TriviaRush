import {PGlite} from "@electric-sql/pglite";
import {readFileSync,readdirSync} from "node:fs";
import assert from "node:assert/strict";

const read=path=>readFileSync(path,"utf8");
const db=await PGlite.create();
const one=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
const act=(...args)=>one("select r7_test.act("+args.map((_,i)=>"$"+(i+1)).join(",")+")",args);
const guild="99127000000";
const advance=async room=>{
  await db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1",[room]);
  return act(room,1,"view");
};
const rpc=async(who,query,args)=>db.transaction(async tx=>{
  await tx.query("select set_config('request.jwt.claim.sub',player::text,true) from r7_test.players where n=$1",[who]);
  await tx.exec("set local role authenticated");
  return (await tx.query(query,args)).rows[0].data;
});
const history=(who,cursor=null,server=guild)=>rpc(who,"select public.estimate_history($1,$2) as data",[server,cursor]);
const noSpoilers=d=>{
  assert.doesNotMatch(JSON.stringify(d.estimation),/"(review|source|explanation|answer|grades|definition)"/);
};
try{
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  const files=readdirSync("supabase/migrations").filter(f=>f.endsWith(".sql")&&!f.startsWith("20261128202202")).sort();
  for(const f of files)await db.exec(read("supabase/migrations/"+f));
  await db.exec(read("supabase/seed.sql"));
  await db.exec(read("scripts/r7a/fixtures.sql"));
  const solo=await one("select r7_test.play('single',1,1)");
  noSpoilers(await act("single",1,"view"));
  assert.equal((await advance("single")).phase,"estimate_reveal");
  const end=await advance("single");
  assert.equal(end.phase,"estimate_final");
  assert.equal(end.estimation.personal.best,5000);
  assert.equal(end.estimation.review.length,5);
  assert.deepEqual(end.estimation.session,[]);
  const watcher=await act("single",3,"join");
  assert.deepEqual(watcher.estimation.review,[]);
  assert.equal(watcher.estimation.personal,undefined);
  assert.equal((await history(1)).games[0].run_id,solo);
  assert.deepEqual((await history(3)).games,[]);
  await assert.rejects(history(3,solo),/Refresh Give or Take/);
  await assert.rejects(history(1,null,"99127000001"),/Verify Discord/);
  await assert.rejects(rpc(3,"select count(*) as data from trivia_private.estimate_entries",[]),/permission denied/);
  assert.equal((await act("single",1,"again")).phase,"estimate_question");
  console.log("PASS solo review and replay, spectator, foreign history cursor, guild and direct-table boundaries");

  // Use a genuinely earned portrait rather than adding ownership to a fixture.
  const equip=await rpc(1,"select public.rush_collection($1::jsonb) as data",
    [JSON.stringify({action:"equip",changes:{portrait:"portrait_sir_waddles"}})]);
  assert.equal(equip.worn.portrait,"portrait_sir_waddles");
  const run=await one("select r7_test.play('multi',2,0)");
  const before=await act("multi",2,"view");
  noSpoilers(before);
  const look=before.players.find(p=>p.seat!==before.me);
  assert.equal(look.matchLook.portrait,"portrait_sir_waddles");
  assert.doesNotMatch(JSON.stringify(look.matchLook),/balance|owned|receipts|wallet/);
  for(const [a,b] of [[1,2],[2,1]]){
    await db.query("insert into trivia_private.player_blocks(owner_id,blocked_id) select x.player,y.player from r7_test.players x,r7_test.players y where x.n=$1 and y.n=$2",[a,b]);
    await assert.rejects(act("multi",2,"view"),{code:"PT423"});
    await assert.rejects(act("multi",1,"view"),{code:"PT423"});
    await db.exec("delete from trivia_private.player_blocks");
  }
  noSpoilers(await act("multi",1,"estimate",48));
  const guesses=await act("multi",2,"estimate",53);
  assert.equal(guesses.phase,"estimate_guesses");
  noSpoilers(guesses);
  const reveal=await advance("multi");
  assert.equal(reveal.estimation.explanation,"Example explanation");
  assert.equal(reveal.estimation.review,undefined);
  const first=await advance("multi"),second=await act("multi",2,"view");
  for(const [d,value,delta] of [[first,"48","-2"],[second,"53","3"]]){
    assert.equal(d.estimation.session.length,2);
    const review=d.estimation.review;
    assert.deepEqual(review.map(r=>r.number),[1,2,3,4,5]);
    assert.equal(review[4].estimate,value);
    assert.equal(review[4].answer,"50");
    assert.equal(review[4].delta,delta);
    assert.equal(review[4].explanation,"Example explanation");
    assert.equal(review[4].source.url,"https://example.test/number");
    assert.doesNotMatch(JSON.stringify(review),/definition|verified_on|fact_key/);
  }
  assert.deepEqual((await act("multi",3,"join")).estimation.review,[]);
  const secondHistory=await history(2);
  assert.deepEqual(secondHistory.games.map(g=>g.run_id),[run]);
  assert.doesNotMatch(JSON.stringify(secondHistory),/"(estimate|player_id|grades|review|answer|explanation|source)"/);
  assert.equal(await one("select count(*)::int from trivia_private.estimate_results where grades::text like '%estimate%'"),0);
  assert.equal(await one("select has_function_privilege('authenticated','trivia_private.estimate_final_fields(trivia_private.party_rooms,uuid,bigint,timestamp with time zone)','execute')"),false);
  console.log("PASS distinct reviews after reveal only, equipped styles, two-way blocks and history minimisation");

  const away=()=>db.exec("update trivia_private.party_seats set seen=clock_timestamp()-interval '17 seconds' where room_id=(select id from trivia_private.party_rooms where instance_id='multi') and player_id=(select player from r7_test.players where n=2)");
  await away();
  const waiting=await act("multi",1,"again");
  assert.equal(waiting.phase,"estimate_final");
  assert.deepEqual(waiting.rematch,{ready:1,total:1,mine:true});
  assert.equal((await act("multi",1,"withdraw")).rematch.mine,false);
  assert.equal((await act("multi",2,"view")).rematch.total,2);
  assert.equal((await act("multi",1,"again")).rematch.ready,1);
  await db.exec("update trivia_private.daily_server_members set expires_at=now()-interval '1 second' where player_id=(select player from r7_test.players where n=2)");
  await assert.rejects(history(2),/Verify Discord/);
  assert.equal((await act("multi",1,"view")).estimation.session.length,1);
  await db.exec("select public.confirm_daily_server_member(player,'991270002','99127000000') from r7_test.players where n=2");
  const next=await act("multi",2,"again");
  assert.equal(next.phase,"estimate_question");
  assert.notEqual(next.estimation.run_id,run);
  noSpoilers(next);
  console.log("PASS one-player wait, withdrawal, rejoin, membership expiry and two-person rematch");

  for(const [i,[votes,winner]] of [
    [[null,null],0],[[1,0],1],[[null,2,0],0],[[null,2,1],2],[[0,1,2,2,1],1],[[2,1,1],1]
  ].entries()){
    const room="votes"+i;
    let result;
    for(const [index,pick] of votes.entries()){
      result=await act(room,index+1,"join");
      if(pick!==null)result=await act(room,index+1,"mode",pick);
    }
    const choice=await one("select b.selected from trivia_private.party_rooms r cross join lateral trivia_private.estimate_ballot(r.id,r.guild_id,clock_timestamp()) b where r.instance_id=$1",[room]);
    assert.equal(choice,winner,"votes "+JSON.stringify(votes));
    assert.equal(result.mode,["rush","climb","give_or_take"][winner]);
  }
  console.log("PASS no votes, host vote, Party Rush fallback, abstention, non-leading host and majority");
  await db.exec("delete from public.discord_links where user_id=(select player from r7_test.players where n=1)");
  await assert.rejects(history(1),/Verify Discord/);
  assert.equal(await one("select count(*)::int from trivia_private.estimate_results where player_id is null and run_id in ($1,$2)",[solo,run]),2);
  assert.equal((await history(2)).games[0].run_id,run);
  await db.exec("delete from auth.users where id=(select player from r7_test.players where n=2)");
  assert.equal(await one("select count(*)::int from trivia_private.estimate_results where player_id is null and run_id=$1",[run]),2);
  console.log("PASS unlink and account deletion detach prior results without removing the other participant's history");
}finally{await db.close();}
