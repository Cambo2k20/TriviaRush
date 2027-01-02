import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
export const root=resolve(fileURLToPath(new URL("../../",import.meta.url)));
export const source=readFileSync(resolve(root,"index.html"),"utf8")
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"")
  .replace("</body>",`<script>
window.TRIVIA_RUSH_CONFIG={dailyHubEnabled:true};
window.TriviaRushAudio={enabled:{effects:false},setChannel(){}};
</script>
<script src="/match-audio.js"></script><script src="/sound-controls.js"></script>
<script src="/voice-player.js"></script><script src="/leda-host.js"></script>
<script src="/r6-config.js"></script><script src="/estimate.js"></script>
<script src="/daily-practice.js"></script><script src="/daily-hub.js"></script><script src="/unified-shell.js"></script><script src="/mode-navigation.js"></script>
<script type="module" src="/r6-client.js"></script>
<script>
const host=document.getElementById("hostToggle");
if(window.TriviaRushVoice){
  host.setAttribute("aria-pressed",String(TriviaRushAudio.enabled.voice));
  TriviaRushVoice.setEnabled(TriviaRushAudio.enabled.voice);
}
host.onclick=()=>{
  const on=host.getAttribute("aria-pressed")!=="true";
  host.setAttribute("aria-pressed",String(on));
  window.TriviaRushAudio.setChannel("voice",on);
  window.TriviaRushVoice.setEnabled(on);
};
const modes=["trivia","estimate"], records={},calls=[];
window.testUser={id:"alice",is_anonymous:false};
window.calls=calls;
const day=window.fixtureDay||"2026-12-30";
const question=mode=>mode==="trivia"?{category_id:"science",prompt:"Synthetic trivia fixture: pick B.",options:["A","B","C"]}:
{category_id:"science",prompt:"Synthetic numerical fixture: estimate the count.",unit:"count",min:"1",max:"101",step:"1",precision:0,scale:"linear",start_tick:50};
async function request(args){
  calls.push({...args,account:window.testUser.id});
  const mode=args.p_mode,key=window.testUser.id+"/"+mode;
  const r=records[key]??={status:"ready",position:1,points:0,review:[],correct_count:0};
  if(window.pauseRequest){await new Promise(resolve=>(window.resumeRequests??=[]).push(resolve));}
  if(window.failRequest){window.failRequest=false;return {error:{message:"Test network failure"}};}
  if(args.p_action==="start"&&r.status==="ready"){r.status="playing";r.end=Date.now()+15000;}
  if((args.p_action==="answer"||args.p_action==="view"&&Date.now()>=r.end)&&r.status==="playing"){
    const q=question(mode);
    const pick=args.p_action==="answer"?args.p_pick:null;
    const correct=mode==="trivia"?pick===1:pick===50;
    const points=correct?(mode==="trivia"?100:1000):0;
    const base={position:r.position,prompt:q.prompt,question:q,points};
    r.review.push(mode==="trivia"?{...base,choice:pick==null?null:q.options[pick],correct_answer:"B",is_correct:correct}:
    {...base,estimate:pick==null?null:String(pick+1),delta:pick==null?null:String(pick-50),answer:"51",exact:correct,bullseye:correct,explanation:"Fixture",source:{title:"Fixture",url:"https://example.test/"}});
    r.points+=points;r.correct_count+=Number(correct);r.status=r.position===5?"complete":"reveal";
  }
  if(args.p_action==="next"&&r.status==="reveal"){r.status="playing";r.position++;r.end=Date.now()+15000;}
  return {data:{mode,day,server_now:new Date().toISOString(),resets_at:new Date(Date.now()+3600000).toISOString(),
    ...structuredClone(r),...(r.status==="playing"?{question:question(mode),deadline:new Date(r.end).toISOString()}:{})}};
}
function showScreen(target){
  for(const screen of document.querySelectorAll(".screen"))screen.classList.toggle("active",screen===target);
  window.hub.screenChanged(target);
}
document.addEventListener("trivia-rush:navigate-home",()=>showScreen(document.querySelector("#startScreen")));
document.getElementById("partyModeButton").hidden=false;
window.hub=TriviaRushDailyHub.create({getContext:()=>({user:window.testUser,profile:{}}),request,showScreen,category:()=> "Science",
  voiceBase:"/supabase-api/storage/v1/object/public/daily-voice/",
  openRankings:mode=>{window.rankingMode=mode;},
  ...window.practiceFixture,
  async standings({p_mode:mode,p_scope:scope}){
    const mine=records[window.testUser.id+"/"+mode];
    const complete=mine?.status==="complete";
    const today=modes.some(m=>records[window.testUser.id+"/"+m]?.status==="complete");
    const leaders=complete?[{name:"Alice",is_you:true,rank:1,points:mine.points,correct_count:mine.correct_count}]:[];
    if(scope==="global")leaders.push({name:"Other player",is_you:false,rank:leaders.length+1,points:10,correct_count:0});
    return {data:{mode,scope,day,streak:today?1:0,week:today?[day]:[],leaders}};
  },
  revealChoices:(buttons,answers,selected,result)=>buttons.forEach((b,i)=>{b.disabled=true;if(answers[i]===result.correct_answer)b.classList.add("correct");else if(i===selected)b.classList.add("wrong");})});
window.fixtureReady=true;
</script></body>`);
