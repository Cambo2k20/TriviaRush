// Real allowlisted app and Auth client in a muted, isolated browser. All identities,
// Discord consent, Auth responses and game data are local, including in CI.
import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import { existsSync } from "node:fs";
import {createHash} from "node:crypto";
const web="https://playtriviarush.com";
const browser=await chromium.launch({headless:true,args:["--mute-audio","--disable-background-networking","--disable-gpu"],
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{channel:"chrome"})});
const failures=[];
async function run(scenario,width){
  const context=await browser.newContext({viewport:{width,height:width<450?758:850},hasTouch:width<450,serviceWorkers:"block"});
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  const player=(idx,email)=>({id:"10000000-0000-4000-8000-00000000000"+idx,email,is_anonymous:!email,aud:"authenticated",
    user_metadata:email?{password_setup_complete:true}:{},app_metadata:{}});
  const guest=player(1,""),registered=player(2,"alex@example.test"),original=player(3,"discord-456@triviarush.internal");
  const session=(user,access_token)=>({access_token,refresh_token:"fixture-"+access_token,expires_in:3600,token_type:"bearer",user});
  const profile=user=>({id:user.id,display_name:user===registered?"Alex":"RushFan",account_number:user===registered?4307:1291});
  const authCalls=[],states=new Set();
  let instruction,oauth,linked=false,credential=0,finished=0,returnUrl;
  const email=["link","taken"].includes(scenario);
  const identity={id:"456",username:"rush.fan",display:"Rush Fan"};
  const authStart=async route=>{
    const u=new URL(route.request().url()),q=u.searchParams;
    assert.equal(u.pathname,"/oauth2/authorize");
    assert.equal(q.get("scope"),"identify");
    assert.equal(q.get("client_id"),"1527828246291550268");
    assert.equal(q.get("redirect_uri"),web+"/discord-return.html");
    assert.equal(q.get("code_challenge_method"),"S256");
    assert.match(q.get("state"),/^[a-f0-9]{64}$/);
    assert.ok(!states.has(q.get("state")));states.add(q.get("state"));
    oauth=q.get("code_challenge");
    assert.match(oauth,/^[\w-]{43}$/);
    assert.doesNotMatch(u.href,/secret|password|verifier|token_hash|@example/);
    const state=instruction==="wrong"?"f".repeat(64):q.get("state");
    const result=instruction==="cancel"?"error=access_denied":"code=opaque-callback";
    const target=q.get("redirect_uri")+"?"+result+"&state="+state;
    if (scenario==="isolated"){
      returnUrl=target;
      return await route.fulfill({status:204});
    }
    // Start a new intercepted navigation instead of following a network redirect.
    await route.fulfill({contentType:"text/html",body:"<script>location.replace("+JSON.stringify(target)+")</script>"});
  };
  page.on("pageerror",e=>failures.push(scenario+" "+e.message.slice(0,135)));
  await page.routeWebSocket("**/*",ws=>ws.close());
  await page.route("**/*",async route=>{
    const req=route.request(),u=new URL(req.url()),path=u.pathname;
    const headers={"access-control-allow-origin":web,"access-control-allow-headers":"*","access-control-allow-methods":"POST,GET,OPTIONS"};
    const reply=(json,status=200)=>route.fulfill({status,json,headers});
    try{
      if(u.origin==="https://discord.com")return await authStart(route);
      if(u.hostname.endsWith(".supabase.co")){
        if(req.method()==="OPTIONS")return route.fulfill({status:204,headers});
        const token=req.headers().authorization;
        const user=token==="Bearer email-session"?registered:token==="Bearer discord-session"?original:guest;
        if (path==="/auth/v1/signup")return reply(session(guest,"guest-session"));
        if (path==="/auth/v1/user")return reply(user);
        if (path==="/auth/v1/logout")return route.fulfill({status:204,headers});
        if (path==="/auth/v1/token"){
          const {email,password}=req.postDataJSON();
          assert.equal(email,registered.email);
          if(password!=="test-password")return reply({error:"invalid_grant",msg:"Invalid login credentials"},400);
          credential++;return reply(session(registered,credential===1?"email-session":"temporary"));
        }
        if (path==="/auth/v1/verify"){
          assert.equal(req.postDataJSON().token_hash,"one-time-link");
          assert.equal(req.postDataJSON().type,"magiclink");
          finished++;return reply(session(original,"discord-session"));
        }
        if (path==="/rest/v1/profiles")return reply([profile(user)]);
        if (path==="/functions/v1/discord-web-auth"){
          const body=req.postDataJSON();authCalls.push(body.action);
          assert.doesNotMatch(req.postData(),/test-password|password|discord-session/);
          assert.equal(body.intent,email?"link":"login");
          assert.equal(body.player,email?registered.id:guest.id);
          if(body.action==="exchange"){
            assert.equal(token,email?"Bearer email-session":"Bearer guest-session");
            assert.equal(body.code,"opaque-callback");
            assert.equal(createHash("sha256").update(body.verifier).digest("base64url"),oauth);
            if(scenario==="taken")return reply({error:"conflict"},409);
            if(scenario==="create"||email)return reply({confirmation:email?"link":"create",identity,ticket:"confirmed-identity"});
            return reply({token_hash:"one-time-link"});
          }
          assert.equal(body.ticket,"confirmed-identity");assert.deepEqual(body.identity,identity);
          if(email){assert.equal(token,"Bearer temporary");linked=true;return reply({linked:true})}
          return reply({token_hash:"one-time-link"});
        }
        if(path.endsWith("/get_my_discord_identity"))return reply(linked||user===original?identity:null);
        if(path.endsWith("/get_game_recovery"))return reply({});
        if(path.endsWith("/get_unread_notification_count"))return reply(0);
        if(path.endsWith("/get_my_player_card"))return reply({balance:525,progression:{level:12,total_xp:5400}});
        return reply([]);
      }
      if(u.origin===web){
        const local="dist"+(path==="/"?"/index.html":path);
        if(existsSync(local)&&!path.includes(".."))return route.fulfill({path:local});
      }
      return route.abort();
    }catch(e){
      failures.push(scenario+" "+path+" "+e.message.slice(0,155));await route.abort().catch(()=>{});
    }
  });
  const at=sel=>page.locator(sel);
  const visible=sel=>at(sel).waitFor({state:"visible"});
  const contains=async(sel,t)=>page.waitForFunction(([s,t])=>document.querySelector(s)?.textContent.includes(t),[sel,t]);
  try{
    await page.goto(web);
    await page.waitForFunction(()=>document.querySelector("#webDiscord")?.hidden===false);
    await at("#accountButton").click();
    await visible("#webDiscordStart");
    if(email){
      await at("#showSignInButton").click();
      await at("#signInEmail").fill(registered.email);await at("#signInPassword").fill("test-password");
      await at("#signInButton").click();await contains("#webDiscordStart","Link Discord");
      await contains("#accountIdentifier","4307");
    }
    assert.ok(await at("#accountDialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    instruction=scenario;
    await at("#webDiscordStart").click();
    if(scenario==="isolated"){
      // Model a home-screen launch that sends consent to a separate Safari store.
      await visible("#webDiscordReturn");
      const external=await browser.newPage({viewport:{width:390,height:758},serviceWorkers:"block"});
      try {
        // Never read or write the host clipboard.
        await external.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{
          writeText:async s=>{window.transfer=s}
        }}));
        await external.route("**/*",r=>{
          const u=new URL(r.request().url());
          const file="dist"+u.pathname;
          return u.origin===web&&existsSync(file)?r.fulfill({path:file}):r.abort();
        });
        assert.ok(returnUrl);
        await external.goto(returnUrl);
        assert.equal(external.url(),web+"/discord-return.html");
        await external.locator("#returnCopy").click();
        const transfer=await external.evaluate(()=>window.transfer);
        assert.match(transfer,/^TR1[.]/);
        await at("#webDiscordReturn").fill("TR1.unrelated");
        await at("#webDiscordConfirm").click();
        await visible("#webDiscordError");assert.deepEqual(authCalls,[]);
        await at("#webDiscordReturn").fill(transfer);
        await at("#webDiscordConfirm").click();
      } finally {await external.close()}
    }
    if(scenario==="cancel"){
      await contains("#accountStatus","cancelled");assert.deepEqual(authCalls,[]);
      await at("#webDiscordStart").click();await page.waitForFunction(()=>document.querySelector("#accountStatus")?.textContent.includes("cancelled"));
      assert.equal(states.size,2);assert.deepEqual(authCalls,[]);
    }else if(scenario==="wrong"){
      await visible("#returnCopy");assert.equal(page.url(),web+"/discord-return.html");assert.equal(authCalls.length,0);
    }else if(scenario==="taken"){
      await contains("#accountStatus","already linked");assert.equal(finished,0);assert.equal(credential,1);
      await contains("#accountIdentifier","4307");assert.equal(linked,false);
    }else{
      if(scenario==="create"||email){
        await contains("#webDiscordText",email?"#4307":"no linked player");
        assert.equal(finished,0);assert.equal(linked,false);
        assert.ok(await at("#accountDialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(email){
          await at("#webDiscordPassword").fill("wrong-password");await at("#webDiscordConfirm").click();
          await visible("#webDiscordError");assert.deepEqual(authCalls,["exchange"]);
          assert.equal(await at("#webDiscordPassword").inputValue(),"");
          await at("#webDiscordPassword").fill("test-password");
        }
        await at("#webDiscordConfirm").click();
      }
      await contains("#accountStatus",email?"Discord linked":"Signed in with Discord");
      await contains("#accountDiscordName","rush.fan");
      assert.equal(await at("#manageEmail").inputValue(),email?registered.email:"@rush.fan");
      assert.equal(finished,email?0:1);assert.equal(linked,email);assert.equal(page.url(),web+"/");
      assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).some(k=>k.startsWith("trivia.discord"))),false);
      assert.equal(await at("#webDiscordStart").isVisible(),false);
      await contains("#accountIdentifier",email?"4307":"1291");
    }
    assert.deepEqual(failures,[]);
    console.log("PASS website",scenario,width);
  }catch(e){
    console.error(scenario,failures.slice(0,4),authCalls,await page.evaluate(()=>({
      path:location.pathname,failed:document.documentElement.dataset.startupFailed,
      modal:document.querySelector("dialog[open]")?.id, text:document.querySelector("#webDiscordText")?.textContent,
      message:document.querySelector("#accountStatus")?.textContent, start:document.querySelector("#webDiscordStart")?.innerText
    })).catch(()=>null));
    throw e;
  }finally{await context.close()}
}
try{
  for(const [scenario,width] of [["existing",1280],["link",390],["create",320],["taken",1280],["cancel",390],["wrong",390],["isolated",390]])await run(scenario,width);
}finally{await browser.close()}
