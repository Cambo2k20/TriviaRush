import {createPlayer,bindLifecycle} from './r6-player.js';
import {createListening,resultCue} from './r6-listening.js';
const $=id=>document.getElementById(id);
const {categories,portraits}=R6Config;
const mixer=window.TriviaRushAudio;
const validPortrait=id=>portraits.some(p=>p.id===id);

let caller,latest,session,restoring=false,daily=null;
const numeric=$('numeric');
const player=createPlayer(mixer);
function watchAward(frame,signal,award){
  const node=$('gt-roster')?.querySelector('[data-seat="'+frame.me+'"] .gt-total');
  if(!node)return false;
  if(window.getComputedStyle(node).animationName==='gt-gain'){
    node.addEventListener('animationstart',e=>{if(e.animationName==='gt-gain')award()},{signal});
  }else queueMicrotask(()=>{if(!signal.aborted)award()});
  return true;
}
const sound=createListening(player,{
  choice:id=>['estimate.win','estimate.shared'].includes(id)?'A':
    ['estimate.move','estimate.lock','estimate.guesses','estimate.truth','estimate.exact','estimate.bullseye'].includes(id)?'A':null,
  watchAward(frame,signal){
    return watchAward(frame,signal,()=>sound.mark(frame.estimation.run_id,frame.step,'award'));
  }
});
let dailyAward;
bindLifecycle(()=>{dailyAward?.abort();sound.suspend();restoring=true;});
function updatePrefs(){
  for(const btn of numeric.querySelectorAll('.mute')){
    btn.textContent=mixer.enabled.effects?'FX on':'FX off';
    btn.setAttribute('aria-label','Sound effects');
    btn.setAttribute('aria-pressed',String(mixer.enabled.effects));
    btn.onclick=()=>{const next=!mixer.enabled.effects;mixer.setChannel('effects',next);if(!next)player.stop();updatePrefs()};
  }

}
const modal=(id,open)=>{const el=$(id);if(open&&!el.open)el.showModal();if(!open&&el.open)el.close()};
const controller=EstimateStage.create({root:$('show'),dialog:$('inspect'),announce:$('announce'),categories,
  reviewControls:()=>Boolean(daily),
  advance:()=>daily?.advance(),
  art:seat=>{
    if(daily)return "";
    const participant=latest.players.find(p=>p.seat===seat);
    const look=participant?.matchLook||participant?.cosmetics;
    const frame=rushArt.tint(look?.frame);
    return (validPortrait(look?.portrait)?'data-portrait="'+look.portrait+'"':'')+(frame?' style="border-color:'+frame+';box-shadow:0 0 0 2px '+frame+'66"':'');
  },
  async send({p_action,p_step,p_pick}){
    if(daily){
      if(p_action==='v2:estimate')sound.attempt();
      await daily.action(p_action==='v2:estimate'?'answer':'view',p_pick);
      return;
    }
    if(!latest||latest.step!==p_step)return;
    if(p_action==='v2:estimate'){
      if(!session.lock(p_step,p_pick))throw Error('Read the server state');
      sound.attempt();
    }
    await caller(p_action.slice(3),p_pick);
    if(restoring)throw Error('Waiting for confirmation');
  }
});
const frames=$('show');
// A daily has a synthetic "You" seat. Refresh just its badge if the profile
// loads after the question, without remounting an active input or a reveal.
function dailyBadge(){
  if(!daily)return;
  const face=frames.querySelector('#gt-roster .gt-face');
  if(!face)return;
  const {portrait,frame}=window.RushPlayerIdentity?.badge||{};
  if(validPortrait(portrait))face.dataset.portrait=portrait;
  else delete face.dataset.portrait;
  if(face.dataset.rushFrame===frame)return;
  face.querySelector('.rim')?.remove();
  delete face.dataset.rushFrame;
  if(frame){
    face.dataset.rushFrame=frame;
    window.rushArt?.decorate(face,'frame',frame);
  }
}
window.addEventListener('trivia-rush:badge-updated',dailyBadge);
frames.addEventListener('input',e=>{
  if(e.target.id==='gt-range')sound.move(e.target.valueAsNumber/1e6);
});
frames.addEventListener('click',e=>{
  if(e.target.closest('#gt-plus,#gt-minus')&&$('gt-range'))sound.move($('gt-range').valueAsNumber/1e6);
});
function hide(){
  if(!session)return;
  sound.reset();controller.clear();modal('quit',false);modal('numeric',false);
  latest=null;caller=null;session=null;restoring=false;
}
const shown=new Set();
function celebrate(d){window.rushWardrobe.results(d);
  for(const p of d.players){
    const look=p.matchLook||p.cosmetics;
    if(!look)continue;
    const at=document.querySelector('#partyPlayers [data-seat="'+p.seat+'"]');
    const gt=document.querySelector('#gt-roster [data-seat="'+p.seat+'"]');
    const cue=(slot,node,key)=>{
      const id=[key,p.seat,slot].join('/');
      if(!node||!look[slot]||shown.has(id))return;
      shown.add(id);if(shown.size>256)shown.delete(shown.values().next().value);
      RushCosmetics.demo(node,slot,look[slot]);
    };
    if(d.phase==='lobby')cue('entrance',at,d.step);
    if(p.seat===d.me&&p.playing&&!document.hidden){
      if(d.phase==='reveal'&&p.points>0)cue('answer_effect',at,d.step);
      if(d.phase==='estimate_reveal'&&d.estimation.grades?.some(g=>g.seat===d.me&&g.exact))
        cue('answer_effect',gt,d.step);
    }
    if(d.phase==='estimate_final'&&d.estimation.winners.includes(p.seat))cue('victory',document.querySelector('.gt-champ'),d.step);
    if(d.phase==='final'&&p.playing&&p.rank===1)cue('victory',at,d.step);
  }
}
function show(s,prev,send){
  if(daily){const previousDaily=daily;hideDaily();previousDaily.interrupt();}
  const d=s.data;
  const start=d.phase==='estimate_question'&&d.number===1&&(prev?.phase==='lobby'||prev?.phase==='estimate_final');
  session??=TriviaRushEstimates.createSession();
  const receipt=session.accept(d,{serial:s.serial,end:s.end,start,restored:restoring||document.hidden});
  if(!receipt){
    // A discarded snapshot must not change the step used by the next lock.
    if(latest)s.data=latest;
    return 400;
  }
  const old=latest;
  latest=d;caller=send;restoring=false;$('recover').hidden=true;
  mixer?.enter?.('estimate',d.phase==='estimate_final'?'lounge':'party-rush');
  modal('numeric',true);
  // Repeated polls should never disturb keyboard focus, scroll or a running reveal.
  const changed=old?.step!==d.step;
  const finalState=x=>JSON.stringify([x.host,x.me,x.rematch,x.estimation,
    x.players.map(p=>[p.seat,p.name,p.playing,p.matchLook])]);
  const refresh=changed||d.phase==='estimate_question'||(d.phase==='estimate_final'&&finalState(d)!==finalState(old));
  if(refresh){
    controller.render(d,'bounce','spotlight',receipt.end);
    // The roster is replaced only when standings change. Decorate each new face once.
    for(const face of frames.querySelectorAll('#gt-roster .gt-face:not([data-decorated])')){
      const seat=face.closest('[data-seat]').dataset.seat;
      const p=d.players.find(x=>String(x.seat)===seat);
      const id=(p?.matchLook||p?.cosmetics)?.frame;
      if(id)window.rushArt?.decorate(face,'frame',id);
      face.dataset.decorated='1';
    }
    if(changed){numeric.scrollTop=0;if(!$('quit').open)$('show').focus({preventScroll:true});}
  }
  if(receipt.restored && d.phase==='estimate_reveal')shown.add([d.step,d.me,'answer_effect'].join('/'));
  if(!receipt.restored)celebrate(d);
  else window.rushWardrobe?.results(d);
  sound.view(d,{...receipt,start});
  if(changed){
    const mark={estimate_guesses:'guesses',estimate_reveal:'answer',estimate_final:'final'}[d.phase];
    if(mark)sound.mark(d.estimation.run_id,d.step,mark);
    if(d.phase==='estimate_question')sound.origin($('gt-range').valueAsNumber/1e6);
  }
  return session.pollDelay();
}
// Daily tries use the very same stage and numeric dialog. They never enter the
// party session or send a party action; only the supplied daily RPC adapter.
function showDaily(frame,deadline,callbacks){
  if(session)throw Error("Leave the current game before opening Dailies");
  const first=!daily;
  dailyAward?.abort();
  daily=callbacks;
  frames.dataset.daily=frame.practice?"practice":"true";
  $('recover').hidden=true;
  modal('numeric',true);
  controller.render(frame,'bounce','spotlight',deadline,callbacks.reveal);
  dailyBadge();
  if(frame.phase==='estimate_question'){
    sound.view(frame,{start:first,end:deadline});
    if(callbacks.newQuestion)sound.origin($('gt-range').valueAsNumber/1e6);
    return;
  }
  // Daily reveals wait for Next, with no guesses phase or server deadline.
  // Use the same award marker without inventing a clock or a Party receipt.
  sound.reset();
  if(!callbacks.reveal)return;
  const cue=resultCue(frame);
  if(!cue)return;
  const [marker,id]=cue;
  dailyAward=new AbortController();
  const play=()=>{dailyAward.abort();player.play(id);};
  if(marker!=='award'||!watchAward(frame,dailyAward.signal,play))play();
}
function hideDaily(){
  if(!daily)return;
  dailyAward?.abort();
  sound.reset();
  daily=null;
  controller.clear();
  delete frames.dataset.daily;
  modal('quit',false);modal('numeric',false);
}
$('out').onclick=()=>daily?daily.leave():modal('quit',true);
numeric.addEventListener('cancel',e=>{e.preventDefault();if(daily)daily.leave();else modal('quit',true)});
$('leave').onclick=()=>window.r6Party.reset();
$('stay').onclick=()=>modal('quit',false);
numeric.addEventListener('beforetoggle',updatePrefs);updatePrefs();
$('soundDialog')?.addEventListener('close',()=>{if(numeric.open)updatePrefs();});
// Publish support only once the stage, dependencies and controls are usable.
window.R6={show,hide,showDaily,hideDaily,clock:()=>controller.clock(),reset:hide,roster:celebrate,lobby(){},
  estimateReady:()=>typeof window.TriviaRushEstimates?.createSession==="function" &&
    typeof controller.render==="function" && typeof controller.clock==="function" &&
    Boolean(numeric?.isConnected && frames?.isConnected),
  interrupted(){restoring=true;sound.suspend();$('recover').hidden=false;}};
document.dispatchEvent(new window.Event("trivia-rush:estimates-ready"));
