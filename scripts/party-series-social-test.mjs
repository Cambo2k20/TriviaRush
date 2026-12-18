import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Land the migration between the two players' answers to the first question.
// The original match must still reach question 15. The rematch uses new rules.
export async function testSeriesUpgrade(db,sql) {
  const guild="934567890", room="upgrade";
  const players=[0,1].map(i=>({id:randomUUID(),client:randomUUID(),discord:String(870000+i)}));
  const [a,b]=players;
  const query=(statement,args=[])=>db.query(statement,args);
  async function rpc(p,action="view",state,pick=null) {
    await query("select set_config('request.jwt.claim.sub',$1,false)",[p.id]);
    return (await query("select public.party_rush($1,$2,$3,$4,$5,$6) result",
      [guild,room,p.client,"v2:"+action,state?.step??null,pick])).rows[0].result;
  }
  async function tick() {
    await query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where guild_id=$1",[guild]);
    return rpc(a);
  }
  for(const p of players) {
    await query("insert into auth.users(id) values($1)",[p.id]);
    await query("insert into public.profiles(id,display_name) values ($1,$2)",[p.id,"Series"+p.discord]);
    await query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,$2,'Pending')",[p.id,p.discord]);
    await query("select public.confirm_daily_server_member($1,$2,$3)",[p.id,p.discord,guild]);
  }
  const lobby=await rpc(a,"join");
  await rpc(b,"join");
  await rpc(a,"pick",await rpc(a,"start",lobby,0),0);
  const card=await tick();
  const before=await rpc(a,"answer",card,0);
  await db.exec(sql);
  const after=await rpc(a);
  assert.equal(after.best_of_three,false);
  assert.equal(after.step,before.step);
  assert.equal(after.deadline,before.deadline);
  assert.deepEqual(after.question,before.question);
  assert.ok(after.players.find(p=>p.seat===lobby.me).locked);
  let state=await rpc(b,"answer",card,1);
  for (let i=0;state.phase!=="final" && i<50;i++) state=await tick();
  assert.equal(state.phase,"final");
  assert.equal(state.number,15);
  const results=await query("select questions from trivia_private.party_games where guild_id=$1",[guild]);
  assert.deepEqual(results.rows,[{questions:15}]);
  const next=await rpc(a,"start",await rpc(a,"back",state),0);
  assert.ok(next.best_of_three && next.picker===lobby.me);
  await query("delete from trivia_private.party_rooms where guild_id=$1",[guild]);
  await query("delete from trivia_private.party_games where guild_id=$1",[guild]);
  await query("delete from auth.users where id=any($1)",[players.map(p=>p.id)]);
  console.log("PASS Active Party Rush keeps its card, deadline, answer and 15 questions through upgrade, then switches on rematch");
}

