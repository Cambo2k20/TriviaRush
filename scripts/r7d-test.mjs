import {PGlite} from "@electric-sql/pglite";
import {readFileSync,readdirSync} from "node:fs";
import assert from "node:assert/strict";
import {auditBank} from "./audit-question-bank.mjs";

const read=path=>readFileSync(path,"utf8");
const bank=JSON.parse(read("data/questions.json"));
const cards=id=>JSON.parse(read("data/categories/"+id+".json"));
const full=auditBank(bank,cards);
assert.deepEqual(full.blockers,[]);
assert.ok(full.broad_categories.length>=10);
const review=full.manual_review;
for(const pair of [["history-001","geography-044"],["entertainment-045","entertainment-078"]]){
  assert.ok(review.repeated_facts.some(r=>pair.includes(r.left)&&pair.includes(r.right)));
}
assert.ok(review.answer_length.some(r=>r.key==="hp_093"&&r.correct_longest));
const broad=["sport","gaming","food_drink","nature_animals","art_literature","future"];
const synthetic=auditBank({categories:[...broad,"star_wars"].map(id=>({id})),sources:{}},
  id=>[[id,"easy","A Star Wars reference about "+id+"?","Example "+id,"Yes","No","test"]]);
assert.deepEqual(synthetic.manual_review.taxonomy_overlap.map(r=>r.current),broad);
console.log("PASS broad categories, pair and length signals with",full.questions,"questions");

const db=await PGlite.create();
const one=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
const act=(...args)=>one("select r7_test.act("+args.map((_,i)=>"$"+(i+1)).join(",")+")",args);
const room="(select id from trivia_private.party_rooms where instance_id=$1)";
const deck=inst=>one("select jsonb_agg(card->>'fact_key' order by number) from trivia_private.estimate_rounds where room_id="+room,[inst]);
const play=inst=>one("select r7_test.play($1,1,0,1)",[inst]);
const release=async inst=>db.query("select trivia_private.estimate_lobby(r,clock_timestamp()) from trivia_private.party_rooms r where instance_id=$1",[inst]);
const reset=async size=>{
  await db.exec("delete from trivia_private.party_rooms;delete from trivia_private.estimate_seen;delete from trivia_private.estimate_cards");
  await db.query("insert into trivia_private.estimate_cards(card) select card from fixture_cards order by id limit $1",[size]);
};

// Use the shipped Party screens with two rooms competing for the same facts.
async function browserShortage(){
  const {chromium}=await import("playwright-core");
  const browser=await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{channel:"chrome"}),
    headless:true,args:["--mute-audio","--disable-background-networking","--disable-gpu"]
  });
  try{
    for(const [width,height] of [[390,740],[1050,680]]){
      const guild="99127000000";
      await reset(9);
      const roomId="layout"+width;
      let starts=0;
      const rpc=async(name,p)=>{
        if(name!=="party_rush")return {data:null};
        try{
          const kind=p.p_action.replace(/^v2:/,"");
          if(["start","solo","again"].includes(kind))starts++;
          return {data:await act(roomId,2,kind,p.p_pick??null)};
        }catch(e){return {error:{code:e.code,message:e.message}};}
      };
      const page = await browser.newPage({viewport:{width,height},reducedMotion:"reduce"});
      page.setDefaultTimeout(6500);
      const errors = [];
      page.on("pageerror",e=>{ errors.push(e.message); console.error(e.stack); });
      await page.route("**/*", route => {
        const u = new URL(route.request().url());
        if (u.origin !== "https://example.test") return route.abort();
        if (route.request().resourceType()==="script" && !/^\/(r6-|collection-|wardrobe|estimate|cosmetics|shop|match-audio|sound-controls|voice-player|leda-host|server-membership|wallet-ui|category-progression-ui|the-climb|party-)/.test(u.pathname))
          return route.fulfill({contentType:"application/javascript",body:""});
        return route.fulfill({path:"dist"+(u.pathname==="/"?"/index.html":u.pathname)});
      });
      await page.exposeFunction("localRpc",rpc);
      await page.goto("https://example.test/");
      await page.evaluate(({guild,width})=>{
        window.triviaRushSupabaseClient={rpc:window.localRpc};
        const sdk={guildId:guild,instanceId:"layout"+width,commands:{openInviteDialog(){}},subscribe(){}};
        const shop=window.createRushShop({rpc:window.localRpc,refreshWallet(){}});
        shop.setPlayer("fixture","Test");
        window.r6Party=window.createPartyRush({getContext:()=>({sdk,user:{id:"fixture"}}),shop,
          request:args=>window.localRpc("party_rush",args)});
        window.r6Party.open();
      },{guild,width});
      const modes=page.locator("#partyDialog [data-party=mode]");
      await modes.nth(2).click();
      const start=page.locator("#partyDialog [data-party=start]");
      await start.filter({hasText:"Give or Take"}).waitFor();
      await play("reserved");
      await start.click();
      const notice=page.locator("#estimateShortage");
      await notice.waitFor();
      assert.match(await notice.innerText(),/five free questions/);
      await page.waitForTimeout(1850);
      assert.equal(starts,1);
      assert.equal(await notice.count(),1);
      assert.equal(await start.innerText().then(s=>s.toLowerCase().includes("try")),true);
      await modes.nth(1).click();
      await start.filter({hasText:"Climb"}).waitFor();
      assert.equal(await notice.count(),0);
      await modes.nth(2).click();
      await start.filter({hasText:"Give or Take"}).click();
      await notice.waitFor();
      await release("reserved");
      await start.click();
      await page.locator("#gt-lock").waitFor();
      assert.equal(starts,3);
      if(width===390){
        // Reserve the available facts in a different room before the rematch.
        let result;
        for(let i=0;i<5;i++){
          await act(roomId,2,"estimate",50);
          for(let j=0;j<2;j++){
            await db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where instance_id=$1",[roomId]);
            result=await act(roomId,2,"view");
          }
        }
        assert.equal(result.phase,"estimate_final");
        await page.locator("#gt-again").waitFor();
        await play("reserved");
        await page.locator("#gt-again").click();
        await page.locator("#numeric #estimateShortage").waitFor();
        assert.equal(await page.locator(".gt-review details").count(),5);
        await page.locator("#gt-back").click();
        await modes.first().waitFor();
        assert.equal(await notice.count(),0);
      }
      assert.deepEqual(errors,[]);
      console.log("PASS shortage, idle polling, alternative mode and successful retry at",width);
      await page.close();
    }
  }finally{await browser.close();}
}

