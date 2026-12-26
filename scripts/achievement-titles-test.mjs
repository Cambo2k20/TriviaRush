import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { race } from "./wallet-concurrency-test.mjs";

async function fixture(db, test) {
  const [a, b, guest] = [randomUUID(), randomUUID(), randomUUID()];
  const scalar = async (expr, args = []) =>
    (await db.query("select " + expr + " as value", args)).rows[0].value;
  const identify = id => scalar("set_config('request.jwt.claim.sub',$1,true)", [id]);
  const rpc = async (expr, args, who = a) => {
    await identify(who);
    await db.exec("set local role authenticated");
    const result = await scalar("public." + expr, args);
    await db.exec("reset role");
    return result;
  };
  const reject = async (action, code) => {
    await db.exec("savepoint denied");
    try { await assert.rejects(action, { code }); }
    finally { await db.exec("rollback to denied; release denied"); }
  };
  const levels = (player, n, level) => db.query(
    "insert into public.player_category_progress(player_id,category_id,level,xp) " +
    "select $1,category_id,$2,$3 from trivia_private.mastery_titles where level=3 " +
    "order by category_id limit $4 on conflict (player_id,category_id) " +
    "do update set level=excluded.level,xp=excluded.xp",
    [player,level,level===3?300:1000,n]);
  await db.exec("begin");
  try {
    await db.query("insert into auth.users(id,is_anonymous) values ($1,false),($2,false),($3,true)", [a,b,guest]);
    await db.query("insert into public.profiles(id,display_name) values ($1,'Ash'),($2,'Sam'),($3,'Guest')", [a,b,guest]);
    await test({ a,b,guest,scalar,identify,rpc,reject,levels });
  } finally {
    await db.exec("rollback");
  }
}

const earned = data => data.achievements.filter(t => t.unlocked).map(t => t.id);

// Install the migration over real R3 ownership and selection, then roll back.
export async function testAchievementUpgrade(db, migration) {
  await fixture(db, async ({ a,b,rpc,levels }) => {
    await levels(a,16,5);
    await levels(b,15,3);
    const prior = await rpc("equip_mastery_title('science_5')");
    const wallet = await rpc("get_my_wallet()");
    await db.exec(migration);
    assert.deepEqual(await rpc("get_my_mastery_titles()"),prior);
    assert.deepEqual(await rpc("get_my_wallet()"),wallet);
    const full = await rpc("get_my_titles()");
    assert.equal(full.equippedId,"science_5");
    assert.deepEqual(earned(full),["ach_jack","ach_wiki"]);
    assert.deepEqual(earned(await rpc("get_my_titles()",[],b)),[]);
    assert.equal(full.goals,null);
    assert.equal((await rpc("equip_title('ach_jack')")).equippedId,"ach_jack");
    assert.deepEqual(await rpc("get_my_mastery_titles()"),{...prior,equippedId:null});
    assert.deepEqual(await rpc("equip_mastery_title('science_5')"),prior);
    assert.equal((await rpc("get_my_titles()")).equippedId,"science_5");
    console.log("PASS R5 saved-level upgrade, original selection, legacy responses and wallet");
  });
}

