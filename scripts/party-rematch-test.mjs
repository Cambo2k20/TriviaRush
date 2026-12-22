import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Play two real races, one short and one full, then replay The Climb.
// Only deadlines and membership expiry are advanced directly.
export async function testRematches({people,rpc,one,query,as,grant,guild}) {
  const room="rematch-test", team=people.slice(0,4);
  const [a,b,c,d,watcher,late]=people;
  const act=(user,kind="view",state,pick)=>rpc(user,"v2:"+kind,state,pick,room);
  const join=user=>act(user,"join");
  const tick=async()=>{
    await query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1",[room]);
    return act(a);
  };
  await assert.rejects(as(a,"select trivia_private.party_session(gen_random_uuid(),now())"),{code:"42501"});
  await assert.rejects(as(a,"select trivia_private.party_request('g','i',gen_random_uuid(),'restart',null,0)"),{code:"42501"});
  const seats=[];
  for (const user of team) seats.push((await join(user)).me);
  const spectator=await join(watcher);
  await act(watcher,"watch",spectator);
  const lobby=await act(a);
  assert.deepEqual(lobby.session,[]);
  assert.equal(lobby.next_picker,seats[0]);
  let state=await act(a,"start",lobby,0);
  const arrival=await join(late);
  const round=async (picker,winner,auto=false)=>{
    assert.equal(state.phase,"pick");
    assert.equal(state.picker,seats[team.indexOf(picker)]);
    state=auto?await tick():await act(picker,"pick",state,0);
    for(let n=0;n<3;n++){
      const question=await tick();
      assert.equal(question.phase,"question");
      const {answer}=await one("select cards->((qno-1)%3)->>'answer' answer from trivia_private.party_rooms where instance_id=$1",[room]);
      const correct=question.question.options.indexOf(answer);
      assert.ok(correct>=0);
      for (const user of team) state=await act(user,"answer",question,user===winner?correct:(correct+1)%3);
      assert.equal(state.phase,"reveal");
    }
    state=await tick();
    if (state.phase==="standings") state=await tick();
  };
  await round(a,a);
  await round(b,a,true);
  assert.equal(state.phase,"final");
  assert.deepEqual(state.rematch,{mine:false,ready:0,total:4});
  assert.equal(state.session.length,4);
  assert.deepEqual(state.session[0],{seat:seats[0],wins:1,games:1,accuracy:100,best:6});
  assert.deepEqual((await rpc(a,"join",null,null,"rematch-other")).session,[]);
  for(const person of [watcher,late]) await assert.rejects(act(person,"again",state),{code:"PT409"});
  await assert.rejects(act(a,"restart",state),{code:"22023"});
  const final=state;
  for(let i=0;i<2;i++) assert.deepEqual((await act(a,"again",final)).rematch,{mine:true,ready:1,total:4});
  assert.equal((await act(a,"withdraw",final)).rematch.ready,0);
  await act(b,"again",final);
  const replacement={...b,client:randomUUID()};
  assert.equal((await join(replacement)).rematch.ready,0);
  await assert.rejects(act(b,"again",final),{code:"PT410"});
  await join(b);
  for(const p of [a,b,c]) await act(p,"again",final);
  await query("update trivia_private.daily_server_members set expires_at=clock_timestamp() where player_id=$1 and guild_id=$2",[c.id,guild]);
  assert.equal((await act(d,"again",final)).rematch.ready,3);
  await assert.rejects(act(c,"again",final),{code:"PT403"});
  assert.deepEqual((await act(c)).session,[]);
  await grant(c);
  state=await act(c,"again",final);
  assert.equal(state.phase,"pick");
  assert.equal(state.host,seats[0]);
  assert.equal(state.players.filter(p=>p.playing).length,4);
  assert.equal(state.players.find(p=>p.seat===arrival.me).playing,false);
  assert.ok(state.players.every(p=>p.score===0 && p.hits===0));
  assert.equal((await act(d,"again",final)).step,state.step);
  await round(c,b);
  await round(d,c);
  await round(a,b);
  assert.equal(state.phase,"final");
  assert.equal(state.rematch.ready,0);
  assert.equal((await act(a,"again",final)).rematch.ready,0);
  assert.deepEqual(state.session.find(p=>p.seat===seats[0]),{seat:seats[0],wins:1,games:2,accuracy:40,best:6});
  assert.deepEqual(state.session.find(p=>p.seat===seats[1]),{seat:seats[1],wins:1,games:2,accuracy:40,best:3});
  const totals=state.session;
  await act(c,"again",state);
  const fresh=await act(a,"back",state);
  assert.equal(fresh.next_picker,seats[1]);
  assert.deepEqual(fresh.session,totals);
  await act(a,"mode",fresh,1);
  state=await act(a,"start",fresh,1);
  assert.equal(state.picker,seats[0]);
  await tick(); // No suggestions. The team runs out of time.
  state=await tick();
  assert.equal(state.phase,"final");
  assert.deepEqual(state.session,totals);
  assert.equal(state.rematch.ready,0);
  await act(d,"leave",state);
  for(const p of [a,b,c]) state=await act(p,"again",state);
  assert.equal(state.phase,"question");
  assert.equal(state.mode,"climb");
  assert.equal(state.number,1);
  assert.deepEqual(state.climb.used,[]);
  assert.equal(state.players.filter(p=>p.playing).length,3);
  await tick();
  state=await tick();
  await act(b,"leave",state);
  await act(c,"leave",state);
  assert.deepEqual((await act(a,"again",state)).rematch,{mine:true,ready:1,total:1});
  assert.equal((await tick()).phase,"lobby");
  console.log("PASS Rematches, 2–0 and 2–1 rotation, scoped totals, expired grants, stale votes, spectators and Climb reset");
}
