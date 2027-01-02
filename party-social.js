(() => {
  "use strict";

  window.createPartySocial = function ({el, name, list, dialog}) {
    const panel = list.parentElement;
    const grid = panel.parentElement;
    const header = panel.querySelector("header");
    const details = panel.querySelector("#partyDetails");
    const invite = panel.querySelector("#partyInvite");

    // Keep one list, one set of friendship controls and one Discord invite.
    // The same aside goes back beside the stage for play and wide screens.
    function place(mobile) {
      panel.classList.toggle("pr-compact", mobile);
      details.hidden = !mobile;
      if (mobile) {
        const actions = dialog.querySelector(".pr-lobby .pr-actions");
        if (dialog.classList.contains("party-page")) (dialog.querySelector(".pr-lobby .pr-ranked-note") || actions).after(panel);
        else actions.before(panel);
        if (invite.parentElement !== header) header.append(invite);
      } else {
        if (panel.parentElement !== grid) grid.append(panel);
        if (invite.parentElement !== panel) panel.append(invite);
      }
      const label = mobile ? "+ Invite" : "+ Invite friends";
      if (invite.textContent !== label) invite.textContent = label;
    }

    function expand(open, row) {
      details.setAttribute("aria-expanded", String(open));
      panel.classList.toggle("pr-expanded", open);
      details.textContent = open ? "Show less" : panel.dataset.viewLabel || "View party";
      details.setAttribute("aria-label",details.textContent + (details.title ? ", "+details.title : ""));
      if (row) {
        row.tabIndex = -1;
        row.focus({preventScroll:true});
        row.scrollIntoView?.({block:"nearest"});
      }
    }

    function collapse() {
      if (details.hidden || !panel.classList.contains("pr-expanded")) return false;
      expand(false);
      details.focus();
      return true;
    }
    function toggle() {
      expand(!panel.classList.contains("pr-expanded"));
    }
    function reset() {
      place(false);
      panel.style.removeProperty("--pr-seats");
      delete panel.dataset.viewLabel;
      details.classList.remove("has-request");
      details.removeAttribute("title");
      expand(false);
    }

    function preview(data, items) {
      const players = data.players;
      const ready = players.filter(p=>p.ready);
      const picker = data.mode !== "climb" && ready.length > 1 ? data.next_picker : null;
      // Retain seat order, but never cut off the viewer, the host or the first picker.
      const priority = [data.me, data.host, picker].filter(seat=>players.some(p=>p.seat===seat));
      const seats = [...new Set([...priority, ...ready.map(p=>p.seat), ...players.map(p=>p.seat)])].slice(0,4);
      const extra = players.length - seats.length;
      panel.dataset.viewLabel = "View party" + (extra ? " +" + extra : "");
      panel.style.setProperty("--pr-seats", seats.length);
      details.classList.toggle("has-request", players.some(p=>p.friend==="incoming"));
      details.title = details.classList.contains("has-request") ? "Pending friend request" : "";
      expand(panel.classList.contains("pr-expanded"));
      players.forEach((p, i) => {
        const item = items[i];
        const host = p.seat === data.host, first = p.seat === picker;
        const role = !p.online ? "Away" : !p.ready ? "Watching" :
          host ? "Host" : first ? "Picks first" : "Ready";
        if (first) item.querySelector(".pr-row-copy").append(el("small","pr-first","Picks first"));
        if (!seats.includes(p.seat)) return;
        item.classList.add("pr-preview");
        const tag = el("span","pr-role",role);
        if (host) tag.classList.add("pr-host");
        if (first && host) tag.append(el("span","","Picks first"));
        const show = action("",()=>expand(true,item),"pr-inspect");
        show.setAttribute("aria-controls","partyPlayers");
        show.setAttribute("aria-label",[name(p),p.seat===data.me && "you",host && "host",
          first && "picks first",!p.online ? "reconnecting" : p.ready ? "ready" : "watching","View party"].filter(Boolean).join(", "));
        item.append(tag,show);
      });
    }
    function action(text,handler,style="party-subtle") {
      const b=el("button",style,text);
      b.type="button";
      b.addEventListener("click",handler);
      return b;
    }

    function dismiss(restoreFocus=false) {
      const toggle=list.querySelector('.ps-toggle[aria-expanded="true"]');
      if (!toggle) return false;
      toggle.setAttribute("aria-expanded","false");
      toggle.nextElementSibling.hidden=true;
      if (restoreFocus) toggle.focus({preventScroll:true});
      return true;
    }
    dialog.addEventListener("click",e=>{
      if (!e.target.closest(".ps-toggle, .ps-controls")) dismiss();
    });
    dialog.addEventListener("focusin",e=>{
      if (!e.target.closest('.ps-toggle[aria-expanded="true"], .ps-controls')) dismiss();
    });

    function controls(p,submit,challenge) {
      const box=el("div","ps-controls");
      box.id="ps-actions-"+p.seat;
      box.hidden=true;
      box.setAttribute("role","group");
      box.setAttribute("aria-label",name(p));
      const toggle=action("•••",()=>{
        const open=box.hidden;
        dismiss();
        if (!open) return;
        box.hidden=false;
        toggle.setAttribute("aria-expanded","true");
        box.scrollIntoView?.({block:"nearest"});
      },"ps-toggle");
      toggle.title="Actions for "+name(p)+(p.friend==="incoming"?" · Friend request":"");
      toggle.setAttribute("aria-label",toggle.title);
      toggle.setAttribute("aria-expanded","false");
      toggle.setAttribute("aria-controls",box.id);
      if (p.friend==="incoming") toggle.classList.add("ps-incoming");
      box.addEventListener("click",e=>{
        if (e.target.closest("button")) dismiss(true);
      },true);
      if (p.friend==="incoming") {
        box.append(action("Accept",()=>submit("accept")),action("Decline",()=>submit("decline")));
      } else if (p.friend==="none") {
        box.append(action("Add friend",()=>submit("add")));
      } else {
        box.append(el("small","",p.friend==="friends"?"Friends":"Request sent"));
      }
      box.append(action("Challenge",challenge,"ps-challenge"));
      return [toggle,box];
    }

    // A presence update can replace every row while using the keyboard.
    function replaceRows(items) {
      const expanded=list.querySelector('.ps-toggle[aria-expanded="true"]')?.closest("li");
      const active=document.activeElement;
      const focused=active?.closest("#partyPlayers li");
      const index=focused ? [...focused.querySelectorAll("button")].indexOf(active) : -1;
      list.replaceChildren(...items);
      const find=row=>items.find(item=>item.dataset.seat===row.dataset.seat);
      if (expanded) {
        const toggle=find(expanded)?.querySelector(".ps-toggle");
        if (toggle && toggle.isConnected) {
          toggle.setAttribute("aria-expanded","true");
          toggle.nextElementSibling.hidden=false;
        }
      }
      if (focused && panel.classList.contains("pr-compact") && !panel.classList.contains("pr-expanded")) {
        (find(focused)?.querySelector(".pr-inspect") || details).focus({preventScroll:true});
      } else if (focused && index>=0) {
        const buttons=find(focused)?.querySelectorAll("button:not(.pr-inspect)");
        const next=buttons?.[index];
        (next?.textContent===active.textContent ? next : buttons?.[0] || details)?.focus({preventScroll:true});
      } else if (focused && !details.hidden) {
        const target=find(focused) || details;
        if (target!==details) target.tabIndex=-1;
        target.focus({preventScroll:true});
      }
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
    return {controls,invitation,open,dismiss,replaceRows,place,preview,reset,collapse,toggle};
  };
})();
