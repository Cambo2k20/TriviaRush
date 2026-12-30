import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

const read=path=>readFileSync(path,"utf8");
const db=await PGlite.create();
const one=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
const act=(...args)=>one("select r7_test.act("+args.map((_,i)=>"$"+(i+1)).join(",")+")",args);
const play=(inst,size,locks,target=5,tick=50)=>one("select r7_test.play($1,$2,$3,$4,$5)",[inst,size,locks,target,tick]);
const check=(run,size,locks,exact=true)=>one("select r7_test.check_run($1,$2,$3,$4)",[run,size,locks,exact]);
const expire=inst=>db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1",[inst]);
const sweep=()=>one("select trivia_private.settle_final_estimates()");
const archived=run=>one("select exists(select from trivia_private.estimate_games where run_id=$1)",[run]);
const idle=async(inst,age)=>{
  await db.query("update trivia_private.party_seats set seen=clock_timestamp()-$2*interval '1 second' where room_id=(select id from trivia_private.party_rooms where instance_id=$1)",[inst,age]);
  await db.query("update trivia_private.party_rooms set touched=clock_timestamp()-$2*interval '1 second' where instance_id=$1",[inst,age]);
};
try {
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  const migrations=readdirSync("supabase/migrations").filter(f=>f.endsWith(".sql")&&!f.startsWith("20261128202202")).sort();
  const pending=migrations.filter(n=>/^20261230163[56]00/.test(n));
  for(const f of migrations)if(!pending.includes(f))await db.exec(read("supabase/migrations/"+f));
  await db.exec(read("supabase/seed.sql"));
  await db.exec(read("scripts/r7a/fixtures.sql"));
  const old=await play("upgrade",1,1);
  const active=await play("inflight",2,1);
  const abandoned=await play("earlier",2,2,4);
  for(const f of pending)await db.exec(read("supabase/migrations/"+f));
  await idle("upgrade",17);
  await expire("upgrade");
  await act("upgrade",3,"join");
  await check(old,1,1);
  assert.equal(await archived(active),false);
  assert.equal((await act("inflight",2,"view")).phase,"estimate_question");
  assert.equal((await act("inflight",2,"estimate",50)).phase,"estimate_guesses");
  await expire("inflight");await sweep();
  await check(active,2,2);
  await expire("earlier");await sweep();
  assert.equal(await archived(abandoned),false);
  assert.equal(await one("select has_function_privilege('authenticated','trivia_private.settle_final_estimates()','execute')"),false);
  console.log("PASS populated upgrade, partial fifth, unattended solo and earlier-round control");

  for(const [size,age] of [[1,15],[2,119],[4,121],[6,3700],[16,17]]){
    const room="lost"+size, run=await play(room,size,size);
    await idle(room,age);
    await db.exec("select trivia_private.clear_idle_parties()");
    await sweep();
    assert.equal(await archived(run),false);
    await expire(room);
    if(size===4)await act(room,1,"join");
    else await sweep();
    await sweep();
    await check(run,size,size);
    if(size===1)assert.equal(await one("select winner_count from trivia_private.estimate_games where run_id=$1",[run]),0);
  }
  const partial=await play("partial",4,1);
  await expire("partial");await sweep();
  assert.equal(await archived(partial),false);
  await expire("partial");await sweep();
  await check(partial,4,1);
  // 0 versus 50 would earn 250 points. Use a 99% miss on this test grid.
  await db.exec(`update trivia_private.estimate_cards set card=jsonb_set(card,'{answer}','"99"')`);
  const miss=await play("allzero",2,2,5,0);
  await db.exec(`update trivia_private.estimate_cards set card=jsonb_set(card,'{answer}','"50"')`);
  await expire("allzero");await sweep();
  await check(miss,2,2,false);
  const left=await play("explicit",1,1);
  await act("explicit",1,"leave");
  await expire("explicit");await sweep();await check(left,1,1);
  assert.equal(await one("select left_early from trivia_private.estimate_results where run_id=$1",[left]),true);
  console.log("PASS 1/2/4/6/16 players, timeouts, ties, zero score, Leave, stale resets and cleanup");

  // Fail a single archive write after its grade has been computed. No scores
  // may leak from the failed subtransaction or get counted twice on retry.
  const delayed=await play("delayed",1,1), peer=await play("peer",2,2);
  await db.exec(`create function r7_test.deny() returns trigger language plpgsql as $$
      begin
        if exists(select from trivia_private.party_rooms where id=new.room_id and instance_id='delayed') then
          raise exception 'Synthetic write failure';
        end if;
        return new;
      end $$;
    create trigger fail_one before insert on trivia_private.estimate_games for each row execute function r7_test.deny();`);
  await expire("delayed");await expire("peer");
  assert.equal(await sweep(),1);
  await check(peer,2,2);
  assert.equal(await archived(delayed),false);
  await db.exec("drop trigger fail_one on trivia_private.estimate_games");
  assert.equal(await sweep(),1);
  await check(delayed,1,1);
  assert.equal(await sweep(),0);
  console.log("PASS failed archive rolls back, peer completes, repeat pass settles exactly once");

  const lobby="mixed";
  const first=await act(lobby,1,"join");
  assert.equal(first.votes.length,3);
  await act(lobby,1,"mode",2);
  const oldTab=()=>act(lobby,1,"join",null,false,randomUUID());
  await assert.rejects(oldTab(),{code:"PT410"});
  assert.equal((await act(lobby,1,"view")).vote,2);
  assert.equal((await act(lobby,2,"join",null,false)).votes.length,2);
  await assert.rejects(act(lobby,2,"mode",2,false),{code:"PT410"});
  await assert.rejects(act(lobby,1,"start",2),{code:"PT409"});
  assert.equal((await act(lobby,2,"watch",null,false)).votes.length,3);
  assert.equal((await act(lobby,2,"play",null,false)).votes.length,2);
  await act(lobby,2,"view");
  await act(lobby,2,"mode",2);
  const game=await act(lobby,1,"start",2);
  assert.equal(game.phase,"estimate_question");
  await assert.rejects(oldTab(),{code:"PT410"});
  await assert.rejects(act(lobby,3,"join",null,false),{code:"PT410"});
  assert.equal((await act(lobby,1,"estimate",50)).phase,"estimate_question");
  assert.equal((await act(lobby,2,"estimate",50)).phase,"estimate_guesses");
  assert.equal((await act(lobby,3,"join")).phase,"estimate_guesses");
  await expire(lobby);await act(lobby,1,"view");
  await assert.rejects(act(lobby,1,"view",null,false),{code:"PT410"});
  assert.equal((await act(lobby,1,"view")).phase,"estimate_reveal");
  // New code must also protect a lobby owned by an earlier client.
  const host="oldhost";
  await act(host,1,"join",null,false);
  const oldView=await act(host,1,"legacy_view",null,false);
  assert.equal(oldView.votes.length,2);
  assert.equal((await act(host,2,"join")).votes.length,2);
  await act(host,1,"mode",0,false);
  assert.equal((await act(host,1,"start",0,false)).phase,"pick");
  console.log("PASS mixed lobby, pre-v2 view, old host, upgrade, spectator and replacement without seat loss");
} catch(e) {
  console.error(e.message,e.where??"",e.stack?.split("\n").slice(1,5));process.exitCode=1;
} finally {await db.close()}
