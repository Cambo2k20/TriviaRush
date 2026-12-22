import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const { prizes } = JSON.parse(readFileSync(new URL("../data/climb-ladder.json", import.meta.url)));

export async function testLifelineMigration(db, sql) {
  // Start with one paused question, one previously polled and one unrelated game.
  const guild="8117654321";
  const rooms=async ()=>(await db.query(`
    select instance_id,phase,qno,cards,picker,step,climb,expires_at
    from trivia_private.party_rooms where guild_id=$1 order by instance_id
  `,[guild])).rows;
  await db.query(`
    insert into trivia_private.party_rooms(guild_id,instance_id,phase,qno,cards,picker,climb,expires_at)
    values ($1,'A','climb_poll',6,'[{"prompt":"Same card"}]',23,
        '{"used":["fifty","ask","chance"],"won":5,"safe":4,"chance":true,"remaining":29}',now()+interval '4 seconds'),
      ($1,'B','climb_turn',8,'[]',24,'{"used":["ask","swap"],"won":7,"safe":4,"poll":[1,0,1]}',now()+interval '20 seconds'),
      ($1,'C','question',2,'[]',25,null,now()+interval '10 seconds')
  `,[guild]);
  const before=await rooms();
  await db.exec(sql);
  const [a,b,c]=await rooms();
  const remaining=(await db.query(`
    select extract(epoch from expires_at-clock_timestamp())::float as seconds
    from trivia_private.party_rooms where guild_id=$1 and instance_id='A'
  `,[guild])).rows[0].seconds;
  assert.ok(remaining>24 && remaining<=29);
  assert.notEqual(a.step,before[0].step);
  assert.deepEqual(a,{...before[0],phase:"climb_turn",step:a.step,expires_at:a.expires_at,
    climb:{used:["fifty","chance"],won:5,safe:4,chance:true}});
  assert.deepEqual(b,{...before[1],climb:{used:["swap"],won:7,safe:4}});
  assert.deepEqual(c,before[2]);
  await db.query("delete from trivia_private.party_rooms where guild_id=$1",[guild]);
  console.log("PASS Lifeline migration restores paused turns, preserves spent lifelines and leaves Party Rush untouched");
}