// The R5a integration tests verify which events reach this reducer. Exercise
// the complete catalogue here without having to play 100 multiplayer races.
export async function testAchievementTitles(db) {
  await fixture(db, async ({ a,b,guest,scalar,identify,rpc,reject,levels }) => {
    const read = (id=a) => rpc("get_my_titles()",[],id);
    const equip = (key,id=a) => rpc("equip_title($1)",[key],id);
    const visible = () => scalar("trivia_private.equipped_title($1)",[a]);
    const report = run => scalar("trivia_private.run_titles($1,$2)",[a,run]);
    const event = async (mode,facts={},daysAgo=0,repeat=1) => {
      const run = randomUUID();
      await db.query("select trivia_private.advance_achievements($1,case when i=1 then $2::uuid else gen_random_uuid() end," +
        "$3,(statement_timestamp() at time zone 'UTC')::date-$4::int,$5) from generate_series(1,$6::int) i",
        [a,run,mode,daysAgo,{ eligible:true,...facts },repeat]);
      return run;
    };
    const item = async id => (await read()).achievements.find(t=>t.id==="ach_"+id);
    const progress = async (id,n) => {
      const title = await item(id);
      assert.equal(title.current,n,id);
      assert.equal(title.unlocked,n===title.target,id);
    };
    const fresh = await read();
    assert.equal(fresh.titles.length,80);
    assert.equal(fresh.achievements.length,20);
    assert.equal(new Set([...fresh.titles,...fresh.achievements].map(t=>t.name)).size,100);
    assert.equal(new Set([...fresh.titles,...fresh.achievements].map(t=>t.id)).size,100);
    assert.deepEqual(Object.values(Object.groupBy(fresh.achievements,t=>t.group)).map(g=>g.length),[10,6,4]);
    assert.ok(fresh.achievements.every(t=>!t.unlocked && t.current===0 && t.target>0 && t.description));
    await reject(()=>equip("ach_king"),"PT403");
    await reject(()=>equip("unknown"),"PT403");
    await reject(()=>read(guest),"P0001");
    await reject(()=>read(""),"P0001");

    const summit = { outcome:"summit",cleared:12,played_final:true,used:1 };
    const bank = { outcome:"bank",cleared:11,played_final:false,used:0 };
    await event("climb",{ ...summit,eligible:false });
    await event("climb",{ outcome:"miss",cleared:3 });
    await progress("rookie",3);
    const stepFour = await event("climb",{ outcome:"miss",cleared:4 });
    assert.deepEqual(await report(stepFour),[{id:"ach_rookie",name:"Rookie Climber"}]);
    assert.deepEqual(await report(await event("climb",{ outcome:"miss",cleared:7 })),[]);
    await progress("mountaineer",7);
    await event("solo_climb",{ outcome:"timeout",cleared:8 });
    await progress("mountaineer",8);
    await event("climb",bank);
    await progress("safe",1);
    await event("climb",{ outcome:"timeout",cleared:11 });
    await progress("near",0);
    await progress("roller",0);
    await event("climb",{ outcome:"miss",cleared:11,played_final:true });
    await progress("near",1);
    await event("climb",summit);
    await progress("king",1);
    await progress("clean",0);
    await event("solo_climb",{ ...summit,used:0 });
    await progress("clean",1);
    await event("climb",summit);
    await progress("unstoppable",2);
    await progress("roller",4);
    await event("climb",{ eligible:false,left:true });
    await progress("unstoppable",1);
    await event("climb",summit);
    await progress("roller",5);
    await event("solo_climb",bank);
    await event("climb",summit,0,2);
    await progress("unstoppable",3);
    await event("climb",bank,0,7);
    await progress("banker",9);
    await event("climb",bank);
    await progress("banker",10);
    await progress("unstoppable",3); // Already unlocked.
    await event("climb",summit,0,18);
    await progress("conqueror",24);
    await event("climb",summit);
    await progress("conqueror",25);
    assert.equal(earned(await read()).length,10);

    const win = { win:true,outright:true,quick_draw:true };
    await event("solo_rush",{ ...win,perfect_round:true,best_streak:9 });
    await progress("perfect",0);
    await progress("roll",0);
    await progress("boss",0);
    await event("party_rush",{ ...win,sole_last:false,best_streak:5 });
    await progress("comeback",0);
    await progress("roll",5);
    await event("party_rush",{ ...win,sole_last:true,outright:false });
    await progress("comeback",0);
    await progress("enemy",0);
    await event("party_rush",{ ...win,sole_last:true,perfect_round:true,best_streak:6 });
    await progress("comeback",1);
    await progress("perfect",1);
    await progress("roll",6);
    await event("party_rush",win);
    await progress("quick",4);
    await event("party_rush",{ ...win,eligible:false,left:true });
    await progress("enemy",0);
    await event("party_rush",win,0,4);
    await progress("quick",5);
    await progress("enemy",4);
    await event("party_rush",win,0,91);
    await progress("enemy",5);
    await progress("boss",99);
    await event("party_rush",win);
    await progress("boss",100);

    await event("daily",{ first_daily:true,hits:5,hard:3 },4);
    await progress("double",0);
    await event("daily",{ first_daily:true,hits:4 },3);
    await event("daily",{ first_daily:false,hits:5 },3);
    await event("daily",{ first_daily:true,hits:5 },1);
    await progress("double",1);
    await event("daily",{ first_daily:false,hits:5 },1);
    await progress("double",1);
    await event("daily",{ first_daily:true,hits:5 });
    await progress("double",2);
    await progress("google",0);
    await event("solo",{ hard:3 },0,33);
    await progress("google",99);
    await event("live_duel",{ hard:1 });
    await progress("google",100);
    await levels(a,15,5);
    await event("solo");
    await progress("jack",15);
    await progress("wiki",15);
    await levels(a,16,5);
    const jump = await event("turn_based");
    assert.deepEqual((await report(jump)).map(t=>t.id),["ach_jack","ach_wiki"]);
    assert.equal(earned(await read()).length,20);
    assert.equal((await read()).equippedId,null);
    assert.equal((await equip("ach_king")).equippedId,"ach_king");
    assert.equal((await equip("ach_king")).equippedId,"ach_king");
    await reject(()=>rpc("equip_mastery_title('ach_king')"),"PT403");
    assert.equal((await equip("science_3")).equippedId,"science_3");
    assert.equal(await visible(),"Researcher");
    await equip("ach_safe");
    await rpc("equip_mastery_title(null)");
    assert.equal(await visible(),null);
    await equip("ach_clean");
    await reject(()=>equip("ach_clean",b),"PT403");
    assert.deepEqual(earned(await read(b)),[]);
    assert.deepEqual(await report(jump),[]);
    assert.equal(await visible(),"No Assistance Required");
    await db.query("insert into trivia_private.player_blocks(owner_id,blocked_id) values ($1,$2)",[b,a]);
    assert.equal(await visible(),null);
    await identify(a);
    await reject(()=>db.query("insert into trivia_private.mastery_equipped(player_id,achievement_id) values ($1,'ach_safe')",[b]),"23503");
    await reject(()=>db.query("update trivia_private.mastery_equipped set title_id='science_3' where player_id=$1",[a]),"23514");
    for (const role of ["authenticated","anon","service_role"]) {
      await db.exec("set local role "+role);
      for (const name of ["titles","unlocks","counters"]) {
        await reject(()=>db.exec("select * from trivia_private.achievement_"+name),"42501");
      }
      await reject(()=>event("solo"),"42501");
      await reject(()=>report(jump),"42501");
      if (role!=="authenticated") await reject(()=>scalar("public.get_my_titles()"),"42501");
      await db.exec("reset role");
    }
    // A qualifying category transition can occur even if the match itself
    // earns no coins. A delayed older event must not claim its title.
    await db.query("insert into public.player_category_progress(player_id,category_id,level,xp) " +
      "select $1,category_id,3,300 from trivia_private.mastery_titles where level=3 and category_id<>'science'",[b]);
    await db.query("insert into public.player_category_progress(player_id,category_id,level,xp) values($1,'science',2,290)",[b]);
    const crossing = randomUUID();
    await identify(b);
    const award = () => scalar("trivia_private.record_category_answer_progress($1,'solo',$2,'1','science','easy',true)",[b,crossing]);
    assert.equal((await award()).level_after,3);
    assert.equal((await award()).idempotent_replay,true);
    assert.deepEqual(earned(await read(b)),["ach_jack"]);
    await scalar("trivia_private.advance_achievements($1,gen_random_uuid(),'solo',current_date-1,'{\"eligible\":true}')",[b]);
    assert.deepEqual(await scalar("trivia_private.run_titles($1,$2)",[b,crossing]),
      [{ id:"ach_jack", name:"Jack of All Trades" }]);
    await db.query("delete from public.profiles where id=$1",[a]);
    for (const name of ["achievement_counters","achievement_unlocks","mastery_equipped"]) {
      assert.equal(await scalar("(select count(*)::int from trivia_private."+name+" where player_id=$1)",[a]),0);
    }
    console.log("PASS 20 achievements, daily gaps, separate Climb streaks, ties, ownership, privacy and deletion");
  });
}

