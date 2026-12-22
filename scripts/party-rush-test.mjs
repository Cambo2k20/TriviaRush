import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { testClimb } from "./climb-test.mjs";
import { testPartyHistory } from "./party-history-test.mjs";
import { testCompetition } from "./party-competition-test.mjs";
import { testPartyCollection } from "./party-collection-test.mjs";
import { testSeriesAndSocial } from "./party-series-social-test.mjs";
import { testRematches } from "./party-rematch-test.mjs";
import { testPartySolo } from "./party-solo-test.mjs";

export async function testPartyRush(db) {
  const guild = "123456789012345678";
  const room = "i-12345-gc-123456789012345678-300";
  const query = (sql, args=[]) => db.query(sql, args);
  const one = async (sql, args) => (await query(sql,args)).rows[0];
  // Check the server's interval on entry, before another view updates touched.
  const assertClock = async (state,seconds) => {
    const {ms}=await one(`select (extract(epoch from expires_at-touched)*1000)::int as ms
      from trivia_private.party_rooms where step=$1`,[state.step]);
    assert.equal(ms,seconds*1000,`${state.climb?"Climb":"Rush"} ${state.phase} duration`);
  };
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
  await assert.rejects(as(a,"select * from trivia_private.party_seen"),{code:"42501"});
  await assert.rejects(as(a,"select trivia_private.party_deck(gen_random_uuid(),null)"),{code:"42501"});
  await assert.rejects(as(a,"select * from trivia_private.party_category_order('1',now())"),{code:"42501"});
  const seenCount = async () => (await one(
    "select count(*)::int as n from trivia_private.party_seen where guild_id=$1",[guild])).n;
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
  for (let round=0;round<2;round++) {
    assert.equal(state.phase,"pick");
    assert.equal(state.picker,round%2 ? second.me : first.me);
    assert.equal(state.categories.length,3);
    assert.equal(state.question,null);
    assert.ok(state.categories.every(x=>!categories.has(x.label)));
    const picker=round%2 ? b : a;
    await assert.rejects(rpc(picker===a?b:a,"pick",state,0),{code:"PT409"});
    state=round===1 ? await tick() : await rpc(picker,"pick",state,1);
    assert.equal(state.phase,"ready");
    assert.equal(await seenCount(),round*3,"Future cards must not count as shown");
    assert.equal(state.question,null);
    categories.add(state.category);
    for (let index=0;index<3;index++) {
      const n=3*round+index+1;
      state=await tick();
      assert.equal(state.phase,"question");
      await assertClock(state,15);
      assert.equal(state.number,n);
      assert.equal(state.question.difficulty,["easy","medium","hard"][index]);
      assert.equal(state.question.answer,null);
      assert.equal(state.question.id,undefined);
      assert.equal(await seenCount(),n);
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
      await assertClock(state,1);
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
    assert.equal(state.phase,round===1?"final":"standings");
    await assertClock(state,round===1?30:3);
    assert.equal(seat(state,first.me).rank,1);
    assert.equal(seat(state,first.me).rounds_won,round+1);
    if(round===0) state=await tick();
  }
  assert.equal(prompts.size,6);
  assert.equal(categories.size,2);
  assert.equal(seat(state,first.me).stats.best,6);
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
  console.log("PASS Verified parties, isolation, host transfer, 16 seats, spectators, 2–0 sweep, timed scoring, retries, hidden choices and awards");
  const play = (user, action="view", data, choice) => rpc(user,"v2:"+action,data,choice,"small");
  const advance = async () => {
    await query("update trivia_private.party_rooms set expires_at=now()-interval '1 second' where instance_id='small'");
    return play(a);
  };
  const host = await play(a,"join");
  const friend = await play(b,"join");
  const third = await play(c,"join");
  const pick = await play(a,"start",host,0);
  const category = pick.categories[0].id;
  await play(a,"pick",pick,0);
  const question = await advance();
  assert.equal(question.phase,"question");
  assert.ok(Date.parse(question.membership_expires_at)>Date.parse(question.server_now));
  const currentRoom = (await one("select id from trivia_private.party_rooms where instance_id='small'")).id;
  const disconnect = id => query("update trivia_private.party_seats set seen=clock_timestamp()-interval '18 seconds' where seat=$1",[id]);
  await disconnect(third.me);
  const locked = await play(a,"answer",question,0);
  assert.equal(locked.phase,"question");
  assert.equal(seat(locked,third.me).online,false);
  assert.equal(seat(locked,third.me).left,false);
  await query("update trivia_private.daily_server_members set expires_at=clock_timestamp() where player_id=$1",[b.id]);
  await query("select trivia_private.privacy_maintenance()");
  await assert.rejects(play(b,"join"),{code:"PT403"});
  await assert.rejects(rpc(b,"join",null,null,"unverified-room"),{code:"PT403"});
  const reveal = await play(b,"answer",locked,1);
  assert.equal(reveal.phase,"reveal");
  assert.equal(seat(reveal,friend.me).choice,1);
  assert.equal(seat(reveal,third.me).choice,undefined);
  await query("update trivia_private.daily_server_members set expires_at=now()-interval '16 minutes' where player_id=$1",[b.id]);
  await assert.rejects(play(b),{code:"PT403"});
  await query("select trivia_private.privacy_maintenance()");
  assert.equal(await one("select 1 from trivia_private.daily_server_members where player_id=$1",[b.id]),undefined);
  await grant(b);
  assert.equal((await play(c,"join")).me,third.me);
  const next = await advance();
  await play(c,"leave");
  const only = await play(a,"answer",next,1);
  assert.equal(seat(only,third.me).left,true);
  await play(b,"leave");
  const solo = await play(a);
  assert.equal(solo.phase,"reveal");
  assert.equal(seat(solo,friend.me).left,true);
  assert.equal(seat(await play(b,"join"),friend.me).score,seat(reveal,friend.me).score);
  assert.equal(await seenCount(),8);

  // Fill a server's category except for three known cards. A second room
  // must use those first and another guild must not inherit this history.
  const ids = (await query(`select distinct on (difficulty) id from public.trivia_questions where is_active and category_id=$1
    and id not in (select question_id from trivia_private.party_seen where guild_id=$2) order by difficulty,id`,
    [category,guild])).rows.map(r=>r.id);
  assert.equal(ids.length,3);
  await db.exec("begin");
  try {
    // Isolate the recycling fixture from previous unfinished games.
    await query("update trivia_private.party_rooms set phase='lobby',cards=null where guild_id=$1",[guild]);
    await query(`insert into trivia_private.party_seen select $1,id,now() from public.trivia_questions
      where is_active and category_id=$2 and id<>all($3::bigint[]) on conflict do nothing`,[guild,category,ids]);
    const draw = async id => (await one("select trivia_private.party_deck($1,$2) as deck",[id,category])).deck.map(q=>q.id);
    const other = (await one("select id from trivia_private.party_rooms where instance_id='other-instance'")).id;
    assert.deepEqual(new Set(await draw(other)),new Set(ids));
    // The next room must not take a deal that is about to be shown. It
    // becomes available again if the first group leaves before the countdown.
    await query(`update trivia_private.party_rooms set phase='ready',touched=clock_timestamp(),
      cards=trivia_private.party_deck(id,$2) where id=$1`,[currentRoom,category]);
    assert.ok((await draw(other)).every(id=>!ids.includes(id)),"Avoid a neighbouring room's deal");
    await query("update trivia_private.party_rooms set phase='lobby',cards=null where id=$1",[currentRoom]);
    assert.deepEqual(new Set(await draw(other)),new Set(ids),"Undisplayed questions are still fresh");
    await query("update trivia_private.party_rooms set guild_id='112233' where id=$1",[currentRoom]);
    await query("insert into trivia_private.party_seen select '112233',unnest($1::bigint[]),now()",[ids]);
    assert.ok((await draw(currentRoom)).every(id=>!ids.includes(id)));
    await query("insert into trivia_private.party_seen select $1,unnest($2::bigint[]),now()-interval '2 days'",[guild,ids]);
    assert.deepEqual(new Set(await draw(other)),new Set(ids),"Recycle the oldest after exhaustion");
  } finally { await db.exec("rollback"); }
  console.log("PASS Connected answers, explicit leave, reconnects, bounded membership, server-specific coverage and recycling");
  await testPartyRotation(db,one,query);
  await testClimb({query,one,people,rpc,seenCount,assertClock});
  await testPartyHistory({db,query,one,as,people,grant,guild});
  await testCompetition({db,query,one,as,people,grant,guild});
  await testPartyCollection({db,query,one,as,people,grant,guild});
  await testSeriesAndSocial({db,query,one,people});
  await testRematches({people,rpc,one,query,as,grant,guild});
  await testPartySolo({people,rpc,one,query,as,grant,guild,assertClock});
}

async function testPartyRotation(db,one,query) {
  const guild="923456789012345678";
  await db.exec("begin");
  try {
    const {id}=await one("insert into trivia_private.party_rooms(guild_id,instance_id) values ($1,'rotation') returning id",[guild]);
    const {deck}=await one("select trivia_private.climb_deck($1) as deck",[id]);
    assert.equal(deck.length,15);
    assert.equal(new Set(deck.slice(0,12).map(q=>q.category)).size,12,"Spread a fresh ladder across categories");
    assert.equal(new Set(deck.map(q=>q.id)).size,15,"All three swaps are different cards");

    // Two unseen alternatives per tier. Defer a second house sigil and
    // a second Joffrey poisoning question, then allow them before any rerun.
    const hold=["got_022","got_042"], fresh=["got_002","got_046"];
    const mark=keys=>query(`insert into trivia_private.party_seen
      select $1,id,clock_timestamp() from public.trivia_questions where question_key=any($2)
      on conflict (guild_id,question_id) do update set seen_at=excluded.seen_at`,[guild,keys]);
    await query(`insert into trivia_private.party_seen
      select $1,id,now()-interval '1 day' from public.trivia_questions
      where category_id='game_of_thrones' and question_key<>all($2)`,[guild,[...hold,...fresh]]);
    await mark(["got_019","got_041"]);
    const firstTwo=async()=> (await query(`select q.question_key
      from jsonb_array_elements(trivia_private.party_deck($1,'game_of_thrones')) with ordinality d(card,n)
      join public.trivia_questions q on q.id=(card->>'id')::bigint where n<=2 order by n`,[id])).rows.map(x=>x.question_key);
    assert.deepEqual(await firstTwo(),fresh);
    await mark(fresh);
    assert.deepEqual(await firstTwo(),hold);
  } finally { await db.exec("rollback"); }
  console.log("PASS Fresh Climb categories, related question spacing and last unseen cards");
}