export async function testClimb({ query, one, people, rpc, seenCount, assertClock }) {
  const [host, friend, observer] = people;
  let room, oneSeat, twoSeat;
  const play = (user, act="view", state, pick=null) => rpc(user,"v2:"+act,state,pick,room);
  const expire = async (p=host) => {
    await query("update trivia_private.party_rooms set expires_at=now()-interval '1 second' where instance_id=$1",[room]);
    return play(p);
  };
  const deck = async () => (await one("select cards from trivia_private.party_rooms where instance_id=$1",[room])).cards;
  const right = async s => s.question.options.indexOf((await deck())[s.number-1].answer);
  const decide = async (p,s,pick) => {
    const vote = await play(p,"suggest",s,pick);
    assert.equal(vote.mine,pick);
    assert.equal(vote.question.answer,null);
    return play(p,"lock",vote,pick);
  };
  const start = async label => {
    room="climb-"+label;
    const a=await play(host,"join"), b=await play(friend,"join");
    oneSeat=a.me; twoSeat=b.me;
    assert.equal(b.mode,"rush");
    const v=await play(friend,"mode",b,1);
    assert.deepEqual(v.votes,[0,1]);
    await assert.rejects(play(host,"start",v,0),{code:"PT409"});
    const tie=await play(host,"mode",v,0);
    assert.equal(tie.mode,"rush");
    assert.deepEqual(tie.votes,[1,1]);
    const pick=await play(host,"mode",tie,1);
    await assert.rejects(play(friend,"start",pick,1),{code:"PT409"});
    const s=await play(host,"start",pick,1);
    assert.equal(s.picker,a.me);
    assert.equal(s.mode,"climb");
    assert.equal(s.phase,"question");
    assert.equal(s.climb.points,0);
    assert.deepEqual(s.climb.ladder,prizes);
    assert.equal((await play(host,"start",pick,1)).step,s.step);
    return s;
  };
  const advance = async n => {
    let s=await play(host);
    for(let i=1;i<=n;i++) {
      const r=await decide(i%2?host:friend,s,await right(s));
      assert.equal(r.climb.points,prizes[i-1]);
      s=await expire();
    }
    return s;
  };

  const before=await seenCount();
  let s=await start("summit");
  assert.equal(await seenCount(),before+1);
  assert.equal(s.question.id,undefined);
  const cards=await deck();
  assert.equal(new Set(cards.map(c=>c.prompt)).size,15);
  assert.equal(JSON.stringify(s).includes(cards[1].prompt),false);
  const spectator=await play(observer,"join");
  assert.equal(spectator.players.find(x=>x.seat===spectator.me).playing,false);
  await assert.rejects(play(observer,"suggest",s,0),{code:"PT409"});
  await assert.rejects(play(friend,"lock",s,0),{code:"PT409"});
  await assert.rejects(play(host,"bank",s),{code:"PT409"});
  await assert.rejects(play(host,"suggest",s,3),{code:"22023"});
  await assert.rejects(rpc(friend,"view",s,null,room),{code:"PT410"});

  for(let n=1;n<=12;n++) {
    const captain=n%2?host:friend;
    assert.equal(s.number,n);
    assert.equal(s.phase,"question");
    assert.equal(s.picker,n%2?oneSeat:twoSeat);
    assert.equal(s.climb.target,prizes[n-1]);
    assert.equal(s.question.answer,null);
    const q=await one("select difficulty from public.trivia_questions where question_text=$1 limit 1",[s.question.prompt]);
    assert.equal(q.difficulty,n<=4?"easy":n<=8?"medium":"hard");
    if(n===1) {
      await play(friend,"suggest",s,0);
      await play(friend,"suggest",s,1);
      assert.equal((await play(host)).climb.suggestions[twoSeat],1);
      const original=s;
      s=await play(host,"swap",s);
      assert.equal(await seenCount(),before+2,"Only the original and the revealed spare have been shown");
      assert.notEqual(original.question.prompt,s.question.prompt);
      assert.deepEqual(s.climb.suggestions,{});
      assert.equal((await play(host,"swap",original)).step,s.step);
      await assert.rejects(play(host,"swap",s),{code:"PT409"});
      const newHost={...host,client:randomUUID()};
      const resumed=await play(newHost,"join");
      assert.equal(resumed.step,s.step);
      assert.deepEqual(resumed.question,s.question);
      await assert.rejects(play(host),{code:"PT410"});
      host.client=newHost.client;
    }
    if(n===2) {
      await assert.rejects(play(captain,"ask",s),{code:"PT409"});
      await assert.rejects(play(observer,"poll",s,2),{code:"PT409"});
      await assert.rejects(play(captain,"hint",s),{code:"22023"});
      const unchanged=await play(captain);
      assert.equal(unchanged.step,s.step);
      assert.equal(unchanged.deadline,s.deadline);
      for(const key of ["poll","ballots","voted"]) assert.ok(!(key in unchanged.climb));
    }
    if(n===3) {
      s=await play(captain,"fifty",s);
      const [out]=s.climb.removed;
      assert.ok(Number.isInteger(out));
      assert.notEqual(await right(s),out);
      await assert.rejects(play(captain,"suggest",s,out),{code:"PT409"});
    }
    if(n===4) {
      s=await play(captain,"chance",s);
      const wrong=((await right(s))+1)%3;
      s=await decide(captain,s,wrong);
      assert.equal(s.phase,"question");
      await assertClock(s,30);
      assert.equal(s.question.answer,null);
      assert.equal(s.climb.missed,wrong);
      assert.equal(s.mine,null);
      assert.equal(s.climb.chance,false);
      assert.deepEqual(s.climb.removed,[wrong]);
    }
    if(n===5) {
      assert.deepEqual(s.climb.used,["swap","fifty","chance"]);
      for(const action of s.climb.used) await assert.rejects(play(captain,action,s),{code:"PT409"});
    }
    const hit=await right(s);
    const revealed=await decide(captain,s,hit);
    assert.equal(revealed.phase,"reveal");
    await assertClock(revealed,2);
    assert.equal(revealed.question.answer,s.question.options[hit]);
    assert.equal(revealed.climb.points,prizes[n-1]);
    assert.equal(revealed.climb.safe,n>=8?2000:n>=4?100:0);
    assert.equal((await play(captain,"lock",s,hit)).step,revealed.step);
    const prev=s;
    s=await expire();
    await assertClock(s,n===12?30:45);
    assert.equal((await play(captain,"bank",prev)).step,s.step);
  }
  assert.equal(s.phase,"final");
  assert.equal(s.climb.result,"summit");
  assert.equal(s.climb.points,100000);
  assert.equal((await play(friend,"back",s)).phase,"final");
  const lobby=await play(host,"back",s);
  assert.equal(lobby.phase,"lobby");
  assert.deepEqual(lobby.votes,[0,0]);
  assert.equal((await play(host,"start",lobby,0)).phase,"pick");
  for (const [n,safe] of [[0,0],[4,100],[8,2000]]) {
    await start("fall"+n);
    s=await advance(n);
    const miss=await decide(host,s,((await right(s))+1)%3);
    assert.equal(miss.climb.result,"miss");
    assert.equal((await expire()).climb.points,safe);
  }
  await start("bank");
  s=await advance(2);
  s=await play(host,"bank",s);
  assert.equal(s.phase,"final");
  assert.equal(s.climb.points,20);
  assert.equal(s.climb.result,"bank");
  assert.equal((await expire()).phase,"lobby");
  s=await start("handoff");
  await play(host,"leave",s);
  s=await play(friend);
  assert.equal(s.picker,twoSeat);
  assert.equal(s.host,twoSeat);
  await play(friend,"suggest",s,await right(s));
  assert.equal((await expire(friend)).climb.points,10);
  s=await expire(friend);
  const timeout=await expire(friend);
  assert.equal(timeout.climb.result,"timeout");
  await assertClock(timeout,2);
  s=await start("team-timeout");
  await play(friend,"suggest",s,await right(s));
  assert.equal((await expire()).climb.result,"hit");
  console.log("PASS The Climb ladder, rising difficulty, voting, captain rotation, lifelines, reconnects, checkpoints, banking, summit and timeout");
}