export async function testSeriesAndSocial({db,query,one,people}) {
  const [a,b,c,d]=people.slice(5);
  const guild="734578923", room="series";
  const as=async(p,sql,args=[])=>{
    await db.exec("savepoint attempt");
    try {
      await query("select set_config('request.jwt.claim.sub',$1,true)",[p.id]);
      await db.exec("set local role authenticated");
      return (await one("select "+sql+" as result",args)).result;
    } catch(error) {
      await db.exec("rollback to attempt");
      throw error;
    } finally {await db.exec("reset role; release savepoint attempt");}
  };
  const party=(p,action="view",state,pick=null)=>as(p,"public.party_rush($1,$2,$3,$4,$5,$6)",
    [guild,room,p.client,"v2:"+action,state?.step??null,pick]);
  const social=(p,state,action,seat=null,code=null)=>as(p,"public.party_social($1,$2,$3,$4,$5,$6,'mixed',30,$7)",
    [guild,room,p.client,state.step,action,seat,code]);
  const beat=(p,visible=true)=>as(p,"public.update_friend_presence($1,$2)",[p.client,visible]);
  const friends=async p=>(await as(p,"public.get_social_dashboard()")).friends;
  const status=async(p,who)=>(await friends(p)).find(f=>f.player_id===who.id)?.presence_status;
  const tick=async p=>{
    await query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1",[room]);
    return party(p);
  };
  await db.exec("begin");
  try {
    // Leave the 16-seat capacity fixture before testing the new lobby.
    await query("update trivia_private.party_seats set seen='-infinity' where player_id=any($1)",[[a.id,b.id,c.id,d.id]]);
    for(const p of [a,b,c,d]) {
      await query("select public.confirm_daily_server_member($1,$2,$3)",[p.id,p.discord,guild]);
    }
    const first=await party(a,"join");
    const second=await party(b,"join");
    const third=await party(c,"join");
    const lobby=await party(a);
    assert.ok(!JSON.stringify(lobby).includes("account_number"));
    assert.ok(!JSON.stringify(lobby).includes(b.id));
    await assert.rejects(social(d,lobby,"add",second.me),{code:"PT409"});
    await assert.rejects(social(a,lobby,"add",first.me),{code:"PT409"});
    await assert.rejects(social({...a,client:randomUUID()},lobby,"add",second.me),{code:"PT409"});
    await assert.rejects(social(a,{step:randomUUID()},"live",second.me),{code:"PT409"});
    await query("update trivia_private.party_seats set seen=clock_timestamp()-interval '17 seconds' where seat=$1",[second.me]);
    await assert.rejects(social(a,lobby,"live",second.me),{code:"PT409"});
    await query("update trivia_private.party_seats set seen=clock_timestamp() where seat=$1",[second.me]);
    for (const p of [a,b]) {
      await query("update trivia_private.daily_server_members set expires_at=now() where player_id=$1 and guild_id=$2",[p.id,guild]);
      await assert.rejects(social(a,lobby,"add",second.me),{code:"PT409"});
      await query("select public.confirm_daily_server_member($1,$2,$3)",[p.id,p.discord,guild]);
    }
    await query("insert into trivia_private.player_blocks(owner_id,blocked_id) values ($1,$2)",[b.id,a.id]);
    for (const action of ["add","live","turn_based"]) await assert.rejects(social(a,lobby,action,second.me),{code:"PT409"});
    await query("delete from trivia_private.player_blocks where owner_id=$1",[b.id]);
    assert.equal((await social(a,lobby,"add",second.me)).friend,"outgoing");
    assert.equal((await party(b)).players.find(p=>p.seat===first.me).friend,"incoming");
    await assert.rejects(social(a,lobby,"add",second.me),{code:"PT409"});
    await assert.rejects(social(b,lobby,"add",first.me),{code:"PT409"});
    assert.equal((await social(b,lobby,"accept",first.me)).friend,"friends");
    await assert.rejects(social(a,lobby,"add",second.me),{code:"PT409"});
    await social(a,lobby,"add",third.me);
    assert.equal((await social(c,lobby,"decline",first.me)).friend,"none");
    await social(a,lobby,"add",third.me);
    await social(c,lobby,"accept",first.me);
    await query("update public.profiles set display_name=case when id=$1 then 'RacerB' else 'RacerBB' end where id in ($1,$2)",[b.id,c.id]);
    await beat(b);
    assert.equal(await status(a,b),"Online");
    assert.equal(await status(a,c),"Offline");
    assert.equal(await status(d,b),undefined);
    await query("update trivia_private.friend_presence set seen_at=now()-interval '65 seconds' where player_id=$1",[b.id]);
    assert.equal(await status(a,b),"Offline");
    await beat(b);
    const otherTab={...b,client:randomUUID()};
    await beat(otherTab);
    await beat(b,false);
    assert.equal(await status(a,b),"Online");
    await beat(otherTab,false);
    assert.equal(await status(a,b),"Offline");
    await beat(b);
    await assert.rejects(as(a,"(select count(*) from trivia_private.friend_presence)"),{code:"42501"});

    // A rejoining seat can have a smaller seat number than the first arrival.
    await query("update trivia_private.party_seats set joined=clock_timestamp()+interval '1 second' where seat=$1",[first.me]);
    const watcher=await party(d,"join");
    await party(d,"watch",watcher);
    let state=await party(b,"start",lobby,0);
    assert.equal(await status(a,b),"In a game");
    await assert.rejects(social(a,lobby,"live",second.me),{code:"PT409"});
    // B wins rounds one and three by one answer. A scores more points overall.
    for (const [round,picker] of [b,c,a].entries()) {
      assert.equal(state.phase,"pick");
      assert.equal(state.picker,[second.me,third.me,first.me][round]);
      await party(picker,"pick",state,0);
      for(let i=0;i<3;i++) {
        const question=await tick(b);
        const {card}=await one("select cards->((qno-1)%3) card from trivia_private.party_rooms where instance_id=$1",[room]);
        const right=card.options.indexOf(card.answer), wrong=(right+1)%3;
        await party(a,"answer",question,round===1?right:wrong);
        await party(b,"answer",question,round!==1&&i===0?right:wrong);
        state=await party(c,"answer",question,wrong);
        assert.equal(state.phase,"reveal");
      }
      if(round<2) {
        assert.equal((await tick(b)).phase,"standings");
        state=await tick(b);
      }
    }
    const history=await as(b,"public.get_party_history($1)",[guild]);
    assert.equal(history.games[0].questions,9,"Save on last reveal even if nobody polls again");
    const [winner,runner]=history.games[0].players;
    assert.ok(winner.you && winner.rounds_won===2 && winner.score<runner.score);
    assert.equal(winner.awards.champion,winner.score);
    assert.equal(runner.awards.champion,undefined);
    assert.equal((await as(b,"public.get_party_competition($1)",[guild])).me.questions,9);
    const rivals=await as(b,"public.get_party_collection($1)",[guild]);
    assert.ok(rivals.rivals.every(r=>r.wins===1));
    const end=await tick(b);
    assert.equal(end.phase,"final");
    assert.equal(end.players[0].seat,second.me);
    assert.equal((await as(b,"public.get_party_history($1)",[guild])).games.length,1);
    const fresh=await party(b,"back",end);
    assert.ok(fresh.players.every(p=>p.rounds_won===0));
    assert.equal(await status(a,b),"Online");

    // Two players tied for round three on its last timeout. Seed the previous
    // scores to exercise both the points tiebreak and a fully shared finish.
    for (const tie of [false,true]) {
      await db.exec("savepoint tiedRound");
      const pick=await party(b,"start",fresh,0);
      await party(b,"pick",pick,0);
      await tick(b);
      await query("update trivia_private.party_rooms set qno=9 where instance_id=$1",[room]);
      await query(`update trivia_private.party_seats set rounds_won=1,round_score=200,
        score=case when seat=$1 then $2 else 600 end where seat in ($1,$3)`,[second.me,tie?600:650,first.me]);
      const reveal=await tick(b);
      assert.equal(reveal.phase,"reveal");
      assert.ok(reveal.players.every(p=>!p.won_round && p.rounds_won<=1));
      const finish=await tick(b);
      assert.equal(finish.phase,"final");
      assert.equal(finish.players.filter(p=>p.rank===1).length,tie?2:1);
      if(!tie) assert.equal(finish.players[0].seat,second.me);
      const saved=(await as(b,"public.get_party_history($1)",[guild])).games[0];
      assert.equal(saved.players.filter(p=>p.awards.champion).length,tie?2:1);
      await db.exec("rollback to tiedRound; release savepoint tiedRound");
    }

    const live=await social(a,fresh,"live",second.me);
    assert.ok(live.match_id&&live.room_code);
    assert.equal(await status(a,b),"Online","Pending invitations are not active games");
    assert.equal((await party(c)).invite,null);
    assert.equal((await party(b)).invite.code,live.room_code);
    await assert.rejects(social(c,fresh,"join",null,live.room_code),{code:"PT409"});
    await assert.rejects(social(a,fresh,"live",second.me),{code:"PT409"});
    assert.equal((await social(b,fresh,"join",null,live.room_code)).match_id,live.match_id);
    assert.equal(await status(a,b),"In a game");
    const turn=await social(c,fresh,"turn_based",watcher.me);
    assert.equal(turn.match_format,"turn_based");
    assert.equal(turn.status,"host_turn");
    assert.equal(turn.duration_seconds,30);
    console.log("PASS Frozen pick order, 2–1 beats higher points, private requests, exact friend presence and both roster duel formats");
  } finally {await db.exec("rollback");}
}
