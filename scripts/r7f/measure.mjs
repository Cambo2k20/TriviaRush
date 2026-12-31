import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdirSync, writeFileSync} from "node:fs";
import {setTimeout as sleep} from "node:timers/promises";
import {isolated} from "./cluster.mjs";

const scenarios=[
  {key:"pair",seats:2},{key:"four",seats:4},{key:"six",seats:6},{key:"full",seats:16},
  {key:"parallel",seats:4,rooms:3},{key:"delayed",seats:6,delay:180},
  {key:"repeat",seats:6,games:15}
];
const round=n=>Math.round(n*100)/100;
const stats=values=>{
  const sorted=values.slice().sort((a,b)=>a-b);
  const p=x=>round(sorted[Math.ceil(sorted.length*x)-1]);
  return {count:values.length,p50:p(.5),p95:p(.95),max:p(1)};
};
const head=()=>execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8",windowsHide:true}).trim();
const revision=head();
const started=new Date().toISOString(), results=[];
const output=()=>({format:"trivia.party.v1",revision,started,finished:new Date().toISOString(),
  simulated:true,cases:results});
const now=()=>performance.now();
mkdirSync("artifacts",{recursive:true});

await isolated(async ({session,version,log})=>{
  const sessions=Array.from({length:16},session), admin=session();
  await Promise.all(sessions.map(q=>q("1")));
  const sample=async clients=>{
    const values=await Promise.all(clients.map(p=>p.run("(select sum(total_bytes)::bigint from pg_backend_memory_contexts)")));
    return round(values.reduce((s,x)=>s+x,0)/1048576);
  };
  for(const {key,seats,rooms=1,delay=0,games=1} of scenarios){
    const people=sessions.slice(0,seats*rooms).map((run,i)=>({run,who:i+1,room:key+Math.floor(i/seats),seat:i%seats}));
    const hosts=people.filter(p=>p.seat===0);
    const all=fn=>Promise.all(people.map(fn));
    const first=fn=>Promise.all(hosts.map(fn));
    const logStart=log().length;
    const samples=[], memory=[], gameStats=[];
    let late=0,errors=0;
    const t0=now();
    const send=async(p,action,pick=null,token=null)=>{
      const before=now();
      if (delay) await sleep(delay/2);
      const sent=now();
      try {
        const frame=await p.run("r7_test.act('"+p.room+"',"+p.who+",'"+action+"',"+pick+
          ",true,null,"+(token ? "'"+token+"'" : "null")+")");
        const received=now();
        if(delay) await sleep(delay/2);
        samples.push({action,ms:now()-before,sql:received-sent,at:sent-t0});
        return frame;
      } catch(e) {errors++; throw e;}
    };
    const views=()=>all(p=>send(p,"view"));
    // Fixture clock writes are outside the request samples.
    const expire=()=>first(p=>p.run("r7_test.expire('"+p.room+"')"));
    const step=async()=>{
      await expire();
      return first(p=>send(p,"view"));
    };
    await first(p=>send(p,"join"));
    await Promise.all(people.filter(p=>p.seat).map(p=>send(p,"join")));
    await sleep(1600);
    const lobby=await views();
    assert.ok(lobby.every(d=>d.phase==="lobby"&&d.players.length===seats));
    const start=await first(p=>send(p,"start",0));
    assert.ok(start.every(d=>d.phase==="pick"));
    memory.push(await sample(people));
    for(let game=1;game<=games;game++){
      const gameStart=samples.length;
      await step();
      await step();
      let prior;
      for(let q=1;q<=3;q++){
        const initial=await views();
        assert.ok(initial.every(d=>d.phase==="question"&&d.number===q),"question "+q);
        if(prior){
          const stale=await all((p,i)=>send(p,"answer",0,prior[i].step));
          assert.ok(stale.every((d,i)=>d.step===initial[i].step&&d.mine==null),"old tap crossed a question");
          late+=stale.length;
        }
        await sleep(1100);
        const fresh=await views();
        assert.ok(fresh.every((d,i)=>d.step===initial[i].step&&d.mine==null));
        if(q===2){
          // Early submitters poll at 400 ms while a team-mate is still choosing.
          const early=people.filter(p=>p.seat!==seats-1);
          await Promise.all(early.map(p=>send(p,"answer",1,fresh[p.who-1].step)));
          await sleep(400);
          const wait=await Promise.all(early.map(p=>send(p,"view")));
          assert.ok(wait.every(d=>d.phase==="question"&&d.mine===1));
          await Promise.all(people.filter(p=>p.seat===seats-1).map(p=>send(p,"answer",2,fresh[p.who-1].step)));
        } else {
          await all((p,i)=>send(p,"answer",i%3,fresh[i].step));
        }
        const reveal=await views();
        assert.ok(reveal.every(d=>d.phase==="reveal"&&d.number===q),"missing grade");
        prior=fresh;
        if(q<3) await step();
      }
      // Verify that only three answers per seat were recorded before standings.
      const next=await step();
      assert.ok(next.every(d=>d.phase==="standings"),"round end "+next[0].phase);
      const counts=await admin("(select count(*)::int from trivia_private.party_seats s join trivia_private.party_rooms r on r.id=s.room_id where r.instance_id in ("+hosts.map(p=>"'"+p.room+"'").join(",")+") and s.wallet_inputs=3)");
      assert.equal(counts,people.length);
      gameStats.push(stats(samples.slice(gameStart).map(s=>s.ms)));
      memory.push(await sample(people));
      if(game<games){
        // A fresh lobby exercises repeated play on the same set of connections.
        for(const p of people) p.room=key+"g"+game+"r"+Math.floor((p.who-1)/seats);
        await first(p=>send(p,"join"));
        await Promise.all(people.filter(p=>p.seat).map(p=>send(p,"join")));
        await first(p=>send(p,"start",0));
      }
    }
    const seconds=(now()-t0)/1000;
    const logText=log().slice(logStart);
    assert.doesNotMatch(logText,/deadlock detected|PANIC|FATAL|ERROR:/);
    const waits=Array.from(logText.matchAll(/acquired .* after ([\d.]+) ms/g),m=>Number(m[1]));
    const buckets=samples.map(s=>Math.floor(s.at/1000));
    const report={key,version,seats,rooms,games,delay,seconds:round(seconds),rps:round(samples.length/seconds),
      peak:Math.max(...Array.from(new Set(buckets),b=>buckets.filter(x=>x===b).length)),
      elapsed:stats(samples.map(s=>s.ms)),sql:stats(samples.map(s=>s.sql)),
      reads:stats(samples.filter(s=>s.action==="view").map(s=>s.ms)),
      answers:stats(samples.filter(s=>s.action==="answer").map(s=>s.ms)),
      waits:waits.length?stats(waits):{count:0,p50:0,p95:0,max:0},memory,gameStats,late,errors};
    results.push(report);
    console.log("PASS",key,samples.length,"RPCs",report.rps,"/s, p95",report.elapsed.p95,"ms,",waits.length,"lock waits,",late,"stale answers ignored");
  }
});
assert.equal(head(),revision,"Checkout changed during benchmark");
writeFileSync("artifacts/r7f-party.json",JSON.stringify(output(),null,2)+"\n");
