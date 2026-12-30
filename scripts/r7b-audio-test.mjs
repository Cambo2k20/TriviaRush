import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readFileSync} from 'node:fs';
const browser=await chromium.launch({...process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?
 {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{channel:"chrome"},
 headless:true,args:["--mute-audio","--disable-gpu","--disable-background-networking"]});
try {
 const page=await browser.newPage({reducedMotion:'no-preference'});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.origin!=='https://check.test')return route.abort();
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:`<body>
    <dialog id="numeric"><button class="mute"></button></dialog>
    <button id="out"></button><button id="leave"></button><button id="stay"></button>
    <div id="show"></div><div id="partyPlayers"><div data-seat="2"></div></div>
    <div id="gt-roster"><div data-seat="2"><b class="gt-total"></b></div></div>
    </body>`});
   if(!/^\/[a-z0-9-]+\.m?js$/.test(u.pathname))return route.abort();
   return route.fulfill({contentType:'application/javascript',body:readFileSync(u.pathname.slice(1))});
 });
 await page.goto('https://check.test/');
 await page.evaluate(()=>{
   localStorage.setItem('triviaRushLounge','false');
   window.R6Config={categories:[],portraits:[],catalogue:{draft_cosmetics:[]}};
   window.EstimateStage={create:()=>({clock(){},render(){}})};
   window.effects=[];
   const animate=Element.prototype.animate;
   Element.prototype.animate=function(...args){
     const seat=this.closest('[data-seat]');
     if(seat)effects.push(seat.parentElement.id);
     return animate.apply(this,args);
   };
   window.rushWardrobe={results(){}};
 });
 for(const file of ['collection-art','cosmetics','match-audio'])await page.addScriptTag({url:'/'+file+'.js'});
 const data=await page.evaluate(async ()=>{
   const mod=name=>import('/r6-'+name+'.js');
   await mod('client');
   const {createPlayer}=await mod('player'),{createListening}=await mod('listening');
   const mixer=window.TriviaRushAudio;
   const mute=document.querySelector('.mute');
   const prefs=[];
   for(const music of [true,false])for(const fx of [true,false]){
     mixer.setChannel('music',music,31);
     mixer.setChannel('effects',fx,68);
     mute.click();
     if(mixer.enabled.effects===fx||mixer.enabled.music!==music)throw Error("mute mismatch");
     mute.click();
     prefs.push([mixer.enabled.music,mixer.enabled.effects,mixer.level.music,mixer.level.effects]);
   }
   mixer.setChannel('effects',true,68);
   const ctx=mixer.voiceBus().audio;
   await ctx.resume();
   const starts=[];
   const audio=createPlayer(mixer,{onStart:id=>starts.push(id)});
   const listen=createListening(audio,{watchAward:()=>true,choice:id=>id==='estimate.question'?null:'A'});
   const view=(phase,step,fields={},opts={})=>{
     const now=Date.now();
     const d={phase,step,number:1,me:2,mode:'give_or_take',server_now:new Date(now).toISOString(),
       deadline:new Date(now+4000).toISOString(),players:[{seat:2,playing:true}],
       estimation:{run_id:'sample',round_token:'q1',phase_started_at:new Date(now-10).toISOString(),can_lock:true,...fields}};
     listen.view(d,opts);
     for(const marker of ['guesses','answer','award','final'])listen.mark('sample',step,marker);
   };
   view('estimate_question','ask',{},{start:true});
   listen.attempt();view('estimate_question','ask',{mine:42});await Promise.resolve();
   view('estimate_question','ask',{mine:42});await Promise.resolve();
   view('estimate_guesses','show',{guesses:[{estimate:'42'}]});
   view('estimate_reveal','answer',{answer:'42',grades:[{seat:2,estimate:'42',exact:true}]});
   view('estimate_reveal','answer',{answer:'42',grades:[{seat:2,estimate:'42',exact:true}]});
   view('estimate_final','result',{winners:[2]});
   listen.reset();
   view('estimate_question','ask',{},{start:true});
   // A replayed phase or a reconnect never queues beats from the last result.
   view('estimate_reveal','truth',{answer:'10',grades:[]});
   view('estimate_final','shared',{winners:[1,2]});
   listen.suspend();
   view('estimate_final','shared',{winners:[1,2]},{restored:true});
   const gated=[];
   mixer.setChannel("effects",false);
   gated.push(mixer.playGenerated(()=>{throw Error("muted")}));
   mixer.setChannel("effects",true);
   mixer.microphone(true);gated.push(mixer.playGenerated(()=>ctx.createBuffer(1,100,24000)));mixer.microphone(false);
   gated.push(mixer.playGenerated(()=>{throw Error("fixture")}));
   const roster=(step,points,playing=true,exact=false)=>{
     const p={seat:2,playing,points,cosmetics:{answer_effect:'answer_effect_tartan_stamp'}};
     window.R6.roster({players:[p],me:2,step,phase:exact?'estimate_reveal':'reveal',estimation:{grades:[{seat:2,exact}]}});
   };
   roster('wrong',0); roster('watch',180,false);
   roster('good',180); roster('good',180); window.R6.hide(); roster('good',180);
   roster('exact',0,true,true); roster('exact',0,true,true);
   return {prefs,starts,gated,effects};
 });
 assert.deepEqual(data.prefs,[[true,true,31,68],[true,false,31,68],[false,true,31,68],[false,false,31,68]]);
 assert.deepEqual(data.starts,['estimate.lock','estimate.guesses','estimate.exact','estimate.win','estimate.truth','estimate.shared']);
 assert.deepEqual(data.gated,[false,false,false]);
 assert.deepEqual(data.effects,['partyPlayers','gt-roster']);
 await page.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await page.evaluate(()=>{
   const p={seat:2,playing:true,points:180,cosmetics:{answer_effect:'answer_effect_tartan_stamp'}};
   window.R6.roster({players:[p],me:2,step:'reduced',phase:'reveal'});
   return effects.length;
 }),2);
 assert.deepEqual(errors,[]);
 console.log("PASS","current game","real Web Audio mixer, lock, reveal, accuracy, individual/shared wins, four mute settings, Party/estimate effects without repeats.");
}finally{await browser.close()}