// Two connections to the disposable native database. The second client
// must block on the same profile, even if the first has never worn a title.
export async function testAchievementConcurrency(sql) {
  const player = randomUUID();
  await sql(`
    insert into auth.users(id) values ('${player}');
    insert into public.profiles(id,display_name) values ('${player}','Title race');
    insert into public.player_category_progress(player_id,category_id,xp,level)
      values ('${player}','science',100,2);
    select trivia_private.advance_achievements('${player}',gen_random_uuid(),'climb',current_date,
      '{"eligible":true,"cleared":4,"outcome":"bank"}');`);
  const wear = (fn,id) => `
    select set_config('request.jwt.claim.sub','${player}',true);
    set local role authenticated;
    select public.${fn}(${id ? "'" + id + "'" : "null"});`;
  const verify = (expected) => sql(`
    do $verify$ begin
      if (select coalesce(title_id,achievement_id) from trivia_private.mastery_equipped
          where player_id='${player}') is distinct from ${expected ? "'" + expected + "'" : "null"}
         or (select count(*) from trivia_private.achievement_unlocks where player_id='${player}') <> 1
         or (select count(*) from trivia_private.mastery_unlocks where player_id='${player}') <> 1
      then raise exception 'Incorrect selection or ownership after concurrent title actions';
      end if;
    end $verify$;`);
  const legacy = wear("equip_mastery_title","science_2");
  const achievement = wear("equip_title","ach_rookie");
  await race(sql,legacy,achievement);
  await verify("ach_rookie");
  await race(sql,achievement,legacy);
  await verify("science_2");
  await race(sql,achievement,wear("equip_mastery_title",null));
  await verify(null);
  console.log("PASS simultaneous legacy mastery and achievement equip, replacement and removal");
}
