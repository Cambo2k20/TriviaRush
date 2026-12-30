import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import {trivia,estimate} from './fixture-cards.mjs';

const read = file => readFileSync(new URL('../../'+file, import.meta.url),'utf8');

test('private daily packs, same-day attempts, scoring, expiry and data isolation', async ()=>{
 const db=await PGlite.create();
 try{
  await db.exec(read('scripts/test-supabase-bootstrap.sql'));
  for(const file of readdirSync(new URL('../../supabase/migrations/',import.meta.url)).sort()){
    if(file.endsWith('.sql')&&!file.startsWith('20261128202202_'))await db.exec(read('supabase/migrations/'+file));
  }
  await db.exec(read('supabase/seed.sql'));
  const [alice,bob,guest]=[randomUUID(),randomUUID(),randomUUID()];
  for(const [id,anon] of [[alice,false],[bob,false],[guest,true]]){
    await db.query('insert into auth.users(id,is_anonymous) values($1,$2)',[id,anon]);
    await db.query('insert into public.profiles(id,display_name) values($1,$2)',[id,'Daily Test '+id.slice(0,5)]);
  }
  async function rpc(player,mode,action='view',day=null,position=null,pick=null,role='authenticated'){
    return db.transaction(async tx=>{
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[player]);
      await tx.exec('set local role '+role);
      return (await tx.query('select public.daily_hub_challenge($1,$2,$3,$4,$5) as data',[mode,action,day,position,pick])).rows[0].data;
    });
  }
  const day=(await rpc(alice,'trivia')).day;
  assert.equal((await rpc(alice,'trivia')).status,'unavailable');
  assert.equal((await rpc(alice,'trivia','start',day)).status,'unavailable');
  await assert.rejects(rpc(guest,'trivia'),{code:'PT403'});
  await assert.rejects(rpc(alice,'trivia','view',null,null,null,'anon'),{code:'42501'});
  const insert=(mode,date,cards)=>db.query('insert into trivia_private.daily_hub_packs(mode,pack_day,cards) values($1,$2,$3::jsonb)',[mode,date,JSON.stringify(cards)]);
  const ordinaryEstimate={...estimate[0],id:'num-899999',fact_key:'ordinary.fixture',prompt:'Ordinary numerical fixture'};
  await db.query('insert into trivia_private.estimate_cards(card) values($1::jsonb)',[JSON.stringify(ordinaryEstimate)]);
  const duplicateOrdinaryEstimate=structuredClone(estimate);
  duplicateOrdinaryEstimate[0].fact_key=ordinaryEstimate.fact_key;
  await assert.rejects(insert('estimate',day,duplicateOrdinaryEstimate),{code:'22023'});
  const orig=await db.query('select count(*)::int n from public.trivia_questions');
  const normalEstimateCount=await db.query('select count(*)::int n from trivia_private.estimate_cards');
  await assert.rejects(insert('trivia',day,trivia.slice(0,4)),{code:'22023'});
  const duplicates=structuredClone(trivia);duplicates[1].options=['same','same','other'];
  await assert.rejects(insert('trivia',day,duplicates),{code:'22023'});
  const duplicateNormal=structuredClone(trivia);
  duplicateNormal[0].prompt=(await db.query('select question_text from public.trivia_questions limit 1')).rows[0].question_text;
  await assert.rejects(insert('trivia',day,duplicateNormal),{code:'22023'});
  const duplicateFact=structuredClone(trivia);duplicateFact[1].fact_key=duplicateFact[0].fact_key;
  await assert.rejects(insert('trivia',day,duplicateFact),{code:'23505'});
  const duplicateCat=structuredClone(trivia);duplicateCat[1].category_id=duplicateCat[0].category_id;
  await assert.rejects(insert('trivia',day,duplicateCat),{code:'22023'});
  const badEstimate=structuredClone(estimate);badEstimate[0].answer='101';
  await assert.rejects(insert('estimate',day,badEstimate),{code:'22023'});
  await insert('trivia',day,trivia);
  const overlapping=structuredClone(estimate);overlapping[0].fact_key=trivia[0].fact_key;
  await assert.rejects(insert('estimate',day,overlapping),{code:'23505'});
  await insert('estimate',day,estimate);
  assert.equal((await db.query('select count(*)::int n from trivia_private.daily_hub_card_keys')).rows[0].n,10);
  await assert.rejects(db.query("update trivia_private.daily_hub_packs set cards=cards where mode='trivia'"),{code:'22023'});
  await assert.rejects(db.query("delete from trivia_private.daily_hub_packs where mode='trivia'"),{code:'22023'});
  for(const role of ['anon','authenticated','service_role']){
    await assert.rejects(db.transaction(async tx=>{await tx.exec('set local role '+role);await tx.exec('select * from trivia_private.daily_hub_packs')}),{code:'42501'});
  }
  assert.equal((await rpc(alice,'trivia')).status,'ready');
  let a=await rpc(alice,'trivia','start',day);
  let b=await rpc(bob,'trivia','start',day);
  assert.deepEqual(a.question,b.question);
  assert.deepEqual(Object.keys(a.question).sort(),['category_id','options','prompt']);
  assert.equal(Date.parse(a.deadline)-Date.parse(a.server_now),15000);
  assert.equal((await rpc(alice,'trivia','start',day)).deadline,a.deadline);
  await assert.rejects(rpc(alice,'trivia','answer',day,2,0),{code:'PT409'});
  await assert.rejects(rpc(alice,'trivia','answer',day,1,3),{code:'22023'});
  for(let i=0;i<5;i++){
    a=await rpc(alice,'trivia','answer',day,i+1,i%3);
    assert.equal(a.review.length,i+1);assert.equal(a.correct_count,i+1);
    assert.deepEqual(a.review.at(-1).question.options,trivia[i].options);
    assert.equal(a.status,i===4?'complete':'reveal');
    assert.equal(a.question,undefined);
    const again=await rpc(alice,'trivia','answer',day,i+1,(i+1)%3);
    assert.deepEqual(again.review,a.review);
    assert.equal(again.points,a.points);
    if(i<4){
      await assert.rejects(rpc(alice,'trivia','answer',day,i+2,0),{code:'PT409'});
      a=await rpc(alice,'trivia','next',day,i+1);
      assert.equal(a.position,i+2);assert.equal(a.question.prompt,trivia[i+1].prompt);
      const stale=await rpc(alice,'trivia','next',day,i+1);assert.equal(stale.deadline,a.deadline);
    }
  }
  assert.equal(a.correct_count,5);assert.ok(a.points>=500&&a.points<=600);
  assert.equal((await rpc(alice,'trivia','start',day)).status,'complete');
  assert.equal((await rpc(bob,'trivia')).review.length,0);
  await db.query("update trivia_private.daily_hub_attempts set opened_at=clock_timestamp()-interval '20 sec' where player_id=$1 and mode='trivia'",[bob]);
  b=await rpc(bob,'trivia','view');assert.equal(b.status,'reveal');assert.equal(b.review[0].choice,null);
  assert.equal(b.points,0);assert.equal(b.elapsed_ms,15000);
  assert.equal((await rpc(alice,'estimate')).status,'ready');
  a=await rpc(alice,'estimate','start',day);b=await rpc(bob,'estimate','start',day);
  assert.deepEqual(a.question,b.question);
  assert.equal(Date.parse(a.deadline)-Date.parse(a.server_now),20000);
  assert.deepEqual(Object.keys(a.question).sort(),['category_id','max','min','precision','prompt','scale','start_tick','step','unit']);
  assert.equal(JSON.stringify(a).includes('Private fixture explanation'),false);
  await assert.rejects(rpc(alice,'estimate','answer',day,1,101),{code:'22023'});
  for(let i=0;i<5;i++){
    a=await rpc(alice,'estimate','answer',day,i+1,50);
    assert.equal(a.review[i].exact,true);assert.equal(a.review[i].points,1000);
    assert.equal(a.points,(i+1)*1000);assert.equal(a.question,undefined);
    assert.equal(a.review.at(-1).question.prompt,estimate[i].prompt);
    assert.equal(a.review.at(-1).question.answer,undefined);
    if(i<4)a=await rpc(alice,'estimate','next',day,i+1);
  }
  assert.equal(a.status,'complete');assert.equal(a.points,5000);
  await db.query("update trivia_private.daily_hub_attempts set opened_at=clock_timestamp()-interval '25 sec' where player_id=$1 and mode='estimate'",[bob]);
  b=await rpc(bob,'estimate','answer',day,1,50);assert.equal(b.review[0].estimate,null);
  assert.equal(b.points,0);assert.equal(b.elapsed_ms,20000);
  const oldDay=(await db.query('select ($1::date-1)::text as day',[day])).rows[0].day;
  const stale=await rpc(bob,'estimate','next',oldDay,1);
  assert.equal(stale.status,'reveal');assert.equal(stale.review.length,1);
  assert.deepEqual(await db.query('select count(*)::int n from public.trivia_questions'),orig);
  assert.deepEqual(await db.query('select count(*)::int n from trivia_private.estimate_cards'),normalEstimateCount);
  assert.equal((await db.query('select count(*)::int n from trivia_private.daily_hub_attempts')).rows[0].n,4);
  assert.equal((await db.query('select count(*)::int n from public.game_sessions')).rows[0].n,0);
  const board=(player,mode='trivia',scope='friends',guild=null,role='authenticated')=>
    db.transaction(async tx=>{
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[player]);
      await tx.exec('set local role '+role);
      return (await tx.query('select public.daily_hub_standings($1,$2,$3) data',[mode,scope,guild])).rows[0].data;
    });
  await assert.rejects(board(guest),{code:'PT403'});
  await assert.rejects(board(alice,'trivia','global',null,'anon'),{code:'42501'});
  await assert.rejects(board(alice,'other'),{code:'22023'});
  await assert.rejects(board(alice,'estimate','other'),{code:'22023'});
  assert.equal((await board(alice)).streak,1,'two modes count as one day');
  assert.deepEqual((await board(alice)).week,[day]);
  assert.equal((await board(bob)).streak,0,'unfinished attempts do not count');
  assert.equal((await board(bob)).leaders.length,0);
  const guild='123456789012345678';
  await assert.rejects(board(bob,'estimate','server',guild),{code:'PT403'});
  const score=(await board(bob,'estimate','global')).leaders;
  assert.equal(score.length,1);
  assert.deepEqual(Object.keys(score[0]).sort(),['correct_count','is_you','name','points','rank']);
  assert.equal(score[0].points,5000);
  assert.equal(score[0].is_you,false);
  await db.query("insert into public.friendships(requester_id,addressee_id,status) values($1,$2,'pending')",[alice,bob]);
  assert.deepEqual((await board(bob)).leaders,[]);
  await db.query("update public.friendships set status='accepted',accepted_at=now() where requester_id=$1",[alice]);
  assert.equal((await board(bob)).leaders.length,1);
  await db.query("insert into public.discord_links(discord_user_id,user_id,discord_username) values('101',$1,'Alice'),('102',$2,'Bob')",[alice,bob]);
  await db.query("select public.confirm_daily_server_member($1,'102',$2)",[bob,guild]);
  assert.deepEqual((await board(bob,'estimate','server',guild)).leaders,[]);
  await db.query("select public.confirm_daily_server_member($1,'101',$2)",[alice,guild]);
  assert.equal((await board(bob,'estimate','server',guild)).leaders.length,1);
  await assert.rejects(board(bob,'estimate','server','99999'),{code:'PT403'});
  await db.query('insert into trivia_private.player_blocks(owner_id,blocked_id) values($1,$2)',[alice,bob]);
  for(const scope of ['server','friends','global'])assert.deepEqual((await board(bob,'estimate',scope,guild)).leaders,[]);
  await db.query("update trivia_private.daily_server_members set expires_at=now()-interval '1 second' where player_id=$1",[bob]);
  await assert.rejects(board(bob,'estimate','server',guild),{code:'PT403'});
  await db.query('delete from trivia_private.player_blocks where owner_id=$1',[alice]);
  for(const offset of [1,2,4]){
    const cards=trivia.map((c,i)=>({...c,id:'daily-trivia-'+(600000+offset*10+i),
      fact_key:c.fact_key+'-'+offset,prompt:c.prompt+' day '+offset}));
    const when=(await db.query('select ($1::date-$2::int)::text d',[day,offset])).rows[0].d;
    await insert('trivia',when,cards);
    for(const id of [alice,bob])await db.query(`insert into trivia_private.daily_hub_attempts
      (mode,pack_day,player_id,finished_at,answers) values('trivia',$1,$2,$1::date::timestamptz,'[{},{},{},{},{}]')`,[when,id]);
  }
  assert.equal((await board(alice)).streak,3,'a missed day breaks the run');
  assert.equal((await board(bob)).streak,2,'today can still be played');
  await checkPractice({db,day,alice,bob,guest,insert,board});
  for(let i=0;i<6;i++){
    const id=randomUUID();
    await db.query('insert into auth.users(id) values($1)',[id]);
    await db.query("insert into public.profiles(id,display_name) values($1,$2)",[id,'Fixture '+i]);
    await db.query(`insert into trivia_private.daily_hub_attempts
      (mode,pack_day,player_id,finished_at,answers,points) values('trivia',$1,$2,now(),'[{},{},{},{},{}]',600)`,[day,id]);
  }
  const ranks=(await board(alice,'trivia','global')).leaders;
  assert.ok(ranks.slice(0,5).every(row=>row.rank===1));
  assert.equal(ranks.filter(row=>row.is_you).length,1,'include own score beyond the top five');
  assert.equal((await board(alice,'estimate','global')).leaders.length,1,'independent boards');
  await db.query("update auth.users set banned_until=now()+interval '10 minutes' where id=$1",[alice]);
  assert.deepEqual((await board(bob,'estimate','global')).leaders,[]);
  await assert.rejects(board(alice),{code:'PT403'});
 }finally{await db.close()}
});

