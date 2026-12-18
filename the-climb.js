(() => {
  "use strict";
  // All decisions, prizes and clocks come from the shared party operation.
  window.createClimbPanel = ({el,button,labels,name,player}) => {
    const format = n => n.toLocaleString("en-GB");
    const lifelines = {
      fifty: ["50/50", "Remove one wrong answer, leaving two options."],
      ask: ["Ask the Server", "Pause the question for a 12-second anonymous vote. Teammates and spectators in this Activity can vote."],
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
      const captain=d.me===d.picker, poll=d.phase==="poll", reveal=d.phase==="reveal";
      const captainName=d.picker ? name(player(d,d.picker)) : "A teammate";
      const points=format(c.points);
      const note=(message,style="")=>{
        const p=el("p",style,message);
        p.setAttribute("role","status");
        body.append(p);
      };
      if (d.phase==="final") {
        const summit=c.result==="summit", bank=c.result==="bank";
        body.append(el("div","cl-summit"),el("h2","",summit?"You reached the summit!":bank?"Points banked!":"Climb complete"),
          el("div","cl-score",points+" points"));
        note(summit ? "All 12 questions cleared together." : bank ?
          "Your team banked its winnings after question "+(d.number-1)+"." :
          (c.result==="timeout"?"Time ran out":"The team missed")+" on question "+d.number+". "+
          (c.safe?"You kept your checkpoint points.":"You hadn’t reached a checkpoint yet."));
        if (d.host===d.me) body.append(button("Back to lobby","back","pr-primary"));
        else note("Returning to the lobby together.");
        return;
      }
      const strip=el("div","cl-strip");
      for (const [label,value] of [["Playing for",c.target],["Team",c.points],["Safe",c.safe]]) {
        const score=el("div");
        score.append(el("small","",label),el("strong","",format(value)));
        strip.append(score);
      }
      body.append(strip);
      const role=captain?"You’re captain":captainName+" is captain";
      body.append(el("div","pr-topic",poll?"Ask the Server · Anonymous vote":d.category+" · "+role));
      body.append(el("h2","",q.prompt));
      const options=el("div","pr-options");
      const tally=c.poll?.reduce((t,x)=>t+x,0);
      q.options.forEach((answer,i)=>{
        const out=c.removed.includes(i);
        const right=reveal && answer===q.answer;
        const selected=i===(poll?c.voted:reveal?c.chosen:d.mine);
        const state=right?"right":out?"removed":selected?(reveal?"wrong":"selected"):"";
        const b=button("",poll?"poll":"suggest","pr-option "+state,i);
        b.disabled=out || reveal || !!s.confirm || (poll ? captain || c.voted!=null : !me.playing);
        b.setAttribute("aria-pressed",String(selected));
        b.append(el("span","pr-key",out?"–":right?"✓":labels[i]),el("span","",answer));
        const votes=Object.values(c.suggestions).filter(v=>v===i).length;
        if (reveal && selected) b.append(el("small","","Team"));
        else if (poll && selected) b.append(el("small","","You"));
        else if (!poll && !reveal && votes) b.append(el("small","cl-tally",votes+(votes===1?" pick":" picks")));
        options.append(b);
      });
      body.append(options);
      if (poll) {
        note((captain?"Waiting for the party":c.voted!=null?"Vote recorded":"Vote for an answer")+
          " · "+c.ballots+(c.ballots===1?" vote":" votes")+" · Question paused");
        return;
      }
      if (reveal) {
        const hit=c.result==="hit" || c.result==="summit";
        note(hit ? (c.checkpoints.includes(d.number) ? "Checkpoint secured! " : "Correct! ")+points+" points" :
          (c.result==="timeout"?"Time’s up. ":"Incorrect. ")+points+" points kept",hit?"pr-mint":"pr-red");
        return;
      }
      if (s.confirm) {
        const banking=s.confirm==="bank";
        const [title,description]=banking ? ["Bank "+points,"End the game for everyone and keep "+points+" points."] : lifelines[s.confirm];
        note(description);
        const bar=el("div","pr-actions");
        bar.append(button(banking?title:"Use "+title,"confirm","pr-primary"),button("Cancel","cancel"));
        body.append(bar);
        return;
      }
      if (c.poll) note(tally ? "Server vote · "+c.poll.map((n,i)=>labels[i]+" "+Math.round(n*100/tally)+"%").join(" · ") :
        "No votes came in during the poll.","pr-mint");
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
      } else note(!me.playing ? "Watching · You can vote during Ask the Server." :
        d.mine==null?"Suggest an answer. The captain makes the final call.":"You suggested "+labels[d.mine]+". You can change your pick.");
      const tools=el("div","cl-lifelines");
      for (const [key,[label,info]] of Object.entries(lifelines)) {
        const used=c.used.includes(key);
        const b=button(label,key,"party-subtle");
        b.disabled=!captain || used || (key==="fifty" && c.removed.length>0);
        if (used) b.classList.add("spent");
        b.title=used?"Already used":info;
        tools.append(b);
      }
      body.append(tools);
    }
    return { ladder,render,needsConfirmation:kind=>kind==="bank" || Object.hasOwn(lifelines,kind) };
  };
})();
