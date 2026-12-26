(() => {
  "use strict";
  // All decisions, prizes and clocks come from the shared party operation.
  window.createClimbPanel = ({el,button,labels,name,player}) => {
    const format = n => n.toLocaleString("en-GB");
    const lifelines = {
      fifty: ["50/50", "Remove one wrong answer, leaving two options."],
      chance: ["Second Chance", "Get 30 more seconds to try again after a miss on this question."],
      swap: ["Swap Question", "Get a fresh question at the same difficulty with a new 45-second timer."]
    };
    function ladder(container,d) {
      const c=d.climb;
      const list=el("ol","cl-ladder");
      list.reversed=true;
      list.start=c.ladder.length;
      for (let n=c.ladder.length;n>0;n--) {
        const value=c.ladder[n-1], safe=c.checkpoints.includes(n);
        const active=n===d.number && d.phase!=="final";
        const done=value<=c.points;
        const row=el("li",(active?"current ":"")+(done?"reached ":"")+(safe?"safe":""));
        if (active) row.setAttribute("aria-current","step");
        row.append(el("span","",n),el("small","",safe?"Checkpoint":n===12?"Summit":""),
          el("b","",format(value)),el("span","",done?"✓":active?"◆":""));
        list.append(row);
      }
      container.replaceChildren(list);
    }
    function render(s,body) {
      const d=s.data, c=d.climb, q=d.question, me=player(d,d.me);
      const captain=d.me===d.picker, reveal=d.phase==="reveal";
      const solo=d.solo, self=solo && me.playing;
      const captainName=d.picker ? name(player(d,d.picker)) : "A teammate";
      const points=format(c.points);
      const note=(message,style="")=>{
        const p=el("p",style,message);
        p.setAttribute("role","status");
        body.append(p);
      };
      if (d.phase==="final") {
        const summit=c.result==="summit", bank=c.result==="bank";
        body.append(el("div","cl-summit"),el("h2","",summit?(solo && !self?"Summit reached!":"You reached the summit!"):bank?"Points banked!":"Climb complete"),
          el("div","cl-score",points+" points"));
        if (solo) note(summit ? "All 12 steps cleared." : bank ?
          "Prize banked after step "+(d.number-1)+" of 12." :
          (c.result==="timeout"?"Time ran out":"Incorrect answer")+" on step "+d.number+" of 12. "+
          (c.safe?"Checkpoint secured · "+format(c.safe)+" points.":"No checkpoint reached."));
        else note(summit ? "All 12 questions cleared together." : bank ?
          "Your team banked its winnings after question "+(d.number-1)+"." :
          (c.result==="timeout"?"Time ran out":"The team missed")+" on question "+d.number+". "+
          (c.safe?"You kept your checkpoint points.":"You hadn’t reached a checkpoint yet."));
        return;
      }
      const strip=el("div","cl-strip");
      const preview=me.playing && d.coin_preview;
      const showCoins=preview && [preview.target,preview.bank,preview.safe].every(n=>Number.isSafeInteger(n) && n>=0);
      for (const [label,value,key] of [["Playing for",c.target,"target"],[solo?"Prize":"Team",c.points,"bank"],["Safe",c.safe,"safe"]]) {
        const score=el("div");
        score.append(el("small","",label),el("strong","",format(value)));
        if (showCoins) score.append(el("span","cl-coins",format(preview[key])+" coins"));
        strip.append(score);
      }
      body.append(strip);
      const role=solo ? "Step "+d.number+" of 12" : captain?"You’re captain":captainName+" is captain";
      body.append(el("div","pr-topic",d.category+" · "+role));
      body.append(el("h2","",q.prompt));
      const options=el("div","pr-options");
      q.options.forEach((answer,i)=>{
        const out=c.removed.includes(i);
        const right=reveal && answer===q.answer;
        const selected=i===(reveal?c.chosen:d.mine);
        const state=right?"right":out?"removed":selected?(reveal?"wrong":"selected"):"";
        const b=button("","suggest","pr-option "+state,i);
        b.disabled=out || reveal || !!s.confirm || !me.playing;
        b.setAttribute("aria-pressed",String(selected));
        b.append(el("span","pr-key",out?"–":right?"✓":labels[i]),el("span","",answer));
        const votes=d.players.filter(p=>p.playing && p.online && c.suggestions[p.seat]===i).length;
        if (reveal && selected) b.append(el("small","",solo?(self?"Your pick":"Pick"):"Team"));
        else if (!solo && !reveal && votes) b.append(el("small","cl-tally",votes+(votes===1?" pick":" picks")));
        options.append(b);
      });
      body.append(options);
      if (reveal) {
        const hit=c.result==="hit" || c.result==="summit";
        note(hit ? (c.checkpoints.includes(d.number) ? "Checkpoint secured! " : "Correct! ")+points+" points" :
          (c.result==="timeout"?"Time’s up. ":"Incorrect. ")+points+" points kept",hit?"pr-mint":"pr-red");
        return;
      }
      if (s.confirm) {
        const banking=s.confirm==="bank";
        const [title,description]=banking ? ["Bank "+points,(solo?"End your run":"End the game for everyone")+" and keep "+points+" points."] : lifelines[s.confirm];
        const payout=banking && showCoins ? " "+(solo ? "You earn " : "Each eligible player earns ")+format(preview.bank)+" Rush Coins." : "";
        note(description+payout);
        const bar=el("div","pr-actions");
        bar.append(button(banking?title:"Use "+title,"confirm","pr-primary"),button("Cancel","cancel"));
        body.append(bar);
        return;
      }
      if (c.missed!=null) note("Second Chance · "+(c.missed<0?"Time ran out.":"That was a miss.")+" Try again.","pr-mint");
      else if (c.chance) note("Second Chance is active for this question.","pr-mint");
      else if (c.swapped) note("Question swapped · Same prize, fresh timer.","pr-mint");
      if (captain) {
        const decide=el("div","pr-actions");
        const lock=button(d.mine==null?"Choose an answer":"Lock in "+labels[d.mine],"lock","pr-primary",d.mine);
        lock.disabled=d.mine==null;
        decide.append(lock);
        if (c.points>0) decide.append(button("Bank "+points,"bank"));
        body.append(decide);
      } else note(!me.playing ? "Watching · You can play next game." :
        d.mine==null?"Suggest an answer. The captain makes the final call.":"You suggested "+labels[d.mine]+". You can change your pick.");
      const tools=el("div","cl-lifelines");
      if (!captain && !solo) tools.append(el("small","cl-captain-only","Lifelines · Captain only"));
      for (const [key,[label,info]] of Object.entries(lifelines)) {
        const used=c.used.includes(key);
        const b=button(label,key,"party-subtle");
        b.disabled=!captain || used || (key==="fifty" && c.removed.length>0);
        if (used) b.classList.add("spent");
        b.title=used?"Already used":!captain?(solo?"Watching":"Captain only"):info;
        tools.append(b);
      }
      body.append(tools);
      if (showCoins && !preview.eligible && !solo) {
        body.append(el("small","cl-coin-hint",preview.left ?
          "You left this run early. You can earn again next game." :
          "Suggest an answer or take a captain action to earn coins. Voice chat alone doesn’t count."));
      }
    }
    return { ladder,render,lifelineCount:Object.keys(lifelines).length,
      needsConfirmation:kind=>kind==="bank" || Object.hasOwn(lifelines,kind) };
  };
})();
