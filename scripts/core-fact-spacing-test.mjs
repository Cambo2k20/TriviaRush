import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { testSoloQuestionOrder } from "./solo-question-order-test.mjs";

const db=new PGlite();
const sql=f=>readFileSync(new URL("../"+f,import.meta.url),"utf8");
const rows=async(s,p=[])=>(await db.query(s,p)).rows;
const one=async(s,p)=>(await rows(s,p))[0];
const files=readdirSync("supabase/migrations").filter(f=>f.endsWith(".sql")&&!f.includes("finalise_overdue_solo_runs")).sort();
const upgrade=files.filter(f=>f.includes("_core_depth_")||f.includes("_fact_spacing"));
const before=process.argv.includes("--before");
const seed=process.env.TRIVIA_PREVIOUS_SEED && process.argv.includes("--upgrade")
  ?readFileSync(process.env.TRIVIA_PREVIOUS_SEED,"utf8"):sql("supabase/seed.sql");
const run=async f=>{try{await db.exec(sql("supabase/migrations/"+f))}catch(e){throw Error(f+" "+e.message)}};
const tiber=["history-001","geography-044"],hugo=["entertainment-045","entertainment-078"];
const both=[...tiber,...hugo];
const seen=async(id,g="701")=>rows(`insert into trivia_private.party_seen(guild_id,question_id,seen_at)
 select $1,id,clock_timestamp() from public.trivia_questions where question_key=$2
 on conflict(guild_id,question_id) do update set seen_at=excluded.seen_at`,[g,id]);
const rush=async(room,cat)=> (await rows(`select q.question_key k from
 jsonb_array_elements(trivia_private.party_deck($1,$2)) with ordinality d(card,n)
 join public.trivia_questions q on q.id=(card->>'id')::bigint order by n`,[room,cat])).map(x=>x.k);
const solo=async(team,cat,n)=>(await rows(`select q.question_key k from trivia_private.draw_questions($1,$2,$3) d
 join public.trivia_questions q on q.id=d.question_id order by slot`,[team,cat,n])).map(x=>x.k);
