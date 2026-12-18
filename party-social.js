(() => {
  "use strict";

  window.createPartySocial = function ({el, name}) {
    function action(text,handler,style="party-subtle") {
      const b=el("button",style,text);
      b.type="button";
      b.addEventListener("click",handler);
      return b;
    }

    function controls(p,submit,challenge) {
      const box=el("div","ps-controls");
      box.setAttribute("role","group");
      box.setAttribute("aria-label",name(p));
      if (p.friend==="incoming") {
        box.append(action("Accept",()=>submit("accept")),action("Decline",()=>submit("decline")));
      } else if (p.friend==="none") {
        box.append(action("Add friend",()=>submit("add")));
      } else {
        box.append(el("small","",p.friend==="friends"?"Friends":"Request sent"));
      }
      box.append(action("Challenge",challenge,"ps-challenge"));
      return box;
    }

    function invitation(invite,join) {
      const box=el("div","ps-invite");
      box.append(el("strong","",invite.name+" invited you to a "+invite.seconds+"s live duel"),
        action("Join duel",join));
      return box;
    }

    function open(stage,p,close,submit) {
      const panel=el("section","ps-panel");
      const header=el("div","pr-meta");
      header.append(el("span","pr-kicker","ONE ON ONE"),action("← Lobby",close));
      const title=el("h2","","Challenge "+name(p));
      title.tabIndex=-1;
      const form=el("form","ps-form");
      function field(label,options,selected) {
        const wrapper=el("label","",label);
        const select=el("select");
        for (const [value,caption] of options) {
          const option=el("option","",caption);
          option.value=value;
          option.selected=value===selected;
          select.append(option);
        }
        wrapper.append(select);
        form.append(wrapper);
        return select;
      }
      const mode=field("Format",[["live","Live duel"],["turn_based","Take turns"]],"live");
      const duration=field("Time",[["30","30 seconds"],["60","60 seconds"],["90","90 seconds"]],"60");
      const categories=[...document.querySelectorAll("#duelCategorySelect option")].map(o=>[o.value,o.textContent]);
      const category=field("Category",categories.length?categories:[["mixed","Mixed"]],"mixed");
      const hint=el("p");
      const start=el("button","pr-primary");
      start.type="submit";
      function explain() {
        const live=mode.value==="live";
        start.textContent=live?"Leave lobby and invite":"Leave lobby and play";
        hint.textContent=live?"You’ll wait in a private duel room until they join.":
          "You play first. They have 72 hours to take their turn after you finish.";
      }
      mode.addEventListener("change",explain);
      explain();
      form.append(hint,start);
      form.addEventListener("submit",event=>{
        event.preventDefault();
        submit(mode.value,{p_duration:Number(duration.value),p_category:category.value});
      });
      panel.append(header,title,form);
      stage.replaceChildren(panel);
      stage.closest("dialog").scrollTop=0;
      title.focus({preventScroll:true});
    }
    return {controls,invitation,open};
  };
})();