try {
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  for(const f of readdirSync("supabase/migrations").sort())if(f.endsWith(".sql")&&!f.startsWith("20261128202202"))await db.exec(read("supabase/migrations/"+f));
  await db.exec(read("supabase/seed.sql"));
  await db.exec(read("scripts/r7a/fixtures.sql"));
  await db.exec("create temp table fixture_cards as select id,card from trivia_private.estimate_cards");
  // Exercise the actual dealer and only mark questions shown by opening them.
  await db.exec(`create function r7_test.cycle(inst text, count_games int) returns text[] language plpgsql as $$
    declare r trivia_private.party_rooms; seen text[]:='{}'; fact text;
    begin
      select * into strict r from trivia_private.party_rooms where instance_id=inst;
      for i in 1..count_games loop
        perform trivia_private.estimate_deal(r);
        for n in 1..5 loop
          r.qno=n;
          r:=trivia_private.estimate_open(r);
          select card->>'fact_key' into strict fact from trivia_private.estimate_rounds where room_id=r.id and number=n;
          seen:=array_append(seen,fact);
        end loop;
      end loop;
      return seen;
    end $$`);
  for(const size of [5,6,9,10,56,95]){
    await reset(size);
    await act("cycle",1,"join");
    const order=await one("select r7_test.cycle('cycle',$1)",[Math.ceil(2*size/5)]);
    const first=order.slice(0,size),next=order.slice(size,2*size);
    assert.equal(new Set(first).size,size);
    assert.equal(new Set(next).size,size);
    assert.notDeepEqual(first,next);
    for(let n=0;n<order.length;n+=5){
      const five=order.slice(n,n+5);
      assert.equal(new Set(five).size,5);
      if(size>=10&&n>0)assert.ok(!five.some(x=>order.slice(n-5,n).includes(x)));
    }
    console.log("PASS two full rotations of",size,"facts");
  }
  for(let size=5;size<=10;size++){
    await reset(size);
    await play("first");
    const a=await deck("first");
    assert.equal(await one("select count(*)::int from trivia_private.estimate_seen"),1);
    await act("second",2,"join");
    await act("second",2,"mode",2);
    if(size<10){
      await assert.rejects(act("second",2,"solo",2),{code:"PT409",message:"Five distinct estimates are unavailable"});
      assert.equal(await deck("second"),null);
      assert.deepEqual(await deck("first"),a);
      assert.equal((await act("second",2,"mode",1)).mode,"climb");
      await act("second",2,"mode",2);
      await release("first");
    }
    assert.equal((await act("second",2,"solo",2)).phase,"estimate_question");
    const b=await deck("second");
    if(size===10)assert.ok(!a.some(k=>b.includes(k)));
    if(size>5)assert.ok(!b.includes(a[0]));
  }
  await reset(5);
  await play("here");
  await act("elsewhere",2,"join");
  await db.exec("update trivia_private.party_rooms set guild_id='99127000001' where instance_id='elsewhere'");
  await db.exec("select trivia_private.estimate_deal(r) from trivia_private.party_rooms r where instance_id='elsewhere'");
  assert.deepEqual((await deck("here")).sort(),(await deck("elsewhere")).sort());
  console.log("PASS 5–9 reservation failure and release, disjoint decks and separate servers");
  if(process.argv.includes("--browser"))await browserShortage();
}finally{await db.close();}
