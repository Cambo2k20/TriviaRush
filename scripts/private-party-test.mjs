// Run the real migrations and public RPCs with isolated, unlinked web accounts.
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
const read = path => readFileSync(path, "utf8");
const db = await PGlite.create();
try {
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  for (const name of readdirSync("supabase/migrations").sort()) {
    if (name.endsWith(".sql") && !name.startsWith("20261128202202_")) await db.exec(read("supabase/migrations/"+name));
  }
  await db.exec(read("supabase/seed.sql"));
  const cards = Array.from({length:20}, (_,i) => ({
    id:"num-"+String(100001+i), revision:1, fact_key:"sample-"+i, category_id:"science",
    difficulty:"easy", prompt:"Example number "+i, unit:"count", precision:0, scale:"linear",
    min:"0", max:"100", step:"1", answer:"50", definition:"Internal only", verified_on:"2026-01-01",
    status:"active", score_version:1, source:{title:"Sample",url:"https://example.test/number"}, explanation:"Sample explanation"
  }));
  await db.query("insert into trivia_private.estimate_cards(card) select value from jsonb_array_elements($1::jsonb)",[JSON.stringify(cards)]);
  const users = Array.from({length:7},()=>randomUUID());
  const clients = users.map(()=>randomUUID());
  for (const [i,id] of users.entries()) {
    await db.query("insert into auth.users(id,is_anonymous,created_at,updated_at) values($1,$2,now(),now())",[id,i===6]);
    await db.query("insert into public.profiles(id,display_name) values($1,$2)",[id,"Web"+i]);
  }
  const call=(i,sql,args)=>db.transaction(async tx=>{
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[users[i]]);
    await tx.exec("set local role authenticated");
    return (await tx.query("select "+sql+" as result",args)).rows[0].result;
  });
  const admit=(i,code=null,key=randomUUID())=>call(i,"public.private_party($1,$2)",[key,code]);
  let room;
  const play=(i,action="join",step=null,pick=null,instance="private",client=clients[i])=>
    call(i,"public.party_rush($1,$2,$3,$4,$5,$6)",[room.scope,instance,client,"v2:"+action,step,["join","view"].includes(action)?-701:pick]);
  await assert.rejects(admit(6),/permanent/);
  const key=randomUUID();
  room=await admit(0,null,key);
  assert.deepEqual(await admit(0,null,key),room);
  assert.match(room.code,/^[0-9A-F]{12}$/);
  await assert.rejects(play(1),{code:"PT403"});
  await assert.rejects(play(0,"join",null,null,"other"),{code:"PT403"});
  await assert.rejects(call(0,"public.estimate_history($1,null)",[room.scope]));
  // Existing relationships and host handover apply to web players as well.
  for(let i=0;i<13;i++) assert.equal((await admit(5,"ABC")).status,i===12?"slow":"unavailable");
  await play(0);
  await db.query("insert into trivia_private.player_blocks(owner_id,blocked_id) values ($1,$2)",[users[0],users[1]]);
  assert.equal((await admit(1,room.code)).status,"unavailable");
  await db.query("delete from trivia_private.player_blocks where owner_id=$1",[users[0]]);
  await admit(1,room.code);
  const second=await play(1);
  assert.notEqual(second.host,second.me);
  await play(0,"leave",second.step);
  assert.equal((await play(1,"view")).host,second.me);
  await db.exec("delete from trivia_private.private_attempts");
  for(const size of [1,2,4]) for(const mode of [0,1,2]){
    room=await admit(0);
    let r;
    for(let i=0;i<size;i++){
      if(i)assert.deepEqual(await admit(i,room.code.toLowerCase()),room);
      r=await play(i);
      r=await play(i,"mode",r.step,mode);
    }
    assert.equal(r.players.length,size);
    assert(!r.players.some(p=>p.handle||p.avatar_key));
    r=await play(0,size===1?"solo":"start",r.step,mode);
    assert.notEqual(r.phase,"lobby");
    const old=clients[0];
    clients[0]=randomUUID();
    const resume=await play(0);
    assert.equal(resume.me,r.me);
    assert.equal(resume.step,r.step);
    await assert.rejects(play(0,"view",r.step,null,"private",old),{code:"PT410"});
    if(mode===2){
      assert.equal(r.phase,"estimate_question");
      assert(!("answer" in r.estimation));
      for(let i=0;i<size;i++) r=await play(i,"estimate",r.step,i);
      assert.equal(r.phase,"estimate_guesses");
    }
    console.log("Private start and reconnect",size,mode);
    // Drive actual server transitions. Only advance deadlines on this fixture.
    const tick=async()=>{
      await db.query("update trivia_private.party_rooms set expires_at=clock_timestamp()-interval '1 second' where guild_id=$1",[room.scope]);
      return play(0,"view");
    };
    for(let i=0;i<65&&!["final","estimate_final"].includes(r.phase);i++){
      if(r.phase==="question" && !r.climb){
        assert.equal(r.question.answer,null);
        for(let j=0;j<size;j++) r=await play(j,"answer",r.step,j%3);
      }else if(r.phase==="estimate_question"){
        for(let j=0;j<size;j++) r=await play(j,"estimate",r.step,j);
      }else r=await tick();
    }
    assert.equal(r.phase,mode===2?"estimate_final":"final");
    const previous=r.step;
    for(let i=0;i<size;i++) r=await play(i,"again",previous);
    assert.notEqual(r.step,previous);
    assert.equal(r.phase,["pick","question","estimate_question"][mode]);
    console.log("Private finish and rematch",size,mode);
  }
  await admit(4,room.code);
  const late=await play(4);
  assert(!late.players.find(p=>p.seat===late.me).playing);
  await db.exec("update trivia_private.party_rooms set touched=now()-interval '2 hours'");
  assert.equal((await admit(4,room.code)).status,"unavailable");
  await assert.rejects(play(0),{code:"PT403"});
  assert.equal((await db.query("select count(*)::int n from trivia_private.daily_server_members")).rows[0].n,0);
  await db.exec("delete from trivia_private.private_attempts");
  console.log("Admission, isolation, stale clients, spectators and expiry passed");
  if(process.argv.includes("--browser")){
    const {chromium}=await import("playwright-core");
    const browser=await chromium.launch({channel:"chrome"});
    const errors=[];
    try {
      const pages=[];
      let code;
      // A linked Activity player still needs a code to join the web room.
      await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values ($1,'240','HiddenDiscord')",[users[2]]);
      await db.query("insert into trivia_private.daily_server_members(guild_id,player_id,expires_at) values('456780',$1,now()+interval '1 hour')",[users[2]]);
      for(const [i,width] of [[0,390],[1,1140],[2,390]]) {
        const activity=i===2;
        const origin=activity?"https://123456789.discordsays.com":"https://example.test";
        const page=await browser.newPage({viewport:{width,height:740},reducedMotion:"reduce"});
        pages.push(page);
        page.setDefaultTimeout(8000);
        page.on("pageerror",e=>{errors.push(e.message);console.error(e.message);});
        await page.route("**/*",route=>{
          const u=new URL(route.request().url());
          if(u.origin!==origin)return route.abort();
          if(activity&&u.pathname.endsWith("/functions/v1/discord-auth"))return route.fulfill({json:{token_hash:"local-only"}});
          if(activity&&u.pathname==="/vendor/discord-embedded-app-sdk.js")return route.fulfill({contentType:"application/javascript",body:""});
          if(u.pathname==="/vendor/supabase.js")return route.fulfill({contentType:"application/javascript",body:""});
          return route.fulfill({path:"dist"+(u.pathname==="/"?"/index.html":u.pathname)});
        });
        await page.exposeFunction("localRpc",async (name,p)=>{
          if(name==="get_party_competition")return {data:await call(i,"public.get_party_competition($1,$2)",[p.p_guild,p.p_lobby_only])};
          if(name==="party_rankings")return {data:await call(i,"public.party_rankings($1,$2,$3)",[p.p_scope,p.p_start,p.p_step])};
          if(name==="player_showcase")return {data:await call(i,"public.player_showcase($1)",[p.p_args])};
          if(name==="friends_hub")return {data:await call(i,"public.friends_hub($1,$2)",[p.p_action,p.p_args])};
          if(name==="private_party")return {data:await admit(i,p.p_code,p.p_request)};
          if(name==="party_rush")return {data:await call(i,"public.party_rush($1,$2,$3,$4,$5,$6)",
            [p.p_guild,p.p_instance,p.p_client,p.p_action,p.p_step,p.p_pick])};
          return {data:({get_question_categories:[{category_id:"science",label:"Science",question_count:30}],
            get_game_recovery:{},get_unread_notification_count:0})[name]??[]};
        });
        const account=Number((await db.query("select account_number from public.profiles where id=$1",[users[i]])).rows[0].account_number);
        await page.addInitScript(({id,account,activity})=>{
          if(activity)window.DiscordEmbeddedApp={DiscordSDK:class{
            guildId="456780";instanceId="group";clientId="123456789";
            async ready(){} async subscribeToLayoutModeUpdatesCompat(){}
            commands={authorize:async()=>({code:"test"}),setConfig:async()=>({}),
              getActivityInstanceConnectedParticipants:async()=>({participants:[{id:"240"},{id:"241"}]})}
          }};
          const user={id,email:"demo@example.test",is_anonymous:false};
          window.supabase={createClient:()=>({
            auth:{verifyOtp:async()=>({data:{user,session:{user}}}),getSession:async()=>({data:{session:{user}}}),onAuthStateChange:()=>({data:{}})},
            from:()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{id,display_name:"Player",account_number:account}})}),
            channel:()=>({on(){return this;},subscribe(){}}),rpc:window.localRpc
          })};
        },{id:users[i],account,activity});
        await page.goto(origin+"/");
        if(activity){
          // Retain the server seat until a valid code has actually been admitted.
          await page.locator("#partyDialog[data-phase=lobby] #partyRoomSwitch").waitFor();
          for(const width of [320,390,1024]){
            await page.setViewportSize({width,height:740});
            const trigger=page.locator("#partyRoomSwitch");
            assert.ok(await trigger.evaluate(b=>b.clientWidth>=44&&b.offsetHeight>=44&&b.getBoundingClientRect().right<=innerWidth&&
              b.parentNode.scrollWidth<=b.parentNode.clientWidth+1));
            if(process.argv.includes("--capture"))await page.screenshot({path:"artifacts/server-"+width+".png"});
          }
          await page.setViewportSize({width,height:740});
          await page.click("#partyLeave");
          await page.click("#leaderboardButton");
          await page.locator("select[data-filter=mode]").selectOption("party");
          await page.locator(".rk-row").first().waitFor();
          await page.click("[data-choice=scope-friends]");
          await page.locator(".rk-row").first().waitFor();
          await page.click("[data-choice=scope-server]");
          await page.locator(".rk-standing").waitFor();
          assert.equal(await page.locator(".rk-row").count(),0);
          assert.match(await page.locator("#leaderboardStatus").innerText(),/Server/);
          await page.click("#closeLeaderboardButton");
          await page.click("#partyModeButton");
          await page.click("#partyRoomSwitch");
          await page.fill("#privateCode","AAAAAAAAAAAA");
          await page.click('#privateParty [value=join]');
          await page.getByText(/Party unavailable/).waitFor();
          await page.click("#privateParty [data-close]");
          assert.equal(await page.locator("#partyDialog[data-phase=lobby]").count(),1);
          await page.click("#partyRoomSwitch");
          if(process.argv.includes("--capture"))await page.screenshot({path:"artifacts/party-code.png"});
        }else await page.locator("#partyModeButton").click();
        if(i)await page.fill("#privateCode",code);
        await page.click('#privateParty [value="'+(i?"join":"create")+'"]');
        const actual=await page.innerText(".private-code");
        assert.equal(await page.locator(".app-shell > #partyDialog[open]:not(:modal)").count(),1);
        assert.equal(await page.locator("#partyModeButton").getAttribute("aria-current"),"page");
        assert.ok(await page.locator("#startScreen").isHidden());
        assert.ok(await page.locator("#globalPlayerBar").isVisible());
        assert.equal(await page.locator("#partyDialog :is(.shop-entry,.party-brand:visible)").count(),0);
        assert.equal(await page.locator("#partyAudio button:visible").count(),2);
        assert.ok(await page.locator(".app-shell").evaluate(node=>node.scrollWidth<=node.clientWidth));
        if(activity){
          assert.equal(await page.locator("#partyRoomSwitch").innerText(),"Server lobby");
          assert.ok(await page.locator("#partyInvite").isHidden());
          await page.click("#partyRoomSwitch");
          await page.locator('#partyDialog[aria-label="Discord party"][data-phase=lobby]').waitFor();
          assert.equal(await page.locator(".private-code").count(),0);
          await page.click("#partyRoomSwitch");
          await page.click('#privateParty [value=create]');
          const hosted=await page.innerText(".private-code");
          assert.notEqual(hosted,actual);
          const web=pages[1];
          await web.click("#partyLeave");
          await web.click("#partyModeButton");
          await web.fill("#privateCode",hosted);
          await web.click('#privateParty [value=join]');
          assert.equal(await web.innerText(".private-code"),hosted);
          await page.getByText("Vote for a game",{exact:true}).waitFor();
          for(const tab of [web,page]){
            await tab.click("#partyLeave");
            await tab.click("#partyModeButton");
            if(tab===page)await tab.click("#partyRoomSwitch");
            await tab.fill("#privateCode",code);
            await tab.click('#privateParty [value=join]');
            assert.equal(await tab.innerText(".private-code"),code);
          }
        }
        if(i)assert.equal(actual,code);
        code=actual;
      }
      // Stay in a Discord server until explicit confirmation. Both recipients
      // must arrive in the web host's new private room without entering a code.
      const [host,guest,discord]=pages;
      const accounts=await Promise.all(users.slice(0,3).map(async id=>
        Number((await db.query("select account_number from public.profiles where id=$1",[id])).rows[0].account_number)));
      for(const i of [1,2]){
        const request=await call(0,"public.send_friend_request($1)",[accounts[i]]);
        await call(i,"public.respond_friend_request($1,true)",[request]);
      }
      const lastGame=await call(0,"public.friends_hub('recent')",[]);
      assert.ok(lastGame.some(p=>p.account_number===accounts[1]) && lastGame.every(p=>p.account_number!==accounts[0]));
      await discord.click("#partyRoomSwitch");
      await discord.locator('#partyDialog[aria-label="Discord party"][data-phase=lobby]').waitFor();
      for(const tab of [guest,host])await tab.click("#partyLeave");
      await host.click("#notificationButton");
      await host.click('#friendsPage [data-act="pick"]');
      await host.click('#friendsDialog [data-act="select:'+accounts[1]+'"]');
      await host.click('#friendsDialog [data-act="select:'+accounts[2]+'"]');
      await host.click('#friendsDialog [data-act="invite"]');
      const invitedCode=await host.innerText(".private-code");
      assert.notEqual(invitedCode,code);
      await guest.click("#notificationButton");
      await guest.click('#friendsPage .invite [data-act^="join:"]');
      assert.equal(await guest.innerText(".private-code"),invitedCode);
      await discord.click("#notificationButton");
      await discord.click('#friendsOverlay .invite [data-act^="join:"]');
      assert.ok(await discord.locator('#partyDialog[aria-label="Discord party"]').isVisible());
      await discord.click('#friendsDialog [data-act="close"]');
      await discord.click('#friendsOverlay .invite [data-act^="join:"]');
      await discord.click('#friendsDialog [data-act="switch"]');
      assert.equal(await discord.innerText(".private-code"),invitedCode);
      console.log("Friends invitations, server switch confirmation and cross-play admission passed");
      for(const page of pages){
        await page.getByText("Vote for a game",{exact:true}).waitFor();
        await page.locator(".pr-ranked-note strong").filter({hasText:"Weekly rankings"}).waitFor();
        assert.ok(await page.locator(".pr-ranked-note").evaluate(p=>p.getBoundingClientRect().top<innerHeight));
        assert.equal(await page.locator("#partyDialog [data-party=mode]").count(),3);
        assert.equal(await page.locator("#partyDialog [data-party=history]").count(),0);
        if(process.argv.includes("--capture"))await page.screenshot({path:"artifacts/private-"+page.viewportSize().width+".png"});
      }
      // Keep the second client in a real, seat-resolved profile during the start.
      const visitor=pages[1];
      await visitor.locator("#partyPlayers .profileTarget:visible").first().click();
      const card=visitor.frameLocator("#playerShowcase iframe").locator(".quick");
      await card.waitFor();
      assert.match(await card.innerText(),/Web0/);
      await pages[0].click("#partyDialog [data-party=start]");
      for(const page of pages) {
        await page.locator('#partyDialog[data-phase=pick]:modal').waitFor();
        assert.equal(await page.locator(".party-page-active").count(),0);
      }
      await visitor.locator("#playerShowcase").waitFor({state:"detached"});
      assert.deepEqual(errors,[]);
      console.log("Web and simulated Activity hosts, rejected code, server return, shared vote screen and synced start passed");
    } catch (error) {
      for(const [i,tab] of browser.contexts().flatMap(c=>c.pages()).entries()){
        console.error(i,(await tab.locator("body").innerText()).slice(-435));
        if(process.argv.includes("--capture"))await tab.screenshot({path:"artifacts/problem-"+i+".png"});
      }
      throw error;
    } finally {await browser.close();}
  }
} finally {
  await db.close();
}
