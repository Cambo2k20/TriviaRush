(() => {
  "use strict";
  const dates = new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",timeZone:"UTC"});
  const number = n => n.toLocaleString("en-GB");
  const points = n => number(n)+" pts";
  const finish = game => ({
    bank:"Banked", summit:"Summit", miss:"Missed Q"+(game.cleared+1), timeout:"Timed out on Q"+(game.cleared+1)
  })[game.outcome];
  const names = (all,total=all.length) => all.slice(0,3).join(", ")+(total>3?" +"+(total-3):"");

  window.createPartyCompetition = function ({el,button,seconds,soloStats}) {
    function trophy() {
      const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("viewBox","0 0 24 24");
      svg.setAttribute("aria-hidden","true");
      const path = document.createElementNS(svg.namespaceURI,"path");
      path.setAttribute("d","M6 3h12v5c0 5-3 8-6 8s-6-3-6-8z M6 5H2q0 7 6 7 M18 5h4q0 7-6 7 M12 16v5 M8 21h8");
      svg.append(path);
      return svg;
    }
    function updateEntry(root,last) {
      const text = root.querySelector(".pc-last");
      if (!text) return;
      if (!last) {
        text.textContent = "Weekly table, records and your stats";
        return;
      }
      text.replaceChildren(el("span","pc-winners",(last.names.length>1?"Last winners · ":"Last winner · ")+names(last.names)),
        el("span","pc-points"," · "+points(last.score)));
    }
    function entry(last) {
      const b = button("","competition","pc-entry");
      const copy = el("span");
      copy.append(el("strong","","Server standings"),el("small","pc-last"));
      b.append(trophy(),copy,el("span","ph-arrow","›"));
      updateEntry(b,last);
      return b;
    }

    function metric(label,value,detail,theme="") {
      const box = el("div","pc-metric "+theme);
      box.append(el("span","",label),el("strong","",value));
      if (detail) box.append(el("small","",detail));
      return box;
    }
    // The summary is independent of the current five-game history page.
    function summary({active,load}) {
      const strip = el("div","pc-grid pc-summary");
      strip.hidden=true;
      load().then(({me})=>{
        if (!active() || !strip.isConnected || !(me.games || me.climbs)) return;
        strip.append(metric("Rush wins this week",number(me.weekly_wins)),
          metric("Your best Climb",me.climb?points(me.climb.points):"—",me.climb&&finish(me.climb),"coop"));
        strip.hidden=false;
      }).catch(()=>{}); // A failed summary must never hide a saved game.
      return strip;
    }
    function heading(title,detail) {
      const row = el("div","pc-heading");
      row.append(el("h3","",title),el("span","",detail));
      return row;
    }
    function empty(label,note) {
      const box=el("div","ph-empty");
      box.append(el("strong","",label),el("p","",note));
      return box;
    }
    function weekly(body,data) {
      const start=dates.format(new Date(data.week_start));
      const end=dates.format(new Date(Date.parse(data.week_end)-1));
      body.append(heading("Party Rush",start+" – "+end+" UTC"));
      if (data.weekly.length) {
        const table=el("table","pc-table");
        table.setAttribute("aria-label","Weekly Party Rush standings");
        const labels=table.createTHead().insertRow();
        for (const label of ["Rank","Player","Wins","Diff","Pts/Q"]) {
          const th=el("th","",label);
          th.scope="col";
          labels.append(th);
        }
        const rows=table.createTBody();
        for (const p of data.weekly) {
          const row=rows.insertRow();
          if (p.you) row.className="pc-you";
          const rank=el("td","","#"+p.rank);
          if (p.rank===1 && p.wins) rank.className="pc-first";
          const alias=el("th","",p.name+(p.you?" (you)":""));
          alias.scope="row";
          if (p.title) alias.append(el("small","pr-title",p.title));
          alias.append(el("small","",number(p.games)+(p.games===1?" game":" games")));
          const difference=p.diff==null?"—":(p.diff>0?"+":"")+number(p.diff);
          const average=p.average==null?"—":p.average.toFixed(2);
          row.append(rank,alias,el("td","pc-wins",number(p.wins)),el("td","",difference),el("td","",average));
        }
        body.append(table);
        if (data.weekly.length>=25) body.append(el("small","","Top 25 and your place"));
      } else {
        body.append(empty("A fresh week","Finish Party Rush to put your name on the board."));
      }
      body.append(el("p","","Most wins first. Ties go to round difference (wins minus losses), then points per question, including misses. Drawn rounds are neutral."),
        el("small","","Shared first earns one win each. A scoreless draw earns none."),
        el("small","","Resets every Monday at 00:00 UTC"));
    }
    function records(body,data) {
      body.append(heading("Server records","All time"));
      const r=data.records,c=data.climb;
      if (!r.score && !c) {
        body.append(empty("No records yet","Score in Party Rush or finish The Climb to set the first record."));
        return;
      }
      const grid=el("div","pc-grid");
      const record=(label,item,format)=>metric(label,item?format(item.value):"—",
        item?names(item.names,item.count):"Unclaimed");
      grid.append(record("Best round",r.round,points),record("Highest score",r.score,points),record("Longest streak",r.streak,n=>n+" in a row"),
        record("Quick Draw",r.fastest,seconds),
        metric("Best Climb",c?points(c.points):"—",c?finish(c)+" · "+c.cleared+"/12 cleared":"Unclaimed","coop"));
      body.append(grid,el("p","","Best round covers three questions. Highest score covers an entire match. Quick Draw tracks the fastest correct answer. The Climb uses the team’s final prize, then questions cleared."));
    }
    function personal(body,{me,solo_stats}) {
      if (solo_stats && soloStats) body.append(soloStats(solo_stats,!me.games && !me.climbs));
      body.append(heading("Your multiplayer stats","Only you"));
      if (!me.games && !me.climbs) {
        body.append(empty("No multiplayer games yet","Play Party Rush or The Climb with friends to start your multiplayer stats."));
        return;
      }
      const grid=el("div","pc-grid");
      const weekly=me.weekly_rank?"Rank #"+me.weekly_rank+" this week":"No rank this week";
      const climb=me.climb;
      const questions=me.questions??me.games*15;
      grid.append(metric("Party Rush wins",me.games?number(me.wins)+" of "+number(me.games):"—",weekly),
        metric("Best score",me.games?points(me.best):"—",me.games?"Best streak · "+me.streak:"No races yet"),
        metric("Correct answers",questions?Math.round(100*me.hits/questions)+"%":"—",
          number(me.hits)+" of "+number(questions)+" questions"),
        metric("Best Climb",climb?points(climb.points):"—",climb?finish(climb)+" · "+climb.cleared+"/12 cleared":"No Climbs yet","coop"));
      body.append(grid,el("p","","The Climb · "+number(me.climbs)+" played · "+number(me.summits)+(me.summits===1?" summit win":" summit wins")+" · "+number(me.banked)+" banked"),
        el("small","","Lifetime results from your own games in this server"));
    }

    function open({stage,active,close,load}) {
      const panel=el("section","pc-panel");
      const header=el("div","pr-meta");
      const back=el("button","party-subtle","← Lobby");
      back.type="button";
      back.addEventListener("click",close);
      header.append(el("span","pr-kicker","THIS SERVER"),back);
      const title=el("h2","","Server standings");
      title.tabIndex=-1;
      const nav=el("div","pc-nav");
      nav.setAttribute("role","group");
      nav.setAttribute("aria-label","Server standings");
      const body=el("div","pc-body");
      body.setAttribute("aria-live","polite");
      const views=[["This week",weekly],["Records",records],["My stats",personal]];
      let selected=0, data;
      function select(index) {
        selected=index;
        [...nav.children].forEach((b,i)=>b.setAttribute("aria-pressed",String(i===index)));
        if (!data) return;
        body.replaceChildren();
        views[index][1](body,data);
      }
      views.forEach(([label],i)=>{
        const b=el("button","",label);
        b.type="button";
        b.addEventListener("click",()=>select(i));
        nav.append(b);
      });
      panel.append(header,title,nav,body);
      stage.replaceChildren(panel);
      stage.closest("dialog").scrollTop=0;
      title.focus({preventScroll:true});
      select(0);
      async function fetchStats() {
        body.replaceChildren(el("p","","Loading standings…"));
        try {
          const result=await load();
          if (!active() || !panel.isConnected) return;
          data=result;
          select(selected);
        } catch (error) {
          if (!active() || !panel.isConnected) return;
          data=null;
          const retry=el("button","party-subtle","Try again");
          retry.type="button";
          retry.addEventListener("click",fetchStats);
          body.replaceChildren(el("p","",error?.code==="PT403" ?
            "Return to the lobby to verify your server membership." : "Couldn’t load the standings."),retry);
        }
      }
      void fetchStats();
    }
    return {entry,updateEntry,summary,open,weekly};
  };
})();