async function checkPractice({db,day,alice,bob,guest,insert,board}){
 const date=delta=>new Date(Date.parse(day)+delta*86400000).toISOString().slice(0,10);
 const yesterday=date(-1),missed=date(-3);
 await insert('trivia',date(1),trivia.map((c,i)=>({...c,id:'daily-trivia-'+(800001+i),
   fact_key:'practice.future.'+i,prompt:'Synthetic future fixture '+i})));
 const call=(player,expr,params,role='authenticated')=>db.transaction(async tx=>{
   await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[player]);
   await tx.exec('set local role '+role);
   return (await tx.query('select '+expr+' as d',params)).rows[0].d;
 });
 const calendar=(player,month=day,role)=>call(player,'public.daily_hub_calendar($1)',[month],role);
 const play=(mode,when,action='start',run=null,pos=null,pick=null,player=alice,role)=>
   call(player,'public.daily_hub_practice($1,$2,$3,$4,$5,$6)',[mode,when,action,run,pos,pick],role);
 await insert('estimate',missed,estimate.map((c,i)=>({...c,id:'num-'+(777001+i),
   fact_key:'practice.estimate.'+i,prompt:'Synthetic practice estimate '+i})));
 const before=async()=>({
   ranked:(await db.query('select * from trivia_private.daily_hub_attempts order by mode,pack_day,player_id')).rows,
   streak:(await board(alice)).streak,week:(await board(alice)).week,
   leaders:(await board(alice,'trivia','global')).leaders,
   estimate:(await board(alice,'estimate','global')).leaders,
   sessions:(await db.query('select count(*) from public.game_sessions')).rows,
   wallet:(await db.query('select count(*) from trivia_private.wallet_entries')).rows
 });
 const original=await before();
 for(const id of [guest,null]){
   await assert.rejects(calendar(id),{code:'PT403'});
   await assert.rejects(play('trivia',yesterday,'start',null,null,null,id),{code:'PT403'});
 }
 await assert.rejects(calendar(alice,day,'anon'),{code:'42501'});
 await assert.rejects(play('trivia',yesterday,'start',null,null,null,alice,'anon'),{code:'42501'});
 await assert.rejects(call(alice,'(select count(*) from trivia_private.daily_hub_practice_runs)',[]),{code:'42501'});
 for(const when of [null,day,date(1),date(-90)])await assert.rejects(play('trivia',when),{code:'22023'});
 await assert.rejects(calendar(alice,date(1)),{code:'22023'});
 const data=await calendar(alice);
 assert.equal(data.today,day);
 assert.ok(!data.entries.some(e=>e.day===date(1)),'even a scheduled future pack stays hidden');
 assert.ok(data.entries.every(e=>e.day<=day&&!('answers' in e)&&!('player_id' in e)));
 const entry=async(player,when)=>(await calendar(player,when)).entries.find(e=>e.day===when);
 assert.equal((await entry(alice,yesterday)).ranked,true);
 assert.equal((await entry(alice,missed)).ranked,false);
 for(const [mode,when] of [['trivia',yesterday],['estimate',missed]]){
   const send=(action,n,pick,run=1)=>play(mode,when,action,run,n,pick);
   let s=await play(mode,when);
   assert.equal(s.status,'playing');assert.equal(s.run_no,1);assert.equal(s.practice,true);
   assert.equal(s.day,when);assert.equal(s.review.length,0);
   assert.equal((await play(mode,when)).deadline,s.deadline,'idempotent start');
   assert.equal((await entry(alice,when)).in_progress,true);
   await assert.rejects(send('answer',2,1),{code:'PT409'});
   await assert.rejects(send('replay'),{code:'PT409'});
   for(let n=1;n<=5;n++){
     assert.equal(s.position,n);
     for(const key of ['correct_index','answer','source','explanation','fact_key','id'])assert.ok(!(key in s.question));
     const pick=mode==='trivia'?(n-1)%3:50;
     s=await send('answer',n,pick);
     assert.equal(s.review.length,n);
     assert.equal((await send('answer',n,pick)).points,s.points);
     if(n<5)s=await send('next',n);
   }
   assert.equal(s.status,'complete');assert.equal(s.correct_count,5);
   if(mode==='estimate')assert.equal(s.points,5000);
   const own=await entry(alice,when);
   assert.equal(own.practised,true);assert.equal(own.ranked,when===yesterday);
   assert.equal(own.score,s.points);
   assert.equal((await entry(bob,when)).practised,false);
   assert.equal((await entry(bob,when)).score,null);
   assert.equal((await send('replay')).run_no,2);
   await assert.rejects(send('replay'),{code:'PT409'});
   await assert.rejects(send('answer',1,0),{code:'PT409'});
   assert.equal((await entry(alice,when)).practised,true,'completed practice survives replay');
   await db.query("update trivia_private.daily_hub_practice_runs set opened_at=now()-interval '45 days' where player_id=$1 and mode=$2",[alice,mode]);
   const expired=await send('view',null,null,2);
   assert.equal(expired.status,'reveal');assert.equal(expired.points,0);
   assert.equal(expired.review.length,1);
 }
 assert.deepEqual(await before(),original,'no ranked attempt, streak repair, board, session or wallet change');
 await db.query("update auth.users set banned_until=now()+interval '10 minutes' where id=$1",[bob]);
 await assert.rejects(calendar(bob),{code:'PT403'});
 await db.query('update auth.users set banned_until=null where id=$1',[bob]);
}
