// Optional non-visual adapter. Integration passes responses only after the
// party client's account, connection and outstanding-request checks.
(() => {
  "use strict";
  const phases = ["estimate_question", "estimate_guesses", "estimate_reveal", "estimate_final"];

  // Never multiply a fractional JS number or round a user's entry onto the grid.
  function grid(question) {
    const { min, max, step, precision } = question;
    if (!Number.isInteger(precision) || precision < 0 || precision > 3) throw new RangeError("Invalid precision");
    function units(text) {
      if (typeof text !== "string" || !/^-?\d{1,16}(?:\.\d{1,3})?$/.test(text)) return null;
      const [whole, fraction = ""] = text.split(".");
      if (fraction.length > precision) return null;
      const value = Number(whole + fraction.padEnd(precision, "0"));
      return Number.isSafeInteger(value) ? value : null;
    }
    const lo = units(min), hi = units(max), by = units(step);
    const last = (hi - lo) / by;
    if ([lo, hi, by].includes(null) || by <= 0 || !Number.isSafeInteger(hi - lo) ||
        (question.scale === "log" && lo <= 0) || !Number.isInteger(last) || last < 1 || last > 2147483647) {
      throw new RangeError("Invalid estimate range");
    }
    function tick(text) {
      const n = units(text);
      return n === null || n < lo || n > hi || (n - lo) % by ? null : (n - lo) / by;
    }
    function value(index) {
      if (!Number.isInteger(index) || index < 0 || index > last) return null;
      const n = lo + index * by;
      if (!precision) return String(n);
      const s = String(Math.abs(n)).padStart(precision + 1, "0");
      return (n < 0 ? "-" : "") + s.slice(0, -precision) + "." + s.slice(-precision);
    }
    return { last, tick, value };
  }

  // One instance per open party/account. A fresh serial invalidates an older
  // in-flight poll. Never issue a lock scoped to a different question.
  function createSession() {
    let last;
    const finished = new Set();
    function accept(view, { serial, end, start = false, restored = false }) {
      const e = view?.estimation, phase = phases.indexOf(view?.phase);
      const server = Date.parse(view?.server_now);
      if (view?.mode !== "give_or_take" || !view.step || !e?.run_id || !e.round_token ||
          !Number.isSafeInteger(serial) || !Number.isFinite(end) || !Number.isFinite(server) ||
          !Number.isInteger(view.number) || view.number < 1 || view.number > 5 ||
          phase < 0 || (phase === 3 && view.number !== 5) || finished.has(e.run_id)) return null;
      const sameRun = last?.run === e.run_id;
      const sameStep = last?.step === view.step;
      const index = (view.number - 1) * 3 + phase;
      if (last) {
        if (serial <= last.serial || view.me !== last.me || server < last.server) return null;
        if (sameRun) {
          if (index < last.index || (index === last.index) !== sameStep ||
              (view.number === last.number) !== (e.round_token === last.token)) return null;
          if (sameStep) {
            if (view.deadline !== last.deadline || (phase === 0 && last.mine != null && e.mine !== last.mine)) return null;
            end = Math.min(last.end, end);
          }
        } else {
          if (sameStep || (!restored && !start && last.phase !== 3)) return null;
          finished.add(last.run);
        }
      }
      const silent = restored || (!last && !start) || (sameRun && index > last.index + 1)
        || (!sameRun && index > 0);
      const canLock = phase === 0 && e.mine === null && e.can_lock === true;
      const acknowledged = !silent && sameStep && last.mine === null && e.mine != null;
      last = { serial, server, end, step: view.step, run: e.run_id, token: e.round_token, phase, index,
        number: view.number, me: view.me, deadline: view.deadline, mine: e.mine, canLock,
        lastTick: canLock ? grid(e.question).last : null };
      // Audio consumes the whole accepted view once with these flags.
      return { end, start: start && !silent, restored: silent, acknowledged, changed: !sameStep };
    }

    function lock(step, tick, now = performance.now()) {
      if (!last?.canLock || step !== last.step || now >= last.end ||
          !Number.isInteger(tick) || tick < 0 || tick > last.lastTick) return null;
      return { p_action: "v2:estimate", p_step: step, p_pick: tick };
    }

    function pollDelay(now = performance.now()) {
      if (!last) return null;
      // Observe early closes well inside the two-second guesses phase.
      // Aim a read just beyond each deadline, even after a late poll.
      const interval = last.phase === 0 && !last.canLock ? 400 : 1100;
      return Math.min(interval, Math.max(65, last.end - now + 12));
    }
    return { accept, lock, pollDelay };
  }

  window.TriviaRushEstimates = Object.freeze({ grid, createSession });
})();
;
// Sorting and fitting depend only on visible estimates. The answer never drives the layout.
(() => {
  "use strict";
  function arrange(picks, width, height, viewer, focus){
    const entries=picks.map(p=>({...p,px:p.x*width})).sort((a,b)=>a.x-b.x||a.seat-b.seat);
    const groups=[];
    for(const p of entries){
      const last=groups.at(-1);
      if(last&&last[0].x===p.x)last.push(p);
      else groups.push([p]);
    }
    // A group is a label shared by nearby markers, never a rounded or averaged estimate.
    const capacity=width>=735?6:4;
    while(groups.length>capacity){
      let pair=0,cost=Infinity;
      for(let i=0;i<groups.length-1;i++){
        const left=groups[i],right=groups[i+1];
        const costHere=right.at(-1).px-left[0].px+5*(left.length+right.length);
        if(costHere<cost){pair=i;cost=costHere;}
      }
      groups.splice(pair,2,[...groups[pair],...groups[pair+1]]);
    }
    const twoRows=width<489&&groups.length>2;
    const small=width<535, dense=entries.length>6;
    const gap=small?5:9,step=dense?9:small?13:17;
    const order=[...entries].sort((a,b)=>Number(b.seat===viewer)-Number(a.seat===viewer)||
      Number(b.seat===focus)-Number(a.seat===focus));
    const occupied=[];
    for(const p of order){
      const lanes=[0,-1,1,-2];
      const lane=lanes.find(k=>!occupied.some(d=>d.lane===k&&Math.abs(d.px-p.px)<step+4));
      p.crowded=lane==null;
      p.lane=lane??0;
      p.y=height+p.lane*step;
      p.index=entries.indexOf(p);
      occupied.push(p);
    }
    // Leave clearance under the labels and above the pointer. A four-deep
    // stack needs the same adjustment on short desktops as on small phones.
    const compact=entries.some(p=>p.lane===-2);
    if(compact){
      const top=twoRows?53:Math.max(0,height-(small?61:68))+36;
      const compactStep=Math.max(1,Math.min(12,step,(height-top)/2));
      for(const p of entries)p.y=height+p.lane*compactStep;
    }else{
      for(const p of entries)if(p.lane>0)p.y=height+Math.min(step,12);
    }
    const labels=groups.map(members=>{
      const point=members.find(p=>p.seat===focus)??members.find(p=>p.seat===viewer)??members[0];
      const identical=members.length>1&&members[0].x===members.at(-1).x;
      return {members,point,identical};
    });
    const rows=twoRows?[labels.filter((_,i)=>i%2===0),labels.filter((_,i)=>i%2===1)]:[labels];
    rows.forEach((row,r)=>{
      const space=(width+gap)/row.length-gap;
      // Fit the labels as a sequence of non-overlapping blocks. Merge adjacent blocks
      // whose ideal positions collide, then clamp the whole sequence to the rail.
      let offset=0;
      const blocks=[];
      for(const tag of row){
        const {point,members,identical}=tag;
        const preferred=identical&&members.length<=4?64+members.length*(small?43:55)
          :small?121:members.length>1?174:148;
        tag.width=Math.min(space,preferred);
        tag.top=twoRows?r*24:Math.max(0,height-(small?61:68));
        tag.left=offset;
        blocks.push({tags:[tag],shift:point.px-tag.width/2-offset});
        while(blocks.length>1&&blocks.at(-2).shift>blocks.at(-1).shift){
          const b=blocks.pop(),a=blocks.pop();
          const tags=a.tags.concat(b.tags);
          blocks.push({tags,shift:(a.shift*a.tags.length+b.shift*b.tags.length)/tags.length});
        }
        offset+=tag.width+gap;
      }
      for(const {tags,shift} of blocks){
        for(const tag of tags)tag.left+=Math.max(0,Math.min(width+gap-offset,shift));
      }
    });
    return {entries,labels,twoRows,dense,compact};
  }
  function outcome(grades,standings,viewer,display,unit){
    const me=standings.find(r=>r.seat===viewer);
    const best=grades.filter(g=>g.closest);
    const exact=grades.filter(g=>g.exact);
    const who=g=>g.seat===viewer?"You":display(g.seat);
    if(exact.length)return exact.length===1?who(exact[0])+" nailed it!":exact.length+" exact answers!";
    if(!best.length)return grades.some(g=>g.estimate!=null)?"Only one estimate":"No estimates this time";
    if(best.length>1)return best.length===grades.length?"Everyone tied":best.length+" joint closest";
    if(me?.rank===1&&me.movement>0&&standings.filter(r=>r.rank===1).length===1)return "You take the lead!";
    const miss=grades.filter(g=>g.estimate!=null&&g.distance>=.45&&!g.closest).sort((a,b)=>b.distance-a.distance)[0];
    if(grades.length>4)return "Closest · "+who(best[0]);
    if(miss&&unit==="metre"&&Number(miss.delta)<0)return who(miss)+" set up camp!";
    if(miss&&unit==="year")return who(miss)+" time travelled!";
    return "Closest · "+who(best[0]);
  }
  window.EstimateReveal=Object.freeze({arrange,outcome});
})();
;
// The outlined field is the default. The keypad is for private comparison only.
// The stage alone owns Lock estimate. Dismissing an editor never sends an action.
window.EstimateEntry=(()=>{
  "use strict";
  function mount({root,$,q,axis,icon,format,canEdit,get,set,sync}){
    const input=$("input"), field=$("field"), hint=$("hint"), answer=field.closest(".gt-answer");
    root.dataset.entry??="field";
    const signed=+q.min<0;
    const range=[q.min,q.max].map(v=>q.unit==="year"?v:Number(v).toLocaleString("en-GB")).join(" – ");
    const bounds=range+(+q.step===1?"":" · "+q.step+" steps");
    let mode=root.dataset.entry, editing=false, previous=get(), draft="", first=false, pad, output, done, digitStart=false;
    let fieldHint, open, sign, finish;
    const remember=()=>{previous=get();draft=input.value;editing=true;};
    const restore=()=>{set(previous);input.value=draft;};
    function button(id,html,label){
      const el=document.createElement("button");
      el.id="gt-"+id;
      el.type="button";
      el.innerHTML=html;
      if(label)el.setAttribute("aria-label",label);
      return el;
    }
    function setup(){
      if(fieldHint)return;
      fieldHint=document.createElement("em");
      fieldHint.id="gt-invite";
      fieldHint.setAttribute("aria-hidden","true");
      field.append(fieldHint);
      open=button("open",'<span>'+icon("keypad")+"Use keypad</span>");
      open.setAttribute("aria-haspopup","dialog");
      field.after(open);
      open.onclick=openPad;
      open.onkeydown=event=>{
        if(!canEdit()||event.altKey||event.ctrlKey||event.metaKey)return;
        const k=asKey(event.key);
        if(k!=null&&!event.repeat){
          event.preventDefault();openPad();press(k);
        }
      };
      sign=button("sign","±","Change sign");
      finish=button("done",icon("check"),"Finish typing");
      // Keep the text field focused between a pointer down and click on a touch keyboard.
      for(const b of [sign,finish])b.onpointerdown=e=>e.preventDefault();
      $("minus").after(sign);
      $("plus").after(finish);
      finish.onclick=()=>endTyping(false);
      sign.onclick=()=>{
        if(!canEdit())return;
        input.focus({preventScroll:true});
        const selected=input.selectionStart===0&&input.selectionEnd===input.value.length;
        change(selected?"-":input.value.startsWith("-")?input.value.slice(1):"-"+input.value);
        input.setSelectionRange(input.value.length,input.value.length);
      };
      answer.addEventListener("focusout",event=>{
        if(editing&&!pad?.open&&![input,sign,finish].includes(event.relatedTarget))endTyping(false,false);
      });
    }
    function change(raw){
      if(!canEdit())return;
      input.value=raw;
      set(axis.parse(raw));
      sync(false);
    }
    function refresh(drag=false){
      if(drag&&mode==="field"&&!editing&&fieldHint&&!fieldHint.hidden)return;
      setup();
      const free=canEdit()&&!input.readOnly, a=mode==="field"&&free, b=mode==="keypad"&&free;
      const invalid=get()==null;
      const typing=editing&&a;
      input.tabIndex=free&&!b?0:-1;
      if(b)input.setAttribute("aria-hidden","true");else input.removeAttribute("aria-hidden");
      fieldHint.hidden=!a;
      open.hidden=!b;
      sign.hidden=!(typing&&signed);
      finish.hidden=!typing;
      finish.disabled=invalid;
      answer.classList.toggle("gt-typing",typing);
      answer.classList.toggle("gt-signed",typing&&signed);
      answer.classList.toggle("gt-padding",!!pad?.open);
      if(!a&&!b)return;
      const started=editing&&(!pad?.open||!digitStart);
      const partial=invalid&&started&&(/^-?$/.test(input.value)||
        (/^\d+$/.test(input.value)&&+q.min>0&&+input.value<+q.min&&input.value.length<String(+q.min).length));
      answer.classList.toggle("gt-incomplete",partial);
      const error=invalid&&!partial;
      const label=error?"Enter "+bounds:(editing?bounds:"");
      if(q.scale==="log")$("caption").textContent="Your estimate · Log scale";
      if(hint.textContent!==label)hint.textContent=label;
      hint.classList.toggle("error",error);
      if(typing||b)fieldHint.textContent="";
      else if(!fieldHint.firstChild)fieldHint.innerHTML=icon("edit")+'<span class="gt-tap">Tap to type</span><span class="gt-click">Click to type</span>';
      if(b){
        const value=invalid?input.value:format(q,axis.decimal(get()));
        open.setAttribute("aria-label","Use keypad to edit estimate, "+value);
        if(pad?.open){
          done.disabled=invalid;
          const text=(digitStart?"Selected, ":"")+(input.value||"Empty")+(error?", "+label:"");
          if(output.textContent!==text)output.textContent=text;
          answer.classList.toggle("gt-replace",digitStart);
        }
      }
    }
    function endTyping(cancel,blur=true){
      if(!editing||pad?.open)return;
      editing=false;
      if(cancel)restore();
      if(blur&&answer.contains(document.activeElement))document.activeElement.blur();
      sync(true);
    }
    input.addEventListener("pointerdown",()=>{first=document.activeElement!==input;});
    input.addEventListener("click",()=>{
      if(first&&editing){first=false;input.select();}
    });
    input.addEventListener("focus",()=>{
      if(!canEdit()||mode==="keypad")return;
      if(!editing)remember();
      if(get()!=null)input.value=axis.decimal(get());
      sync(false);
      input.select();
    });
    input.addEventListener("input",()=>{if(canEdit()&&mode!=="keypad")change(input.value);});
    input.addEventListener("keydown",e=>{
      if(!editing||e.isComposing||!["Escape","Enter"].includes(e.key))return;
      e.preventDefault();
      if(e.key==="Escape"||get()!=null)endTyping(e.key==="Escape");
    });

    // This keypad is a separate local editor. Modal focus prevents a tap reaching Lock underneath.
    function makePad(){
      pad=document.createElement("dialog");
      pad.id="gt-pad";
      pad.setAttribute("aria-label","Enter a number");
      pad.setAttribute("aria-describedby","gt-pad-range");
      const help=document.createElement("div");
      help.id="gt-pad-range";
      help.className="gt-sr";
      help.textContent=input.getAttribute("aria-label")+". "+bounds+". Done returns to the slider.";
      output=document.createElement("output");
      output.className="gt-sr";
      output.setAttribute("aria-live","polite");
      pad.append(help,output);
      function key(k,html=k,description){
        const b=button("key-"+k,html,description);
        b.dataset.key=k;
        pad.append(b);
        return b;
      }
      for(let n=1;n<=9;n++)key(String(n));
      if(signed)key("sign","±","Change sign");
      else key("clear","Clear","Clear number");
      key("0").classList.toggle("double",!signed&&!q.precision);
      if(q.precision)key("dot",".","Decimal point");
      else if(signed)key("clear","Clear","Clear number");
      key("erase",icon("erase"),"Delete last digit");
      key("cancel","Cancel");
      done=key("done",icon("check")+"Done","Use this estimate");
      pad.onclick=event=>{
        const key=event.target.closest("button")?.dataset.key;
        if(key)press(key);
      };
      pad.oncancel=event=>{event.preventDefault();closePad(true);};
      pad.onkeydown=event=>{
        if(event.ctrlKey||event.metaKey||event.altKey||event.isComposing)return;
        const k=asKey(event.key);
        if(k!=null){event.preventDefault();press(k);}
        if(event.key==="Enter"&&event.target===pad){
          event.preventDefault();if(!event.repeat)press("done");
        }
      };
      // Allow immediate hardware digits and Enter without implicitly activating the first key.
      pad.querySelector("button").autofocus=true;
      root.append(pad);
    }
    function asKey(k){
      if(/^\d$/.test(k))return k;
      if(k==="Backspace")return "erase";
      if(k==="Delete")return "clear";
      if(k==="-"&&signed)return "sign";
      if((k==="."||k===",")&&q.precision)return "dot";
      return null;
    }
    function press(k){
      if(!canEdit()||!pad?.open)return;
      if(k==="cancel"||k==="done"){
        if(k==="cancel"||get()!=null)closePad(k==="cancel");
        return;
      }
      let raw=input.value;
      if(k==="sign")raw=digitStart?"-":raw.startsWith("-")?raw.slice(1):"-"+raw;
      else if(k==="clear")raw="";
      else if(k==="erase")raw=raw.slice(0,-1);
      else {
        if(digitStart)raw="";
        if(k==="dot"){
          if(raw.includes("."))return;
          raw+=(raw===""||raw==="-"?"0.":".");
        }else{
          if(raw.split(".")[1]?.length>=q.precision||raw.length>=input.maxLength)return;
          raw=raw.replace(/^(-?)0$/,"$1")+k;
        }
      }
      digitStart=false;
      change(raw);
    }
    function placePad(){
      if(!pad?.open)return;
      const action=$("action").getBoundingClientRect();
      const space=innerHeight-action.top-5;
      pad.classList.toggle("compact",space<211&&!(signed&&q.precision));
      pad.classList.toggle("snug",space<241);
      const box=pad.getBoundingClientRect();
      const top=Math.max(0,Math.min(action.top,innerHeight-box.height-4));
      root.classList.toggle("gt-pad-covers",top<$("rail").getBoundingClientRect().bottom-2);
      pad.style.top=top+"px";
      pad.style.left=Math.max(0,Math.min(innerWidth-box.width,action.left+(action.width-box.width)/2))+"px";
    }
    function openPad(){
      if(!canEdit()||pad?.open)return;
      if(!pad)makePad();
      remember();digitStart=true;
      pad.showModal();pad.focus({preventScroll:true});
      if(get()!=null)input.value=axis.decimal(get());
      sync(false);placePad();
      window.addEventListener("resize",placePad);
      window.addEventListener("scroll",placePad,true);
    }
    function closePad(cancel){
      if(!pad?.open)return;
      window.removeEventListener("resize",placePad);
      window.removeEventListener("scroll",placePad,true);
      if(cancel)restore();
      editing=false;
      pad.close();
      root.classList.remove("gt-pad-covers");
      answer.classList.remove("gt-padding","gt-replace");
      sync(true);
      if(canEdit())open.focus({preventScroll:true});
    }
    function dismiss(){
      if(pad?.open)closePad(true);
      if(editing)endTyping(false);
    }
    function switchTo(value){
      dismiss();mode=value;
      if(root.dataset.phase==="estimate_question")sync(true);
    }
    return {refresh,switchTo,dismiss,destroy:()=>{dismiss();pad?.remove();}};
  }

  // The local review can hold two independent mobile viewports. srcdoc reuses the
  // original offline document, including its CSP, without a request or saved state.
  function hasSpace(){return !window.frameElement&&innerWidth>=720&&innerHeight>=630;}
  function compare(){
    if(window.frameElement?.dataset.preview){
      document.body.classList.add("entry-phone");
      return false;
    }
    const waiting=location.hash==="#waiting";
    if((!waiting&&location.hash!=="#entry")||!hasSpace())return false;
    const page="<!doctype html>"+document.documentElement.outerHTML;
    const main=document.createElement("main");
    main.setAttribute("aria-label",waiting?"Compare locking and waiting":"Compare mobile estimate controls");
    document.body.replaceChildren(main);
    document.body.classList.add("entry-pair");
    const options=waiting?[["cards","A · Player cards"],["names","B · Names"]]:[["field","A · Field"],["keypad","B · Keypad"]];
    for(const [type,label] of options){
      const frame=document.createElement("iframe");
      frame.title=label;
      frame.dataset.preview=type;
      frame.srcdoc=page;
      main.append(frame);
    }
    window.addEventListener("hashchange",()=>location.reload());
    return true;
  }
  return {mount,compare,hasSpace};
})();
;
// Presentation only. Consume public presence and lock flags. No guess, hint or grade data.
window.EstimateWait=(()=>{
  "use strict";
  function state(p,me,accepted){
    if(p.left||!p.online)return {kind:"away",label:p.left?"Left":"Reconnecting"};
    return (p.seat===me?accepted:p.locked)?{kind:"ready",label:"Locked in"}:
      {kind:"thinking",label:"Thinking…"};
  }
  function create({root,$,dialog,avatar,palette,escape,icon,say}){
    root.dataset.wait??="cards";
    let last="",members=[],thinking=[],ready=0,total=0,confirmedAt=-Infinity;
    const count=()=>total?ready+" of "+total+" locked":"Waiting for players";
    const names=()=>thinking.length===1?thinking[0].name:
      thinking.length===2?thinking[0].name+" & "+thinking[1].name:
      thinking.slice(0,2).map(p=>p.name).join(", ")+" +"+(thinking.length-2);
    const report=()=>count()+(thinking.length===0?"":thinking.length===1?" · "+names()+" is thinking":
      thinking.length===2?" · "+names()+" are thinking":" · "+thinking.length+" still thinking");
    const dots='<span class="gt-thought" aria-hidden="true"><i></i><i></i><i></i></span>';
    function reset(){
      root.removeAttribute("data-lock");
      root.classList.remove("gt-confirm");
      confirmedAt=-Infinity;
      last="";members=[];thinking=[];ready=0;total=0;
    }
    function controls({locked,pending,uncertain,ack}){
      const kind=locked?"confirmed":uncertain?"retry":pending?"sending":"";
      root.classList.toggle("gt-confirm",!!ack);
      if(!kind){root.removeAttribute("data-lock");return;}
      root.dataset.lock=kind;
      if(ack)confirmedAt=performance.now();
      $("caption").textContent="Your estimate";
      $("hint").textContent="";
      const invite=$("invite");
      invite.hidden=false;
      invite.innerHTML=icon(locked?"check":"clock")+(locked?"Locked in":uncertain?"Unconfirmed":"Sending…");
      if(!locked){
        say(uncertain?"Lock unconfirmed. Check lock status.":"Sending your estimate.");
        return;
      }
      const knob=root.querySelector(".gt-knob");
      if(!knob.firstElementChild)knob.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke-linejoin="round" stroke-linecap="round">'+
        '<path class="gt-shackle" d="M7 11V7a5 5 0 0 1 10 0v4"/><path d="M4 11h16v10H4zM12 15v2"/></svg>'+
        '<span aria-hidden="true" class="gt-lock-ring"></span>';
      if(!$("status")){
        $("action").innerHTML='<button id="gt-status" type="button" aria-haspopup="dialog"></button>';
        $("status").onclick=inspect;
      }
      last="";
    }
    function bar(){
      const parts=Array.from({length:total},(_,i)=>'<i class="'+(i<ready?"filled":"")+'"></i>').join("");
      return '<span class="gt-progress-copy">'+escape(count())+'</span>'+
        '<span class="gt-segments" aria-hidden="true">'+parts+'</span>'+icon("next");
    }
    function list(){
      const faces=thinking.slice(0,2).map(p=>'<span style="--c:'+palette(p.seat)+'">'+avatar(p.seat)+'</span>').join("");
      if(!thinking.length)return icon("check")+(total?"Everyone’s locked in":"Waiting for players");
      return '<span class="gt-faces">'+faces+dots+'</span>'+
        '<span class="gt-pending-friends"><small>Still thinking</small><b>'+escape(names())+'</b></span>'+icon("next");
    }
    function clock(label){
      if(!dialog.open)return;
      const t=dialog.querySelector("#gt-status-time");
      if(t&&t.textContent!==label)t.textContent=label;
    }
    function details(){
      const box=dialog.querySelector("#gt-status-list");
      if(!box)return;
      dialog.querySelector("#gt-status-count").textContent=report();
      const scroll=dialog.scrollTop;
      box.innerHTML=members.map(p=>'<li data-status="'+p.kind+'" style="--c:'+palette(p.seat)+'">'+
        avatar(p.seat)+'<b>'+escape(p.name)+'</b><span>'+icon(p.kind==="ready"?"check":"clock")+escape(p.label)+'</span></li>').join("");
      dialog.scrollTop=scroll;
    }
    function inspect(){
      dialog.innerHTML='<div class="gt-dialog-head"><h2 id="inspect-title">Player status</h2>'+
        '<span id="gt-status-time" role="timer"></span><button type="button" aria-label="Close player status">'+icon("close")+'</button></div>'+
        '<p id="gt-status-count" role="status" aria-atomic="true"></p><ul id="gt-status-list" aria-label="Players"></ul>';
      details();
      dialog.querySelector("button").onclick=()=>dialog.close();
      dialog.showModal();
      clock($("time").textContent);
      dialog.scrollTop=0;
    }
    function update(players,me,accepted){
      const view=players.map(p=>({seat:p.seat,name:p.seat===me?"You":p.name,...state(p,me,accepted)}));
      const key=JSON.stringify([root.dataset.wait,accepted,view]);
      if(key===last)return;
      last=key;
      const prior=new Map(members.map(p=>[p.seat,p.kind]));
      members=view;
      thinking=view.filter(p=>p.kind==="thinking");
      ready=view.filter(p=>p.kind==="ready").length;
      total=ready+thinking.length;
      const visible=new Set();
      for(const tile of $("roster").querySelectorAll("[data-status]:not(.gt-all)")){
        visible.add(+tile.dataset.seat);
        const arrived=tile.dataset.status==="ready"&&prior.get(+tile.dataset.seat)==="thinking";
        tile.classList.toggle("gt-arrived",arrived);
        if(tile.dataset.status==="thinking"&&!tile.querySelector(".gt-thought"))
          tile.querySelector(".gt-face").insertAdjacentHTML("beforeend",dots);
        tile.setAttribute("aria-haspopup","dialog");
      }
      // Keep the same cards in place. Highlight activity beyond the three visible seats.
      const more=$("roster").querySelector(".gt-all");
      if(more&&accepted&&root.dataset.wait==="cards"){
        const hidden=thinking.filter(p=>!visible.has(p.seat));
        const label="All "+members.length+" players";
        more.setAttribute("aria-haspopup","dialog");
        more.setAttribute("aria-label",label+". "+report());
        const status=hidden.length===1?escape(hidden[0].name)+" thinking":hidden.length+" thinking";
        more.classList.toggle("gt-more",hidden.length>0);
        if(hidden.length)more.dataset.status="thinking";
        else delete more.dataset.status;
        more.innerHTML=icon("people")+(hidden.length?
          '<span><b>'+label+'</b><small>'+status+'</small></span>':label);
      }
      if(dialog.open)details();
      if(!accepted||!$("status"))return;
      const button=$("status");
      const meter=button.querySelector(".gt-segments");
      if(root.dataset.wait==="names")button.innerHTML=list();
      else if(!meter||meter.children.length!==total)button.innerHTML=bar();
      else{
        button.querySelector(".gt-progress-copy").textContent=count();
        Array.from(meter.children).forEach((part,i)=>part.classList.toggle("filled",i<ready));
      }
      button.setAttribute("aria-label",report()+". Show all players");
      if(!dialog.open)say("Locked in. "+report());
    }
    return {reset,controls,update,state,inspect,clock,justConfirmed:()=>performance.now()-confirmedAt<400};
  }
  return {create};
})();
;
/* Presentation only. No answer lookup, scoring, voting decisions or clock transitions. */
(() => {
  "use strict";
  const escape = text => String(text ?? "").replace(/[&<>"']/g, c =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
  const formats=new Map();
  function num(n,precision=0){
    if(!formats.has(precision))formats.set(precision,new Intl.NumberFormat("en-GB",{
      minimumFractionDigits:precision,maximumFractionDigits:precision
    }));
    return formats.get(precision).format(Number(n));
  }
  const units = {kilogram:"kg",centimetre:"cm",millimetre:"mm",mph:"mph",metre:"m", kilometre:"km", celsius:"°C", percent:"%", year:"CE",
    "duration-year":"years", people:"people", day:"days", second:"s", minute:"min", count:""};
  const unit = q => units[q.unit] ?? q.unit;
  function format(q,n,delta=false) {
    if(n==null)return "No estimate";
    const value=q.unit==="year"?String(+n):num(n,q.precision??String(n).split(".")[1]?.length);
    if(q.unit==="count"&&q.count_label){
      if(q.count_label.kind==="level")return delta?value+(+n===1?" level":" levels"):"Level "+value;
      return value+" "+(+n===1?q.count_label.one:q.count_label.other);
    }
    const noun=delta&&q.unit==="year"?"years":delta&&q.unit==="percent"?"pp":unit(q);
    return [value,+n===1&&["years","days"].includes(noun)?noun.slice(0,-1):noun].filter(Boolean).join(" ");
  }
  const colours=["#ffdc5c","#ff8eb6","#ada7ff","#59d9ff","#f4a1f5","#ffad7c","#80dcbd","#85b7ff",
    "#d2abff","#b5df79","#feb5c9","#ffb85a","#88d6e0","#9bb9ea","#e9c3f9","#b6e8a5"];
  const palette=seat=>colours[(seat-1)%colours.length]||colours[0];
  const paths = {
    lock:'M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3 M12 14v3',
    check:'m4 12 5 5L20 6', next:'M4 12h16m-7-7 7 7-7 7',
    replay:'M4 4v6h6M4 10a8 8 0 1 1 1 7', edit:'M4 16 16 4l4 4L8 20H4zm9-9 4 4',
    settings:'M4 6h8m5 0h3M4 18h3m5 0h8 M12 6a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M7 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
    target:'M19.8 10A8.5 8.5 0 1 1 14 4M15.8 12a4 4 0 1 1-4-4m0 4 9-9m-4 4V3l3-2v4h4l-2 3h-5',
    crown:'m3 6 5 5 4-7 4 7 5-5-2 12H5zM6 21h12',
    clock:'M21 13a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 13l3-4M10 1h4',
    geography:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2c-6 6-6 14 0 20 6-6 6-14 0-20',
    history:'M2 8h20L12 2zM5 11v7m7-7v7m7-7v7M2 21h20',
    science:'M8 2h8m-6 0v7L3 20q0 2 2 2h14q2 0 2-2L14 9V2M7 14h10',
    gaming:'M9 6h6q6-2 7 11-1 5-6-1H8q-5 6-6 1Q3 4 9 6M6 11h4M8 9v4m7-1v.1m3-2v.1',
    info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 16v-5m0-4v.3',
    people:'M15 20v-2q0-4-6-4t-6 4v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M16 4q6 3 0 6m1 4q4 0 4 6',
    close:'M6 6l12 12M18 6 6 18', minus:'M5 12h14', plus:'M5 12h14M12 5v14',
    keypad:'M5 3h.2M12 3h.2M19 3h.2M5 9h.2M12 9h.2M19 9h.2M5 15h.2M12 15h.2M19 15h.2M12 21h.2',
    erase:'M2 12l7-8h13v16H9z M12 9l6 6m0-6-6 6'
  };
  const icon = id => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[id]+'"/></svg>';

  function scale(q) {
    const factor=10**q.precision;
    const scaled=v=>Math.round(Number(v)*factor);
    const min=scaled(q.min), max=scaled(q.max), step=scaled(q.step);
    const count=(max-min)/step;
    const log=q.scale==="log";
    if(![min,max,step,max-min,count].every(Number.isSafeInteger) || step<=0 || count<1 ||
        count>2147483647 || (log && min<=0)) throw Error("Invalid estimate range");
    const clamp=v=>Math.max(0,Math.min(count,v));
    const decimal=t=>((min+step*clamp(t))/factor).toFixed(q.precision);
    const at=p=>p<=0?0:p>=1?count:clamp(Math.round(log?
      (Math.exp(Math.log(min)+p*Math.log(max/min))-min)/step:p*count));
    const position=v=>log?Math.log(scaled(v)/min)/Math.log(max/min):(scaled(v)-min)/(max-min);
    function parse(raw) {
      let text=String(raw).trim().replace("−","-");
      if((q.precision===0||text.includes("."))&&/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text))text=text.replaceAll(",","");
      if(!/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(text))return null;
      const [whole,part=""]=text.replace(/^[+-]/,"").split(/[.,]/);
      if(/[1-9]/.test(part.slice(q.precision)))return null;
      const value=Number(whole+part.slice(0,q.precision).padEnd(q.precision,"0"))*(text.startsWith("-")?-1:1);
      if(!Number.isSafeInteger(value)||value<min||value>max||(value-min)%step)return null;
      return (value-min)/step;
    }
    return {count,at,decimal,position,parse,clamp};
  }

  function addEstimateVote(room,header,body,mobile) {
    const group=body.querySelector(".pr-modes");
    if (!group || !Array.isArray(room.votes) || room.votes.length<3) return;
    const solo=room.players.filter(p=>p.ready).length===1&&room.players.some(p=>p.seat===room.me&&p.ready);
    const up=room.mode==="give_or_take", selected=room.vote===2;
    const button=group.firstElementChild.cloneNode(true);
    button.dataset.pick="2";
    button.setAttribute("aria-pressed",String(selected));
    button.querySelector("small").textContent=mobile&&up&&!solo?"UP NEXT":"ESTIMATE";
    button.querySelector("b").textContent="Give or Take";
    button.querySelector(".pr-votes").textContent=solo?(selected?"✓ Selected":"5 estimates"):(selected?"✓ You · ":"")+room.votes[2]+(room.votes[2]===1?" vote":" votes");
    group.append(button);
    group.classList.add("gt-modes");
    if(!up)return;
    group.firstElementChild.querySelector("small").textContent="VERSUS";
    header.querySelector(".pr-kicker").textContent=(solo?"SOLO":"UP NEXT")+" · GIVE OR TAKE";
    const best=room.solo_stats?.give_or_take?.best;
    body.querySelector("p").textContent=solo&&!mobile?
      "Get as close as you can to score up to 5,000 points."+(best!=null?" Your best · "+num(best)+" pts":""):
      mobile?"5 estimates · 20s each · Accuracy only":"Find the number. See where your friends land. Closest scores the most.";
    const facts=body.querySelector(".pr-facts");
    if(facts)facts.innerHTML="<div><b>5</b><small>questions</small></div><div><b>1,000</b><small>points each</small></div><div><b>20s</b><small>per question</small></div>";
    const start=body.querySelector('[data-party="start"]');
    if(start){start.dataset.pick="2";start.textContent=solo?"Start Give or Take solo":"Start Give or Take";}
    const rules=body.querySelector(".pr-rules");
    if(solo&&rules)rules.innerHTML="<summary>How to play</summary><p>Drag the slider or type a number. Lock your estimate within 20 seconds. Accuracy earns up to 1,000 points per question. Beat your personal best over five questions.</p>";
    else if(rules){
      // Keep the lobby's voting rules when Give or Take takes the lead.
      const voting=rules.querySelector("p");
      rules.innerHTML="<summary>How to play</summary><p>Drag the slider or type a number. Lock before time runs out. Everyone’s dots appear first, then the answer. Only accuracy counts.</p>";
      if(voting)rules.querySelector("summary").after(voting);
    }
  }

  function create({root,dialog,announce,send,advance,replay,reviewControls=()=>false,practice=()=>false,art=()=>"",categories}) {
    const $=id=>root.querySelector("#gt-"+id);
    const say=text=>{if(announce.textContent!==text)announce.textContent=text;};
    let room, q, axis, tick, pending=false, uncertain=false, animationReady=false, until, token;
    let selected=null, setting="bounce",lastRoster=null,entry,lastClock;
    const me=()=>room.players.find(p=>p.seat===room.me);
    const playing=()=>room.players.filter(p=>p.playing);
    const name=seat=>room.players.find(p=>p.seat===seat)?.name || "Player";
    const mine=seat=>seat===room.me;
    const avatar=seat=>'<span class="gt-face" aria-hidden="true" '+art(seat)+'>'+(viewport?"":escape(Array.from(name(seat)).slice(0,2).join("").toUpperCase()))+'</span>';
    const left=()=>Math.max(0,Math.ceil((until-performance.now())/1000));
    const active=()=>room?.phase==="estimate_question";
    const revealed=()=>room.phase==="estimate_reveal";
    const canEdit=()=>active()&&room.estimation.can_lock&&room.estimation.mine==null&&me()?.playing&&!pending&&!uncertain&&left()>0;
    const detail=g=>g.estimate==null?"No estimate":g.exact?"Exact!":
      format(q,Math.abs(Number(g.delta)),true)+(Number(g.delta)>0?" over":" under");
    const guesses=()=>revealed()?room.estimation.grades:room.phase==="estimate_guesses"?room.estimation.guesses:[];
    const bySeat=(rows,seat)=>rows.find(r=>r.seat===seat);
    const motion=()=>!matchMedia("(prefers-reduced-motion: reduce)").matches;
    const waitingUI=window.EstimateWait.create({root,$,dialog,avatar,palette,escape,icon,say});
    const focusStage=()=>{if(root.contains(document.activeElement))root.focus({preventScroll:true})};
    const viewport=root.closest("#numeric");
    function fitQuestion(){
      if(!viewport)return;
      const view=window.visualViewport;
      const h=Math.floor(view?.height??innerHeight);
      if(!active()||h>510||(view?.scale??1)>1){
        delete viewport.dataset.fit;
        return;
      }
      viewport.style.setProperty("--gt-height",h+"px");
      viewport.style.setProperty("--gt-top",(view?.offsetTop??0)+"px");
      const narrow=innerWidth<480;
      viewport.dataset.fit=!narrow&&h<195?"tiny":h<(narrow?350:305)?"short":"compact";
    }
    function watchViewport(on){
      if(!viewport)return;
      const method=on?"addEventListener":"removeEventListener";
      window[method]("resize",fitQuestion);
      window.visualViewport?.[method]("resize",fitQuestion);
      window.visualViewport?.[method]("scroll",fitQuestion);
      if(on)fitQuestion();
      else delete viewport.dataset.fit;
    }
    function clock(){
      if(!room)return;
      const timer=$("time");
      if(!timer)return;
      const s=left();
      if(lastClock===s)return;
      lastClock=s;
      const label=active()?practice()?"Practice":s+"s":room.phase==="estimate_guesses"?"Guesses":revealed()?"Answer":"Final";
      timer.parentElement.classList.toggle("practice",active()&&practice());
      if(timer.textContent!==label)timer.textContent=label;
      waitingUI.clock(label);
      const remaining=$("remaining");
      if(remaining&&remaining.textContent!==s+"s")remaining.textContent=s+"s";
      timer.parentNode.classList.toggle("urgent",active()&&s<=5);
      if(active()&&s===0&&!$("range").disabled)controls();
    }
    const categoriesDefault={geography:"Geography",gaming:"Gaming",history:"History",science:"Science"};
    function header(){
      const label=root.dataset.daily==='practice'?'Unranked practice':root.dataset.daily==='true'?'Daily Give or Take':'Give or Take';
      return '<div class="gt-bar"><div class="gt-mode"><span class="gt-mode-art" aria-hidden="true"></span>'+label+'</div>'+
        '<div class="gt-steps"><span>Question <b>'+room.number+'</b> of 5</span><span aria-hidden="true">'+
        [1,2,3,4,5].map(i=>'<i class="'+(i===room.number?"now":i<room.number?"done":"")+'"></i>').join("")+'</span></div>'+
        '<div class="gt-clock" role="timer">'+icon("clock")+'<b id="gt-time"></b></div></div>';
    }
    let dragFrame=null,handle,fill,paintedTick;
    function cancelDrag(){
      if(dragFrame!==null)cancelAnimationFrame(dragFrame);
      dragFrame=null;
    }
    function mount(){
      lastRoster=null;paintedTick=null;
      const category=categories?.[q.category_id];
      const artScene=q.category_id==="geography"?document.querySelector("#gt-scenery").innerHTML:"";
      const labels=Array.from({length:5},(_,i)=>{
        const value=axis.decimal(axis.at(i/4));
        const text=q.unit==="year"?String(+value):Number(value)>=1000000&&+value%1000000===0?+value/1000000+"M":
          Number(value)>=1000&&+value%1000===0&&q.scale==="log"?+value/1000+"k":num(value,q.precision);
        return '<span title="'+escape(format(q,value))+'">'+escape(text)+'</span>';
      });
      root.innerHTML=header()+'<section class="gt-stage"><div class="gt-hero" data-theme="'+escape(q.category_id)+'">'+artScene+
        '<div class="gt-subject" style="--category:'+escape(category?.color||"#66efd6")+'">'+
        icon(q.category_id in paths?q.category_id:"target")+escape(category?.label||categoriesDefault[q.category_id]||"Mixed")+'</div>'+
        '<h1'+(q.prompt.length>125?' class="gt-long-prompt"':'')+'>'+escape(q.prompt)+'</h1></div><div class="gt-console">'+
        '<div class="gt-readout"><span id="gt-caption"></span><div class="gt-answer">'+
        '<button id="gt-minus" aria-label="Decrease one step">'+icon("minus")+'</button>'+
        '<div class="gt-value"><label id="gt-field"><input id="gt-input" type="text" autocomplete="off" inputmode="'+
        (q.precision?"decimal":"numeric")+'" enterkeyhint="done" spellcheck="false" maxlength="24" aria-describedby="gt-hint" aria-label="Your estimate in '+escape(unit(q)||"units")+'"><span>'+escape(unit(q))+'</span></label>'+
        '<div id="gt-result" hidden></div></div><button id="gt-plus" aria-label="Increase one step">'+icon("plus")+'</button></div></div>'+
        '<div class="gt-rail" id="gt-rail"><div id="gt-hint"></div><div class="gt-ruler"></div>'+
        '<div class="gt-base"><i class="gt-fill"></i><span class="gt-handle"><i class="gt-knob"></i></span></div>'+
        '<div id="gt-pins" aria-hidden="true"></div>'+
        '<input id="gt-range" aria-label="Estimate slider" type="range" min="0" max="1000000" step="1">'+
        '<div class="gt-labels">'+labels.join("")+'</div></div>'+
        '<div id="gt-action"></div></div></section><div id="gt-lower"><div id="gt-roster" aria-label="Player scores"></div></div>';
      const input=$("input"),slider=$("range");
      entry=window.EstimateEntry.mount({root,$,q,axis,icon,format,canEdit,sync,
        get:()=>tick,set:value=>{tick=value;}});
      handle=root.querySelector(".gt-handle");
      fill=root.querySelector(".gt-fill");
      // Lock and keyboard actions always see the last tick, even before the next paint.
      slider.addEventListener("input",()=>{
        if(!canEdit())return;
        tick=axis.at(slider.valueAsNumber/1000000);
        if(dragFrame===null)dragFrame=requestAnimationFrame(()=>{
          dragFrame=null;
          sync(true,true);
        });
      });
      // Follow the pointer between steps. Settle on the exact legal value on release.
      const settle=()=>{if(canEdit())sync(true);};
      slider.addEventListener("change",settle);
      slider.addEventListener("pointercancel",settle);
      function move(amount){
        if(!canEdit())return;
        tick=axis.clamp((tick??q.start_tick)+amount);
        sync(true);
      }
      $("minus").onclick=()=>move(-1);
      $("plus").onclick=()=>move(1);
      [input,slider].forEach(control=>control.onkeydown=e=>{
        if(!canEdit()||e.altKey||e.metaKey||e.ctrlKey)return;
        if(e.isComposing||e.defaultPrevented)return;
        const arrows={ArrowUp:1,ArrowDown:-1};
        if(control===slider)Object.assign(arrows,{ArrowRight:1,ArrowLeft:-1,Home:-axis.count,End:axis.count,
          PageUp:Math.ceil(axis.count/10),PageDown:-Math.ceil(axis.count/10)});
        if(Object.hasOwn(arrows,e.key)){e.preventDefault();move(arrows[e.key]);}
        if(control===slider&&e.key==="Enter"&&!e.repeat){e.preventDefault();lock();}
      });
    }
    function sync(write,drag=false) {
      cancelDrag();
      const input=$("input");
      if(!input)return;
      // While dragging between ticks only the two transforms need to change.
      const slider=$("range"),tracking=drag&&slider.matches(":active");
      if(tracking&&tick!=null&&paintedTick===tick){
        const p=slider.valueAsNumber/1000000;
        handle.style.transform="translate3d("+p*100+"%,0,0)";
        fill.style.transform="scaleX("+p+")";
        return;
      }
      paintedTick=tick;
      const invalid=tick==null;
      const validityChanged=input.getAttribute("aria-invalid")!==String(invalid);
      if(validityChanged)input.setAttribute("aria-invalid",String(invalid));
      const raw=invalid?input.value:axis.decimal(tick);
      if(write&&!invalid){
        const value=document.activeElement===input?raw:q.unit==="year"?String(+raw):num(raw,q.precision);
        if(input.value!==value)input.value=value;
      }
      $("field").classList.toggle("wide",input.value.length>6);
      $("field").classList.toggle("long",input.value.length>8);
      if(!invalid){
        const p=tracking?slider.valueAsNumber/1000000:axis.position(raw);
        if(!tracking&&slider.valueAsNumber!==Math.round(p*1000000))slider.value=Math.round(p*1000000);
        const label=format(q,raw);
        if(slider.getAttribute("aria-valuetext")!==label)slider.setAttribute("aria-valuetext",label);
        handle.style.transform="translate3d("+p*100+"%,0,0)";
        fill.style.transform="scaleX("+p+")";
      }
      if(q.unit==="count"&&q.count_label){
        const noun=q.count_label.kind==="level"?"Level":+raw===1?q.count_label.one:q.count_label.other;
        const suffix=$("field").querySelector("span");
        if(suffix.textContent!==noun)suffix.textContent=noun;
        $("field").classList.toggle("level",q.count_label.kind==="level");
        const label="Your estimate in "+noun;
        if(input.getAttribute("aria-label")!==label)input.setAttribute("aria-label",label);
      }
      // Reserve whole digit columns, including separators. Size the combined
      // readout in CSS so dragging never needs to force a layout measurement.
      const field=$("field"), columns=Math.max(1.5,input.value.length);
      const width="calc("+columns+"ch + 4px)";
      if(input.style.width!==width)input.style.width=width;
      const unitLength=field.querySelector("span").textContent.length;
      const space=columns*.7+unitLength*.38;
      field.classList.toggle("stack-unit",unitLength>0&&space>7);
      if(field.style.getPropertyValue("--readout-em")!==String(space))field.style.setProperty("--readout-em",space);
      const free=canEdit();
      const disable=(el,value)=>{if(el&&el.disabled!==value)el.disabled=value;};
      disable($("lock"),invalid||!free);
      disable($("minus"),!free||tick===0);
      disable($("plus"),!free||tick===axis.count);
      entry.refresh(drag&&!validityChanged&&free);
    }
    function controls(ack=false){
      const e=room.estimation;
      const watch=!me()?.playing, locked=e.mine!=null;
      const free=canEdit();
      if(!free)entry.dismiss();
      if(locked)tick=axis.parse(e.mine);
      if(!free&&document.activeElement?.closest(".gt-console"))focusStage();
      $("range").disabled=!free;
      $("input").readOnly=!free;
      $("input").tabIndex=free?0:-1;
      root.classList.toggle("frozen",!free);
      root.classList.toggle("watching",watch);
      $("caption").textContent=watch?"Watching":locked?"Your locked estimate":"Your estimate";
      $("field").hidden=watch;
      $("result").hidden=!watch;
      $("result").textContent=watch?"Estimates hidden":"";
      const waiting=watch?"You can join the next match":uncertain?"Check your lock":pending?"Locking in…":
        locked?"Locked in · Waiting for friends":!left()?"Time’s up · Checking estimates":"Waiting for the room";
      if(free)$("action").innerHTML='<button class="gt-primary" id="gt-lock">'+icon("lock")+'Lock estimate</button>';
      else if(uncertain)$("action").innerHTML='<button class="gt-primary" id="gt-retry">Check lock status</button>';
      else $("action").innerHTML='<div class="gt-wait">'+icon(locked?"check":"clock")+waiting+'</div>';
      if($("lock")){
        // Let the click submit before a mobile keyboard collapse can move the button.
        $("lock").onpointerdown=event=>{
          if(document.activeElement===$("input")&&event.pointerType==="touch")event.preventDefault();
        };
        $("lock").onclick=lock;
      }
      if($("retry"))$("retry").onclick=()=>send({p_action:"v2:view",p_step:room.step});
      sync(locked||document.activeElement!==$("input"));
      if(!watch){
        waitingUI.controls({pending,uncertain,locked,ack});
        if(locked||pending||uncertain)return;
      }
      if(!free){$("hint").textContent=q.scale==="log"?"Logarithmic scale":"Linear scale";say(waiting);}
    }
    async function lock(){
      if(!canEdit()||tick==null)return;
      pending=true;
      const step=room.step;
      controls();
      try {await send({p_action:"v2:estimate",p_step:step,p_pick:tick});}
      catch{
        if(room?.step!==step)return;
        pending=false;uncertain=true;controls();
      }
    }
    // Keep every x position exact. Fit text independently, with leaders to the real dots.
    function drawPins(animate=false){
      const area=$("pins");
      if(!area||active()||!room)return;
      const width=area.clientWidth,h=area.clientHeight;
      lastWidth=width;lastHeight=h;
      if(!width)return;
      const visible=guesses().filter(g=>g.estimate!=null).map(g=>({seat:g.seat,estimate:g.estimate,x:axis.position(g.estimate)}));
      const {entries,labels,twoRows,dense,compact}=window.EstimateReveal.arrange(visible,width,h,room.me,selected);
      const line=(a,y,b,z,c)=>'<line x1="'+a+'" y1="'+y+'" x2="'+b+'" y2="'+z+'" stroke="'+c+'" stroke-width="1.5" opacity=".72"/>';
      let pins="",lines="",tags="";
      const short=seat=>mine(seat)?"You":name(seat);
      const number=g=>q.unit==="year"?g.estimate:num(g.estimate,q.precision);
      const leader=entries.find(g=>mine(g.seat));
      for(const g of entries){
        const c=palette(g.seat);
        if(g.lane)lines+=line(g.px,h,g.px,g.y,c);
        const classes=[mine(g.seat)?"own":"",selected===g.seat?"selected":"",g.crowded?"crowded":"",g.lane?"peer":""].join(" ");
        pins+='<i aria-hidden="true" data-marker="'+g.seat+'" class="gt-dot '+classes+'" style="--p:'+g.x*100+'%;--y:'+g.y+'px;--c:'+c+';--i:'+g.index+'"></i>';
      }
      const focused=area.contains(document.activeElement)?document.activeElement.dataset.anchor:null;
      labels.forEach(({members,point:g,identical,left,top,width:w},i)=>{
        const c=palette(g.seat),more=members.length-1;
        const namesFit=identical&&members.length<=4&&w>=50+members.length*41;
        const badge=more&&!namesFit?'<em>+'+more+'</em>':"";
        const names=(namesFit?members:[g]).map(m=>'<b style="color:'+palette(m.seat)+'">'+escape(short(m.seat))+'</b>').join("");
        const title=members.map(m=>short(m.seat)+" "+format(q,m.estimate)).join(", ");
        lines+=line(left+w/2,top+(twoRows?17:24),g.px,g.y,c);
        tags+='<button data-label="'+i+'" data-anchor="'+g.seat+'" class="gt-tag'+(more?' grouped':'')+'" style="left:'+left+'px;top:'+top+'px;width:'+w+'px;--c:'+c+
          ';--i:'+g.index+'" aria-haspopup="dialog" aria-label="'+escape(title)+'. Inspect estimates"><span>'+names+'</span><strong>'+escape(number(g))+'</strong>'+badge+'</button>';
      });
      if(revealed()){
        const x=axis.position(room.estimation.answer);
        if(leader&&Math.abs(x-leader.x)*width>18){
          const left=Math.min(x,leader.x),w=Math.abs(x-leader.x);
          pins+='<span aria-hidden="true" class="gt-distance" style="left:'+left*100+'%;width:'+w*100+'%;transform-origin:'+(x<leader.x?'left':'right')+'"></span>';
        }
        const exact=room.estimation.grades.some(g=>g.exact);
        const close=entries.some(p=>Math.abs(p.x-x)*width<26);
        const below=entries.some(p=>p.y>h&&Math.abs(p.x-x)*width<17);
        const type=exact?"hit":close?(below?"near stack":"near"):"clear";
        pins+='<span aria-hidden="true" class="gt-truth '+type+'" style="left:'+x*100+'%"><i></i><span class="gt-ray"></span></span>';
      }
      area.removeAttribute("aria-hidden");
      area.setAttribute("role","group");
      area.setAttribute("aria-label","Inspect player estimates");
      area.className=(animate&&root.classList.contains("gt-motion")?"gt-animate ":"")+(twoRows?"tight ":"")+(dense?"dense ":"")+(compact?"compact ":"")+setting;
      area.innerHTML='<svg aria-hidden="true" class="gt-leaders" width="'+width+'" height="'+h+'">'+lines+'</svg>'+pins+tags;
      area.onclick=event=>{
        const tag=event.target.closest("[data-label]");
        if(!tag)return;
        const group=labels[Number(tag.dataset.label)];
        inspect(group.point.seat,group.members.length>1?group.members.map(m=>m.seat):null);
      };
      if(focused)area.querySelector('[data-anchor="'+focused+'"]')?.focus({preventScroll:true});
    }
    const observer=new ResizeObserver(([{target}])=>{
      if(room&&!active()&&target===$("pins")&&
        (target.clientWidth!==lastWidth||target.clientHeight!==lastHeight))drawPins();
    });
    let lastWidth=0,lastHeight=0;
    const earlier=new Map();
    function standings(){
      const e=room.estimation;
      const visible=playing();
      const box=$("roster");
      const cols=String(Math.min(4,visible.length));
      if(box.style.getPropertyValue("--cols")!==cols)box.style.setProperty("--cols",cols);
      const view=visible.length>4?[...(me()?.playing?[me()]:[]),...visible.filter(p=>!mine(p.seat))].slice(0,3):visible;
      // In a large room reserve the third tile for an otherwise hidden closest player.
      if(visible.length>4&&revealed()){
        const closest=visible.find(p=>bySeat(e.grades,p.seat)?.closest);
        if(closest&&!view.includes(closest))view[2]=closest;
      }
      const rows=view.map(p=>{
        const g=bySeat(guesses(),p.seat), s=bySeat(e.standings,p.seat);
        const label=mine(p.seat)?"You":p.name;
        const status=active()?waitingUI.state(p,room.me,e.mine!=null):null;
        const state=status?.label??format(q,g?.estimate);
        const locked=status?.kind==="ready";
        const rise=revealed()&&s.movement&&room.number>1;
        const rank=rise?'<span class="gt-change '+(s.movement>0?"up":"down")+'" aria-label="Rank '+s.rank+'">'+(s.movement>0?"↑":"↓")+Math.abs(s.movement)+'</span>':"";
        const description=label+", "+state+(revealed()?", "+detail(g)+", "+g.points+" points, "+s.score+" total, rank "+s.rank+(g.closest?", closest":""):"");
        return '<button data-seat="'+p.seat+'" aria-label="'+escape(description)+'" class="gt-player '+(g?.closest?"closest ":"")+
          (locked?"locked":"")+'" '+(status?'data-status="'+status.kind+'" ':"")+'style="--c:'+palette(p.seat)+'">'+avatar(p.seat)+
          '<span class="gt-copy"><b>'+escape(label)+'</b><span>'+(locked&&!g?icon("check"):"")+escape(state)+'</span></span>'+
          '<span class="gt-total">'+(g?.closest?icon("crown"):"")+'<b>'+(revealed()?"+"+num(g?.points||0):num(s?.score||0))+
          '</b><small>'+(revealed()?num(s?.score||0)+" total":"pts")+'</small></span>'+rank+
          (revealed()&&earlier.has(p.seat)?'<span class="gt-before" aria-hidden="true"><b>'+num(earlier.get(p.seat))+'</b><small>pts</small></span>':"")+'</button>';
      });
      if(visible.length>4)rows.push('<button class="gt-player gt-all" data-seat="all">'+icon("people")+'All '+visible.length+' players</button>');
      const current=document.activeElement?.dataset?.seat;
      const markup=rows.join("");
      if(lastRoster!==markup){
        lastRoster=markup;
        box.innerHTML=markup;
        if(current)Array.from(box.children).find(i=>i.dataset.seat===current)?.focus({preventScroll:true});
      }
      box.onclick=event=>{
        const button=event.target.closest("[data-seat]");
        if(button)inspect(Number(button.dataset.seat)||null);
      };
      if(active())waitingUI.update(visible,room.me,e.mine!=null);
    }
    function inspect(seat=null,group=null){
      if(active()){waitingUI.inspect();return;}
      const e=room.estimation;
      const inView=group?e.standings.filter(s=>group.includes(s.seat)):e.standings;
      const rows=inView.map(s=>{
        const p=bySeat(room.players,s.seat),g=bySeat(guesses(),s.seat);
        const note=g?format(q,g.estimate)+(revealed()&&g.estimate!=null?" · "+detail(g):""):
          p?.locked?"Locked in":"Thinking…";
        const change=revealed()&&room.number>1&&s.movement?
          '<small class="'+(s.movement>0?'up':'down')+'">'+(s.movement>0?'↑':'↓')+Math.abs(s.movement)+'</small>':"";
        return '<button class="gt-line'+(mine(s.seat)?" is-player":"")+'" data-who="'+s.seat+'" aria-pressed="'+(seat===s.seat)+'" style="--c:'+palette(s.seat)+'">'+
        '<b>#'+s.rank+change+'</b>'+avatar(s.seat)+'<span><b>'+escape(name(s.seat))+(mine(s.seat)?" (you)":"")+'</b><small>'+escape(note)+'</small></span>'+
        '<b>'+num(s.score)+(revealed()?'<small>+'+num(g?.points||0)+'</small>':'')+'</b></button>';
      });
      const link=revealed()?sourceNote(e):"";
      const heading=group?group.length+" estimates":"Standings";
      dialog.innerHTML='<div class="gt-dialog-head"><h2 id="inspect-title">'+heading+'</h2><button aria-label="Close standings">'+icon("close")+'</button></div>'+
        (revealed()?'<p>Answer · <b>'+escape(format(q,e.answer))+'</b></p>':"")+
        (!active()?'<p>Choose a player to highlight their dot.</p>':"")+rows.join("")+
        (group?'<button id="gt-all-rows">All standings</button>':link);
      dialog.querySelector("button").onclick=()=>dialog.close();
      const all=dialog.querySelector("#gt-all-rows");
      if(all)all.onclick=()=>{inspect(seat);dialog.querySelector("button").focus();};
      for(const b of dialog.querySelectorAll("[data-who]"))b.onclick=()=>{
        selected=Number(b.dataset.who);
        dialog.close();
        if(!active()){
          drawPins();
          areaFocus(selected);
        }
      };
      if(!dialog.open)dialog.showModal();
      dialog.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:"nearest"});
    }
    function areaFocus(seat){
      ($("pins").querySelector('[data-anchor="'+seat+'"]')||$("breakdown")||root).focus({preventScroll:true});
    }
    function reveal(lastLock=false){
      const e=room.estimation;
      const exact=revealed()&&e.grades.some(g=>g.exact);
      root.classList.toggle("gt-perfect",exact);
      $("field").hidden=true;$("result").hidden=false;
      $("range").disabled=true;
      $("caption").textContent=revealed()?(exact?"Exact answer!":"The answer"):"Everyone’s estimates";
      $("result").textContent=revealed()?format(q,e.answer):me()?.playing?"How close are you?":"How close are they?";
      $("range").setAttribute("aria-hidden","true");
      const burst=$("result").parentElement.querySelector(".gt-sparks");
      if(burst)burst.remove();
      if(exact&&root.classList.contains("gt-motion")&&root.dataset.landing==="spotlight"){
        const stars=document.createElement("span");
        stars.className="gt-sparks";
        stars.setAttribute("aria-hidden","true");
        for(let index=0;index<10;index++){
          const bit=document.createElement("i");
          bit.style.setProperty("--angle",index*36+"deg");
          bit.style.setProperty("--lag",((index*31)%110)+"ms");
          stars.append(bit);
        }
        $("result").after(stars);
      }
      $("range").tabIndex=-1;
      $("hint").textContent="";
      $("action").innerHTML='<div class="gt-wait">'+(lastLock?icon("check")+"Locked in":icon("target")+"Estimates are in")+'</div>';
      if(revealed()){
        const self=bySeat(e.grades,room.me);
        const feedback=self?detail(self):"Watching";
        const scoreText=self?.estimate!=null?"+"+num(self.points)+" pts":"";
        const reaction=room.solo?num(e.standings[0].score)+" / 5,000 points":window.EstimateReveal.outcome(e.grades,e.standings,room.me,name,q.unit);
        $("action").innerHTML='<button id="gt-breakdown">'+icon("info")+'<span><b>'+escape(feedback)+'<span class="gt-scoretext">'+(scoreText?" · "+scoreText:"")+'</span></b><small>'+escape(reaction)+'</small></span></button>'+
          (reviewControls()?(replay?'<button id="gt-replay" aria-label="Replay reveal">'+icon("replay")+'</button>':"")+
            (advance?'<button class="gt-primary" id="gt-next">'+(room.number===5?"Results":"Next")+' '+icon("next")+'</button>':""):
            '<span class="gt-next-in" role="timer">'+(room.number===5?"Results":"Next")+' in <b id="gt-remaining"></b></span>');
        $("breakdown").onclick=()=>inspect(room.me);
        if($("replay"))$("replay").onclick=replay;
        if($("next"))$("next").onclick=advance;
        const rank=bySeat(e.standings,room.me);
        const summary=!room.solo&&rank&&room.number>1?" Rank "+rank.rank+". "+num(rank.score)+" total.":"";
        say("The answer is "+format(q,e.answer)+". "+feedback+" "+scoreText+". "+reaction+summary);
      }else{
        const others=e.guesses.length>4?e.guesses.filter(g=>mine(g.seat)):e.guesses;
        say((lastLock?"Locked in. ":"")+"Estimates are in. "+others.map(g=>(mine(g.seat)?"You":name(g.seat))+" "+format(q,g.estimate)).join(", ")+
          (e.guesses.length>4?". Inspect all "+e.guesses.length+" players in standings.":""));
      }
      drawPins(true);
      if(dialog.open)inspect(selected);
    }
    function sourceNote(row,id="gt-reveal-source"){
      let link="";
      if(/^https:\/\//i.test(row.source?.url)){
        try{
          const url=new URL(row.source.url);
          if(url.protocol==="https:"&&!url.username&&!url.password){
            link='<a class="gt-source" id="'+escape(id)+'" href="'+escape(url.href)+'" rel="noopener noreferrer" target="_blank">'+
              escape(row.source.title||url.hostname)+' ↗</a>';
          }
        }catch{/* Keep the explanation even if an old source is malformed. */}
      }
      return (row.explanation?'<p>'+escape(row.explanation)+'</p>':"")+link;
    }
    function review(){
      const rows=room.estimation.review;
      if(!me()?.playing||!rows?.length)return "";
      const metric=(label,value)=>'<div><dt>'+label+'</dt><dd>'+escape(value)+'</dd></div>';
      return '<section class="gt-review"><h2 id="gt-review">Review your estimates</h2>'+rows.map(r=>{
        const delta=Number(r.delta??(r.estimate-r.answer));
        const gap=r.estimate==null?"—":delta===0?"Exact!":format(r,Math.abs(delta),true)+(delta>0?" over":" under");
        return '<details><summary id="gt-round-'+escape(r.number)+'"><span>'+escape(r.number)+'. '+escape(r.prompt)+'</span>'+
          '<b>+'+num(r.points)+' pts</b>'+icon("next")+'</summary><div class="gt-detail"><dl>'+
          metric("Your estimate",format(r,r.estimate))+metric("Answer",format(r,r.answer))+metric("Difference",gap)+
          '</dl>'+sourceNote(r,"gt-source-"+r.number)+'</div></details>';
      }).join("")+'</section>';
    }
    function rematch(){
      const {total,ready,mine:voted}=room.rematch;
      const waiting=total<2;
      const action=voted?"Cancel rematch":waiting?"Waiting for a player":"Play again";
      return '<div class="gt-rematch">'+(me()?.playing?
        '<button id="gt-again" class="gt-primary"'+(waiting&&!voted?' disabled':'')+'>'+action+
        (waiting?"":" · "+ready+"/"+total)+'</button>':"Watching")+
        (room.host===room.me?'<button id="gt-back">Back to lobby</button>':"")+
        (waiting?'<p>A rematch needs at least two connected players. '+
          (room.host===room.me?'Wait for someone to rejoin or go back to the lobby.':'The lobby will reopen if nobody rejoins.')+'</p>':"")+'</div>';
    }
    function soloFinal(){
      const e=room.estimation,score=e.standings[0].score,stats=e.personal;
      const title=!me()?.playing?name(e.standings[0].seat)+" finished":
        score===5000?"Perfect game!":!stats?"Solo complete":stats.previous==null?"First solo score":
        score>stats.previous?"New personal best!":score===stats.previous?"Personal best matched":"Solo complete";
      const locked=e.review.filter(r=>r.estimate!=null).length;
      const metric=(label,value)=>'<div><b>'+escape(value)+'</b><small>'+label+'</small></div>';
      root.innerHTML='<section class="gt-final gt-solo"><div class="gt-champ"><span class="gt-mode-art" aria-hidden="true"></span>'+
        '<div class="gt-overline">Give or Take · Solo</div><h1>'+escape(title)+'</h1><b>'+num(score)+' / 5,000 pts</b></div>'+
        '<div class="gt-rematch">'+(me()?.playing?'<button id="gt-again" class="gt-primary">Play again</button>':'')+
        (room.host===room.me?'<button id="gt-back">Back to lobby</button>':'')+'</div>'+
        (stats?'<div class="gt-record">'+metric("Personal best",num(stats.best))+metric("Average",num(stats.average))+metric("Locked in",locked+" / 5")+'</div>':'')+
        review()+'</section>';
      if($("again"))$("again").onclick=()=>send({p_action:"v2:again",p_step:room.step});
      if($("back"))$("back").onclick=()=>send({p_action:"v2:back",p_step:room.step});
      say(title+". "+num(score)+" out of 5,000.");
    }
    function final(previous){
      // Keep the reader's place through rematch votes and changes of host.
      const same=previous?.phase==="estimate_final"&&previous.me===room.me&&
        previous.estimation.run_id===room.estimation.run_id;
      const focus=same&&root.contains(document.activeElement)?document.activeElement:null;
      const open=same?[...root.querySelectorAll(".gt-review details[open] summary")].map(row=>row.id):[];
      const scroller=root.closest("#numeric");
      const top=scroller?.scrollTop;
      drawFinal();
      for(const id of open)root.querySelector("#"+id)?.parentElement.setAttribute("open","");
      if(focus){
        const target=document.getElementById(focus.id);
        (target&&!target.disabled?target:root).focus({preventScroll:true});
      }
      if(same&&scroller)scroller.scrollTop=top;
    }
    function drawFinal(){
      if(room.solo)return soloFinal();
      const e=room.estimation;
      const heading=!e.winners.length?"It’s a draw!":e.winners.length>1?"Shared victory!":mine(e.winners[0])?"You win!":name(e.winners[0])+" wins!";
      const winners=e.winners.map(name).join(" & ");
      const awardLabels={closest_calls:"Closest calls",bullseyes:"Bullseyes"};
      root.innerHTML='<section class="gt-final"><div class="gt-champ">'+icon("crown")+'<div class="gt-overline">Give or Take · Final scores</div><h1>'+escape(heading)+'</h1><b>'+
      (e.winners.length>1?escape(winners)+" · ":"")+num(e.standings[0].score)+' / 5,000 pts</b></div>'+
      rematch()+'<div class="gt-end-grid"><div><h2>Leaderboard</h2>'+
      e.standings.map(s=>'<div class="gt-line'+(mine(s.seat)?" is-player":"")+'" style="--c:'+palette(s.seat)+'"><b>#'+s.rank+'</b>'+avatar(s.seat)+'<b>'+escape(name(s.seat))+(mine(s.seat)?" (you)":"")+'</b><b>'+num(s.score)+'</b></div>').join("")+
      '</div><div><h2>Awards</h2>'+e.awards.map(a=>'<div class="gt-award">'+icon(a.id==="closest_calls"?"target":"crown")+'<span><small>'+escape(awardLabels[a.id])+' · '+a.count+'</small><b>'+escape(a.seats.map(name).join(" & "))+'</b></span></div>').join("")+
      (!e.awards.length?"No awards this time":"")+'</div></div>'+
      (e.session.length?'<p>Session wins · '+e.session.map(s=>escape(name(s.seat))+" "+s.wins).join(" · ")+'</p>':"")+
      review()+'</section>';
      if($("again"))$("again").onclick=()=>send({p_action:room.rematch.mine?"v2:withdraw":"v2:again",p_step:room.step});
      if($("back"))$("back").onclick=()=>send({p_action:"v2:back",p_step:room.step});
      say(heading+" "+(room.rematch.total<2?"A rematch needs at least two players.":room.rematch.ready+" ready"));
    }
    function render(data,style="bounce",landing="spotlight",deadline,directReveal=false){
      if(root.dataset.landing!==landing)root.dataset.landing=landing==="snap"?"snap":"spotlight";
      const e=data.estimation, previous=room;
      const changed=previous?.step!==data.step||previous?.phase!==data.phase;
      const reset=token!==e.round_token||previous?.me!==data.me||previous?.estimation.run_id!==e.run_id;
      // A final submission can skip waiting altogether. Keep confirmation inside the public guesses phase.
      const lastLock=!reset&&active()&&data.phase==="estimate_guesses"&&
        (pending||waitingUI.justConfirmed())&&e.guesses.some(g=>g.seat===data.me&&g.estimate!=null);
      if(changed||reset)cancelDrag();
      if(changed||(reset&&room.phase!=="estimate_final")){entry?.dismiss();focusStage();if(dialog.open)dialog.close();}
      if(changed||reset)waitingUI.reset();
      setting=style;
      room=data;
      if(changed)watchViewport(active());
      lastClock=null;
      until=Number.isFinite(deadline)?deadline:performance.now()+Date.parse(room.deadline)-Date.parse(room.server_now);
      animationReady=Date.parse(room.server_now)-Date.parse(e.phase_started_at)<450;
      if(root.dataset.phase!==room.phase)root.dataset.phase=room.phase;
      if(changed||reset){
        if(!revealed()){
          earlier.clear();
          for(const s of e.standings)earlier.set(s.seat,s.score);
        }
        // A late join to a result sees settled values, never invented previous scores.
        // A Daily goes straight from a visible question to its confirmed result.
        const transition=!reset&&(previous?.phase==="estimate_guesses"||
          (directReveal&&previous?.phase==="estimate_question"));
        root.classList.toggle("gt-motion",animationReady&&motion()&&(!revealed()||transition));
      }
      if(!revealed())root.classList.remove("gt-perfect");
      if(room.phase==="estimate_final"){observer.disconnect();token=null;final(previous);return;}
      if(reset||!$("rail")){
        observer.disconnect();entry?.destroy();
        token=e.round_token;q=e.question;axis=scale(q);tick=q.start_tick;
        selected=null;pending=false;uncertain=false;
        mount();observer.observe($("pins"));
      }
      if(active()){
        const update=changed||reset||previous?.estimation.mine!==e.mine||previous?.estimation.can_lock!==e.can_lock||uncertain;
        const ack=pending&&!changed&&!reset&&e.mine!=null;
        if(e.mine!=null||uncertain){pending=false;uncertain=false;}
        if(update)controls(ack);
      }else if(changed||reset){
        root.classList.remove("watching");
        reveal(lastLock&&animationReady);
      }
      standings();clock();
    }
    function clear(){
      cancelDrag();
      waitingUI.reset();
      watchViewport(false);
      entry?.destroy();entry=null;
      observer.disconnect();dialog.close();dialog.replaceChildren();root.replaceChildren();
      room=null;token=null;selected=null;announce.textContent="";
    }
    function switchEntry(mode){
      entry?.switchTo(mode);
      if(active()){
        waitingUI.controls({pending,uncertain,locked:room.estimation.mine!=null,ack:false});
        standings();
      }
    }
    return {render,clock,clear,switchEntry};
  }
  window.addEstimateVote=addEstimateVote;
  window.EstimateStage={create,scale,icon,format};
})();
