import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Exercise the authenticated RPC, including early reveals, rejoining and the
// real end-of-game trigger. Only advance clocks and inspect private fixtures.
export async function testPartySolo({people,rpc,one,query,as,grant,guild,assertClock}) {
  const [a,b]=people;
  const room="solo-discord";
  const act=(p,kind="view",state,pick)=>rpc(p,"v2:"+kind,state,pick,room);
  const tick=async()=>{
    await query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1",[room]);
    return act(a);
  };
  const answer=async()=>{
    const {card}=await one("select cards->(case when climb is null then (qno-1)%3 else qno-1 end) card from trivia_private.party_rooms where instance_id=$1",[room]);
    return card.options.indexOf(card.answer);
  };
  const seat=d=>d.players.find(x=>x.seat===d.me);
  const shown=new Set();
  const checkFresh=d=>{
    assert.equal(d.phase,"question");
    assert.ok(!shown.has(d.question.prompt),"A later solo game repeated a previously shown question");
    shown.add(d.question.prompt);
  };
  const games=async()=> (await one("select count(*)::int n from trivia_private.party_games where guild_id=$1",[guild])).n;
  const before=await games();
  await grant(a);
  await grant(b);
  await assert.rejects(as(a,"select * from trivia_private.party_solo_stats"),{code:"42501"});
  const lobby=await act(a,"join");
  assert.deepEqual(lobby.solo_stats,{});
  const second=await act(b,"join");
  await assert.rejects(act(a,"solo",lobby,0),{code:"PT409"});
  await assert.rejects(act(b,"solo",second,0),{code:"PT409"});
  await act(b,"watch",second);
  await assert.rejects(act(a,"start",lobby,0),{code:"PT409"});
  await assert.rejects(act(a,"solo",lobby,1),{code:"PT409"});
  let state=await act(a,"solo",lobby,0);
  assert.equal(state.phase,"pick");
  assert.equal(state.solo,true);
  let previousTopics=new Set();
  const race=async(perfect)=>{
    const topics=new Set();
    for(let round=0;round<3;round++){
      assert.equal(state.picker,state.me);
      assert.equal(state.number,round*3+1);
      assert.ok(state.categories.every(c=>!previousTopics.has(c.label)),
        "Keep the last game's categories out of the rematch when there are alternatives");
      state=await act(a,"pick",state,0);
      topics.add(state.category);
      for(let i=1;i<=3;i++){
        const q=await tick();
        checkFresh(q);
        assert.equal(q.question.answer,null);
        assert.equal(q.solo,true);
        if(round===0 && i===1){
          const spectator=await act(b,"join");
          assert.equal(seat(spectator).playing,false);
          assert.equal(spectator.solo_stats,undefined);
          await assert.rejects(act(b,"answer",spectator,0),{code:"PT409"});
        }
        const right=await answer();
        const reveal=await act(a,"answer",q,perfect?right:(right+1)%3);
        assert.equal(reveal.phase,"reveal");
        await assertClock(reveal,1);
        const me=seat(reveal);
        assert.equal(me.fastest,false);
        assert.equal(me.rounds_won,0);
        assert.equal(me.points,perfect?200-Math.floor(me.ms/150)+(i===3?50:0):0);
      }
      state=await tick();
      if(round!==2){
        assert.equal(state.phase,"standings");
        await assertClock(state,3);
        state=await tick();
      }
    }
    assert.equal(topics.size,3);
    previousTopics=topics;
    assert.equal(state.phase,"final");
    assert.equal(state.number,9);
    assert.deepEqual(state.session,[]);
  };
  await race(true);
  const score=seat(state).score;
  assert.deepEqual(state.solo_stats.rush,{games:1,best:score,average:score,hits:9,accuracy:100,streak:9,record:true});
  const old=state;
  assert.equal((await act(b)).solo_stats,undefined);
  await assert.rejects(act(b,"again",state),{code:"PT409"});
  state=await act(a,"again",state);
  assert.equal(state.phase,"pick");
  assert.equal((await act(a,"again",old)).step,state.step);
  assert.equal(state.solo_stats.rush.record,false);
  await race(false);
  assert.deepEqual(state.solo_stats.rush,{games:2,best:score,average:Math.round(score/2),hits:9,accuracy:50,streak:9,record:false});
  state=await act(a,"back",state);
  assert.equal(state.solo_stats.rush.best,score);
  assert.deepEqual((await act(b)).solo_stats,{});
  assert.equal((await one("select last_category_at from trivia_private.party_seats where seat=$1",[state.me])).last_category_at,null);
  assert.equal((await rpc(a,"v2:join",null,null,"another-solo-room")).solo_stats.rush.best,score);
  const otherGuild="776655443322110099";
  await query("select public.confirm_daily_server_member($1,$2,$3)",[a.id,a.discord,otherGuild]);
  assert.deepEqual((await rpc(a,"v2:join",null,null,"other-server-solo",otherGuild)).solo_stats,{});
  state=await act(a,"mode",state,1);
  assert.equal(state.solo_stats.climb,undefined);
  state=await act(a,"solo",state,1);
  assert.equal(state.solo,true);
  state=await act(a,"fifty",state);
  assert.equal(state.climb.removed.length,1);
  for(let n=1;n<=12;n++){
    checkFresh(state);
    assert.equal(state.number,n);
    assert.equal(state.picker,state.me);
    const correct=await answer();
    state=await act(a,"suggest",state,correct);
    state=await act(a,"lock",state,correct);
    assert.equal(state.phase,"reveal");
    await assertClock(state,2);
    if(n===4 || n===8) assert.equal(state.climb.safe,n===4?100:2000);
    state=await tick();
  }
  assert.equal(state.phase,"final");
  assert.equal(state.climb.result,"summit");
  assert.deepEqual(state.solo_stats.climb,{games:1,best:100000,average:100000,cleared:12,record:true,summits:1,banked:0});
  assert.equal((await act(b)).solo_stats,undefined);
  state=await act(a,"again",state);
  assert.equal(state.number,1);
  assert.deepEqual(state.climb.used,[]);
  assert.equal(state.climb.points,0);
  checkFresh(state);
  const correct=await answer();
  await act(a,"suggest",state,correct);
  await act(a,"lock",state,correct);
  state=await tick();
  checkFresh(state);
  state=await act(a,"bank",state);
  assert.equal(state.climb.points,10);
  assert.deepEqual(state.solo_stats.climb,{games:2,best:100000,average:50005,cleared:12,record:false,summits:1,banked:1});
  assert.equal(state.solo_stats.rush.games,2);
  assert.equal(await games(),before);
  await query("update trivia_private.daily_server_members set expires_at=clock_timestamp() where player_id=$1 and guild_id=$2",[a.id,guild]);
  assert.equal((await act(a)).solo_stats,undefined);
  await assert.rejects(act(a,"again",state),{code:"PT403"});
  await grant(a);
  state=await act(a,"again",state);
  await act({...a,client:randomUUID()},"leave",state);
  assert.equal((await act(a)).phase,"question");
  await act(a,"leave",state);
  const returned=await act(b);
  assert.equal(returned.phase,"lobby");
  assert.equal(returned.host,returned.me);
  await act(b,"play",returned);
  await act(a,"join");
  state=await act(b,"start",returned,0);
  assert.equal(state.players.filter(p=>p.playing).length,2);
  assert.ok(!state.solo);
  assert.equal(await games(),before);
  // A multiplayer game stays multiplayer when one person goes offline.
  await act(b,"leave",state);
  assert.ok(!(await act(a)).solo);
  const empty="another-solo-room";
  const start=await rpc(a,"v2:solo",await rpc(a,"v2:view",null,null,empty),0,empty);
  await query("update trivia_private.party_seats set seen=clock_timestamp()-interval '17 seconds' where seat=$1",[start.me]);
  const replacement=await rpc(b,"v2:join",null,null,empty);
  assert.equal(replacement.phase,"lobby");
  assert.equal(replacement.me,replacement.host);
  assert.deepEqual(replacement.solo_stats,{});
  const count=async()=> (await one("select count(*)::int n from trivia_private.party_solo_stats where player_id=$1",[a.id])).n;
  assert.equal(await count(),2);
  await query("delete from public.discord_links where user_id=$1",[a.id]);
  assert.equal(await count(),0);
  console.log("PASS Discord solo scores, full Climb, banking, replay, private stats, disconnects, handoff and unlink");
}