const protect=deck=>{for (const pair of [tiber,hugo])assert(deck.filter(x=>pair.includes(x)).length<=1,"Same fact in deck "+pair.join(" + "))};
try{
 await db.exec(sql("scripts/test-supabase-bootstrap.sql"));
 for(const f of files)if(!upgrade.includes(f))await run(f);
 if(!process.argv.includes("--upgrade")&&!before)for(const f of upgrade)await run(f);
 await db.exec(seed);
 if(process.argv.includes("--upgrade")&&!process.env.TRIVIA_PREVIOUS_SEED){
  // Reconstruct the historical bank from this seed in disposable PGlite.
  const manifest=JSON.parse(sql("data/questions.json"));
  const keys=manifest.categories.flatMap(({id})=>JSON.parse(sql("data/categories/"+id+".json"))
   .filter(r=>manifest.sources[r[6]].added_on==="2026-12-30"&&r[0].replace("-","_")===r[6]).map(r=>r[0]));
  assert.equal(keys.length,100);
  await rows("delete from public.trivia_questions where question_key=any($1)",[keys]);
 }
 const original=await rows("select id::int,question_key,category_id,difficulty,question_text,answers,correct_index from public.trivia_questions order by id");
 const room=async(g,i)=>(await one("insert into trivia_private.party_rooms(guild_id,instance_id,phase) values ($1,$2,'lobby') returning id",[g,i])).id;
 const here=await room("701","spacing-a"),other=await room("702","spacing-b"),neighbour=await room("701","spacing-c");
 await db.query(`insert into trivia_private.party_seen select guild,id,now()-interval '1 day' from public.trivia_questions
 cross join (values ('701'),('702')) t(guild) where question_key<>all($1)`,[both]);
 await seen(tiber[0]);await seen(hugo[1]);
 if(!before){
  assert.equal(upgrade.length,2);
  if(process.argv.includes("--upgrade"))assert.equal(original.length,2000);
  for(const f of [...upgrade,...upgrade])await run(f);
  const links=await rows("select question_key k,trivia_private.question_fact(question_key) f from public.trivia_questions where trivia_private.question_fact(question_key) is not null");
  assert.deepEqual(new Set(links.map(x=>x.k)),new Set(both),"unrelated questions must remain independent");
  assert.equal(new Set(links.map(x=>x.f)).size,2);
  for(const role of ["anon","authenticated","service_role"]){
   assert.equal((await one("select has_function_privilege($1,'trivia_private.question_fact(text)','EXECUTE') ok",[role])).ok,false);
  }
  const current=await rows("select id::int,question_key,category_id,difficulty,question_text,answers,correct_index from public.trivia_questions order by id");
  assert.equal(current.length,2100);assert.deepEqual(current.slice(0,original.length),original);
  // Make every alternative seen, including upgrades, leaving the two mates as the sole unplayed options.
  await db.query(`insert into trivia_private.party_seen select guild,id,now()-interval '1 day' from public.trivia_questions
    cross join (values ('701'),('702')) t(guild) where question_key<>all($1) on conflict do nothing`,[both]);
 }
 assert(!(await rush(here,"geography")).includes(tiber[1]),"Rome fact immediately repeated in Geography");
 assert(!(await rush(here,"art_literature")).includes(hugo[0]),"Hugo fact immediately repeated in Literature");
 assert((await rush(other,"geography")).includes(tiber[1]),"history leaked across servers");
 assert((await rush(other,"art_literature")).includes(hugo[0]));
 for(let i=0;i<6;i++){
  const deck=await rush(other,null);
  assert.equal(deck.length,15);assert.equal(new Set(deck).size,15);protect(deck);
  assert(deck.some(x=>tiber.includes(x))&&deck.some(x=>hugo.includes(x)));
 }
 const extra=await rows("select question_key k from public.trivia_questions where category_id='science' order by id limit 20");
 for (const {k} of extra.slice(0,19))await seen(k);
 assert((await rush(here,"geography")).includes(tiber[1]),"expiry at 20 subsequent cards");
 assert(!(await rush(here,"art_literature")).includes(hugo[0]),"expired at 19");
 await seen(extra.at(-1).k);
 assert((await rush(here,"art_literature")).includes(hugo[0]),"cooldown never ended");
 await rows(`update trivia_private.party_rooms set phase='ready',touched=clock_timestamp(),cards=trivia_private.party_deck(id,'history') where id=$1`,[neighbour]);
 await rows("delete from trivia_private.party_seen where guild_id='701' and question_id=(select id from public.trivia_questions where question_key=$1)",[tiber[0]]);
 await rows("update trivia_private.party_rooms set cards=trivia_private.party_deck(id,'history') where id=$1",[neighbour]);
 assert(!(await rush(here,"geography")).includes(tiber[1]),"reserved fact given to neighbouring room");
 await rows("update trivia_private.party_rooms set phase='lobby',cards=null where id=$1",[neighbour]);
 assert((await rush(here,"geography")).includes(tiber[1]),"unused reservation counted as seen");
 await seen(tiber[0]);await db.exec("begin");
 await db.exec("update public.trivia_questions set is_active=false where category_id='geography' and lower(difficulty)='medium' and question_key<>'geography-044'");
 assert.equal((await rush(here,"geography")).length,3,"thin category lost a slot");await db.exec("rollback");
 const people=(await rows("with x as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,3) returning id) insert into public.profiles(id,display_name) select id,'Depth'||row_number() over() from x returning id")).map(r=>r.id);
 const [a,b,c]=people;
 const match=(await one("insert into public.duel_matches(room_code,host_id,guest_id,game_mode,category_id) values ('DEPTH001',$1,$2,'rush_60','mixed') returning id",[a,b])).id;
 await rows("insert into public.duel_players(match_id,player_id,player_role) values ($1,$2,'host'),($1,$3,'guest')",[match,a,b]);
 await rows(`insert into public.duel_answers(match_id,player_id,position,question_id,request_id,selected_index,is_correct,response_ms,points_awarded)
   select $1,$2,1,id,gen_random_uuid(),correct_index,true,400,100 from public.trivia_questions where question_key=$3`,[match,b,tiber[0]]);
 await db.exec("begin");
 await rows(`update public.trivia_questions set is_active=false where question_key<>all($1)
 and id not in (select id from public.trivia_questions where category_id='geography' and question_key<>all($1) order by id limit 6)`,[both]);
 for(let i=0;i<5;i++){
  protect(await solo([c],"mixed",8));
  for(const team of [[b],[a,b]]){
    const deck=await solo(team,"mixed",7);
    assert.equal(deck.length,7);protect(deck);assert(!deck.some(x=>tiber.includes(x)),"recent fact shown in solo or duel");
  }
 }
 assert.equal((await solo([a,b],"mixed",10)).length,10,"short-deck fallback lost a question");
 await db.exec("rollback");
 await testSoloQuestionOrder(db);
 if(process.argv.includes("--upgrade")){
   await db.exec("begin");await db.exec("update public.trivia_questions set question_text='Changed for drift test only?' where question_key='history-141'");
   await assert.rejects(()=>run(upgrade.find(n=>n.includes("_core_depth_"))),/differs/);await db.exec("rollback");
 }
 console.log("PASS",process.argv.slice(2),"2,100 cards, replay, old rows, two facts, 19/20 expiry, guild isolation, reservations, spare cards, thin pools, Solo and Duels");
} catch(e){console.error("FAIL",e.message.slice(0,300),e.stack.split("\n").slice(1,4).map(s=>s.slice(0,125)));process.exitCode=1}
finally{await db.close()}
