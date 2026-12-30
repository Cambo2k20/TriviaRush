import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {JSDOM} from "jsdom";

const read=file=>readFileSync(file,"utf8");
const dom=new JSDOM(read("index.html"),{runScripts:"outside-only",pretendToBeVisual:true,url:"https://example.test/"});
const {window:w}=dom;
let reply;
const removed=[];
const client={
  rpc(name){
    if(["decline_turn_challenge","cancel_turn_challenge"].includes(name))
      return new Promise((resolve,reject)=>{reply={resolve,reject,name};});
    assert.equal(name,"get_duel_state");
    return Promise.resolve({data:{status:"active",match_format:"live",server_now:new Date().toISOString(),
      ends_at:new Date(Date.now()+30000).toISOString(),question:{position:1,question:"Live question",answers:["One","Two"]}}});
  },
  channel(id){return {id,on(){return this;},subscribe(){}};},
  removeChannel(c){removed.push(c.id);}
};
try{
  w.scrollTo=()=>{};
  w.supabase={createClient:()=>client};
  w.eval(read("runtime-config.js"));
  const script=read("app.js");
  const end=script.indexOf("  init().catch(");
  assert.ok(end>0);
  w.eval(script.slice(0,end)+"  window.test={state,elements,enterDuelRoom,openSocialScreen,cancelTurnChallenge,declineTurnChallenge};\n})();");
  const {state,elements,enterDuelRoom,openSocialScreen,cancelTurnChallenge,declineTurnChallenge}=w.test;
  for(const action of [cancelTurnChallenge,declineTurnChallenge]){
    for(const outcome of ["success","error","offline"]){
      openSocialScreen();
      const request=action("A");
      assert.equal(reply.name,action===cancelTurnChallenge?"cancel_turn_challenge":"decline_turn_challenge");
      enterDuelRoom("B","RUSH",true);
      await new Promise(resolve=>w.requestAnimationFrame(()=>w.requestAnimationFrame(resolve)));
      const {duelSubscription,duelPollTimer}=state;
      const status=elements.socialStatus.textContent,removals=removed.length;
      if(outcome==="offline")reply.reject(new Error("Old offline reply"));
      else reply.resolve(outcome==="success"?{}:{error:{message:"Old failure"}});
      await request;
      assert.ok(elements.duelGameScreen.classList.contains("active"));
      assert.equal(state.activeDuelId,"B");
      assert.equal(state.duelSubscription,duelSubscription);
      assert.equal(removed.length,removals);
      assert.equal(state.duelPollTimer,duelPollTimer);
      assert.ok(state.duelTimerFrame!==null&&Number(elements.duelTimerValue.textContent)>0);
      assert.equal(elements.duelQuestionText.textContent,"Live question");
      assert.equal(JSON.parse(w.localStorage.triviaRushActiveDuel).matchId,"B");
      assert.equal(elements.socialStatus.textContent,status);
    }
    openSocialScreen();
    const old=action("A");
    state.accountVersion++;
    elements.socialStatus.textContent="Other account";
    reply.resolve({});
    await old;
    assert.equal(elements.socialStatus.textContent,"Other account");
    const current=action("A");
    reply.resolve({});
    await current;
    assert.match(elements.socialStatus.textContent,/declined|cancelled/);
  }
  console.log("PASS late decline/cancel successes, failures, account changes, active gameplay and current replies");
}finally{w.close();}
