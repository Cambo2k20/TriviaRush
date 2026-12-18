import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { testClimb } from "./climb-test.mjs";

export async function testPartyRush(db) {
  const guild = "123456789012345678";
  const room = "i-12345-gc-123456789012345678-300";
  const query = (sql, args=[]) => db.query(sql, args);
  const one = async (sql, args) => (await query(sql,args)).rows[0];
  const people = (await query(`
    with u as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,17) returning id)
    insert into public.profiles(id,display_name) select id,'Party'||row_number() over () from u returning id
  `)).rows.map((p,i)=>({...p, client:randomUUID(), discord:String(850000+i)}));
  const [a,b,c,d] = people;
  const grant = p => query("select public.confirm_daily_server_member($1,$2,$3)",[p.id,p.discord,guild]);
  async function as(p,sql,args=[]) {
    await query("select set_config('request.jwt.claim.sub',$1,false)",[p.id]);
    await db.exec("set role authenticated");
    try { return (await one(sql,args))?.result; }
    finally { await db.exec("reset role"); }
  }
  const rpc = (p,act="view",state,index=null,where=room,server=guild) =>
    as(p,"select public.party_rush($1,$2,$3,$4,$5,$6) result",[server,where,p.client,act,state?.step ?? null,index]);
  const clock = () => query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1",[room]);
  async function tick(p=a) {await clock();return rpc(p);}
  const seat = (state,id) => state.players.find(v=>v.seat===id);
  await assert.rejects(rpc(a,"join"),{code:"PT403"});
  for (const p of people) {
    await query("insert into public.discord_links(user_id,discord_user_id,discord_username,discord_handle) values ($1,$2,'Hidden Discord','private.handle')",[p.id,p.discord]);
    await grant(p);
  }
  await assert.rejects(rpc(a,"join",null,null,room,"999"),{code:"PT403"});
  await assert.rejects(as(a,"select * from trivia_private.party_rooms"),{code:"42501"});
  await db.exec("set role anon");
  try { await assert.rejects(query("select public.party_rush('123','i-test',gen_random_uuid(),'join')"),{code:"42501"}); }
  finally { await db.exec("reset role"); }

  const first = await rpc(a,"join");
  assert.equal(first.host,first.me);
  await assert.rejects(rpc(a,"start",first),{code:"PT409"});
  const second = await rpc(b,"join");
  assert.equal(second.host,first.me);
  assert.equal(second.players.length,2);
  assert.equal(seat(second,first.me).avatar_key,undefined);
  assert.ok(!JSON.stringify(second).includes("private.handle"));
  assert.ok(!JSON.stringify(second).includes(a.id));
  assert.equal((await rpc(c,"join",null,null,"other-instance")).players.length,1);
  await assert.rejects(rpc(b,"start",second),{code:"PT409"});
  await query("insert into trivia_private.player_blocks(owner_id,blocked_id) values($1,$2)",[a.id,d.id]);
  await assert.rejects(rpc(d,"join"),{code:"PT423"});
  await query("delete from trivia_private.player_blocks where owner_id=$1",[a.id]);
  const watcher=await rpc(d,"join");
  assert.equal(seat(await rpc(d,"watch",watcher),watcher.me).ready,false);
  let state=await rpc(a,"start",first);
  assert.equal(state.phase,"pick");
  assert.equal((await rpc(a,"start",first)).step,state.step);
  const categories=new Set(), prompts=new Set();
  let late;
  for (let round=0;round<5;round++) {
    assert.equal(state.phase,"pick");
    assert.equal(state.picker,round%2 ? second.me : first.me);
    assert.equal(state.categories.length,3);
    assert.equal(state.question,null);
    assert.ok(state.categories.every(x=>!categories.has(x.label)));
    const picker=round%2 ? b : a;
    await assert.rejects(rpc(picker===a?b:a,"pick",state,0),{code:"PT409"});
    state=round===3 ? await tick() : await rpc(picker,"pick",state,1);
    assert.equal(state.phase,"ready");
    assert.equal(state.question,null);
    categories.add(state.category);
    for (let index=0;index<3;index++) {
      const n=3*round+index+1;
      state=await tick();
      assert.equal(state.phase,"question");
      assert.equal(state.number,n);
      assert.equal(state.question.answer,null);
      assert.equal(state.question.options.length,3);
      assert.deepEqual((await rpc(b)).question,state.question);
      prompts.add(state.question.prompt);
      if (n===1) {
        late=await rpc(c,"join");
        assert.equal(seat(late,late.me).playing,false);
        await assert.rejects(rpc(c,"answer",state,0),{code:"PT409"});
        await assert.rejects(rpc(a,"answer",state,3),{code:"22023"});
      }
      const {key}=await one("select cards->((qno-1)%3)->>'answer' as key from trivia_private.party_rooms where instance_id=$1",[room]);
      const hit=state.question.options.indexOf(key);
      assert.ok(hit>=0);
      const previous=state;
      const locked=await rpc(a,"answer",state,hit);
      assert.equal(locked.mine,hit);
      assert.equal(locked.question.answer,null);
      assert.equal((await rpc(a,"answer",state,(hit+1)%3)).mine,hit);
      const rival=await rpc(b);
      assert.equal(seat(rival,first.me).choice,undefined);
      assert.equal(seat(rival,first.me).ms,undefined);
      assert.equal(seat(rival,first.me).points,undefined);
      assert.equal(seat(rival,first.me).score,seat(previous,first.me).score);
      if (n===1) {
        const newB={...b,client:randomUUID()};
        assert.deepEqual((await rpc(newB,"join")).question,state.question);
        await rpc(b,"leave");
        await assert.rejects(rpc(b),{code:"PT410"});
        b.client=newB.client;
      }
      if (n===4) await clock();
      state=await rpc(b,"answer",state,n===1 ? hit : (hit+1)%3);
      assert.equal(state.phase,"reveal");
      assert.equal(state.question.answer,key);
      const x=seat(state,first.me),y=seat(state,second.me);
      assert.equal(x.fastest,true);
      assert.equal(x.points,225-Math.floor(x.ms/150)+(n%3===0?50:0));
      assert.equal(x.hits,n);
      assert.equal(x.streak,n);
      assert.equal(y.hits,1);
      if(n===4) assert.equal(y.choice,undefined);
      else assert.ok(Number.isInteger(y.choice));
      assert.equal(seat(await rpc(a,"answer",previous,hit),first.me).score,x.score);
    }
    state=await tick();
    assert.equal(state.phase,round===4?"final":"standings");
    assert.equal(seat(state,first.me).rank,1);
    if(round!==4) state=await tick();
  }
  assert.equal(prompts.size,15);
  assert.equal(categories.size,5);
  assert.equal(seat(state,first.me).stats.best,15);
  assert.equal(seat(state,second.me).stats.best,1);
  assert.ok(Number.isInteger(seat(state,second.me).stats.wrong));
  assert.equal((await rpc(b,"back",state)).phase,"final");
  const fresh=await rpc(a,"back",state);
  assert.equal(fresh.phase,"lobby");
  assert.equal(seat(fresh,late.me).ready,true);
  assert.ok(fresh.players.every(p=>p.score===0 && !p.playing));
  await rpc(a,"leave");
  await assert.rejects(rpc(a),{code:"PT410"});
  assert.equal((await rpc(b)).host,second.me);
  await query("update trivia_private.party_seats set seen=now()-interval '30 seconds' where seat=$1",[second.me]);
  assert.equal((await rpc(c)).host,late.me);
  await query("update trivia_private.daily_server_members set expires_at=now() where player_id=$1",[c.id]);
  await assert.rejects(rpc(c),{code:"PT403"});
  await grant(c);
  let full;
  for(const p of people) full=await rpc(p,"join",null,null,"capacity");
  assert.equal(full.players.filter(p=>p.ready).length,16);
  assert.equal(seat(full,full.me).ready,false);
  await assert.rejects(rpc(people.at(-1),"play",full,null,"capacity"),{code:"PT409"});
  assert.equal((await rpc(a,"start",full,null,"capacity")).players.filter(p=>p.playing).length,16);
  await rpc(b,"leave",full,null,"capacity");
  const during = await rpc(people.at(-1),"join",null,null,"capacity");
  assert.equal(seat(during,during.me).ready,false);
  const returned = await rpc(b,"join",null,null,"capacity");
  assert.equal(seat(returned,returned.me).playing,true);
  assert.equal(returned.players.filter(p=>p.ready).length,16);
  console.log("PASS Verified parties, isolation, host transfer, 16 seats, spectators, 5 rounds, timed scoring, retries, hidden choices and awards");
  await testClimb({query,one,people,rpc});
}
