// Private local QA only. Input stays on disk and the in-memory database is disposable.
import {strict as assert} from "node:assert";
import {PGlite} from "@electric-sql/pglite";
import {randomUUID} from "node:crypto";
import {readFileSync, readdirSync} from "node:fs";
import {join, resolve} from "node:path";
import {pathToFileURL} from "node:url";

const root=resolve(import.meta.dirname,"../..");
const read=name=>readFileSync(join(root,name),"utf8");
const modes=["trivia","estimate"];

export async function localDatabase(){
  const db=await PGlite.create();
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  for(const file of readdirSync(join(root,"supabase/migrations")).sort()){
    if(file.endsWith(".sql")&&!file.startsWith("20261128202202_"))await db.exec(read("supabase/migrations/"+file));
  }
  await db.exec(read("supabase/seed.sql"));
  return db;
}

export function readPacks(folder){
  return Object.fromEntries(modes.map(mode=>{
    const bank=JSON.parse(readFileSync(join(folder,"daily-"+mode+".json"),"utf8"));
    assert.equal(bank.mode,mode);
    assert.equal(bank.packs.length,30);
    return [mode,bank.packs.map(({day_index,cards},index)=>{
      assert.equal(day_index,index+1);
      assert.equal(cards.length,5);
      // Only the copy inside the disposable DB needs the estimate validator's active status.
      return cards.map(c=>mode==="estimate"?{...c,status:"active"}:c);
    })];
  }));
}

export async function insertPair(db,banks,index,day){
  for(const mode of modes){
    await db.query("insert into trivia_private.daily_hub_packs(mode,pack_day,cards) values($1,$2,$3::jsonb)",
      [mode,day,JSON.stringify(banks[mode][index])]);
  }
}

async function verify(folder){
  const banks=readPacks(folder),db=await localDatabase(),player=randomUUID();
  try{
    await db.query("insert into auth.users(id,is_anonymous) values($1,false)",[player]);
    await db.query("insert into public.profiles(id,display_name) values($1,'Local test')",[player]);
    const day=(await db.query("select (clock_timestamp() at time zone 'UTC')::date::text d")).rows[0].d;
    // Play each pair as today's pack. Roll back completely between dates so the
    // real clock, immutability, one-attempt rule and pack keys stay in force.
    for(let i=0;i<30;i++){
      await db.transaction(async tx=>{
        await insertPair(tx,banks,i,day);
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[player]);
        await tx.exec("set local role authenticated");
        for(const mode of modes){
          const rpc=async(action,n=null,pick=null)=>(await tx.query(
            "select public.daily_hub_challenge($1,$2,$3,$4,$5) as d",[mode,action,day,n,pick])).rows[0].d;
          assert.equal((await rpc("view")).status,"ready");
          let state=await rpc("start");
          for(const [j,c] of banks[mode][i].entries()){
            assert.equal(state.status,"playing");
            assert.equal(state.position,j+1);
            assert.equal(state.question.prompt,c.prompt);
            assert.equal(state.review.length,j);
            for(const field of ["correct_index","answer","source","explanation","definition","fact_key"])
              assert.equal(state.question[field],undefined,field+" exposed in question");
            const pick=mode==="trivia"?state.question.options.indexOf(c.options[c.correct_index])
              :Math.round((Number(c.answer)-Number(c.min))/Number(c.step));
            state=await rpc("answer",j+1,pick);
            assert.equal(state.status,j===4?"complete":"reveal");
            assert.equal(state.correct_count,j+1,c.id);
            assert.equal(state.review[j].explanation,c.explanation,c.id);
            if(j<4)state=await rpc("next",j+1);
          }
          if(mode==="estimate")assert.equal(state.points,5000);
          else assert.ok(state.points>=500&&state.points<=600);
          assert.equal((await rpc("start")).status,"complete");
          const board=(await tx.query("select public.daily_hub_standings($1) as d",[mode])).rows[0].d;
          assert.equal(board.streak,1);
          assert.equal(board.leaders[0].points,state.points);
          assert.equal(board.leaders[0].is_you,true);
        }
        await tx.rollback();
      });
    }
    // A single schedule also exercises cross-day and cross-mode key uniqueness.
    for(let i=0;i<30;i++){
      const date=new Date(day+"T00:00:00Z");
      date.setUTCDate(date.getUTCDate()+i);
      await insertPair(db,banks,i,date.toISOString().slice(0,10));
    }
    const {rows:[totals]}=await db.query("select (select count(*)::int from trivia_private.daily_hub_packs) packs, (select count(*)::int from trivia_private.daily_hub_card_keys) cards, (select count(*)::int from trivia_private.daily_hub_attempts) attempts");
    assert.deepEqual(totals,{packs:60,cards:300,attempts:0});
    console.log(JSON.stringify({database:"disposable PGlite",completed:60,answers:300,...totals}));
  }finally{await db.close();}
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(!process.argv[2])throw Error("Supply the private directory containing daily-trivia.json and daily-estimate.json");
  await verify(resolve(process.argv[2]));
}
