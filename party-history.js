(() => {
  "use strict";

  const dates = new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
  const points = value => value.toLocaleString("en-GB") + " pts";
  const tools = { fifty: "50/50", chance: "Second Chance", swap: "Swap Question" };
  const outcomes = { summit: "Summit reached", bank: "Banked", miss: "Missed", timeout: "Timed out" };
  const awards = [
    ["champion", "Champion"], ["quick", "Quick Draw"], ["mastermind", "Mastermind"],
    ["streak", "On Fire"], ["slow", "Eventually"], ["wrong", "Confidently Wrong"],
    ["comeback", "Comeback King"]
  ];

  window.openPartyHistory = function ({stage, el, seconds, close, active, load, summary}) {
    const panel = el("section","ph-panel");
    const header = el("div","pr-meta");
    const title = el("h2","","Party history");
    const list = el("div","ph-list");
    const cursors = [null];
    const dialog = stage.closest("dialog");
    const current = () => active() && panel.isConnected;
    function control(label, action) {
      const b = el("button","party-subtle",label);
      b.type = "button";
      b.addEventListener("click", action);
      return b;
    }
    header.append(el("span","pr-kicker","THIS SERVER"),control("← Lobby",close));
    title.tabIndex = -1;
    list.setAttribute("aria-live","polite");
    panel.append(header,title,el("p","","Games you played in this server"),summary,list);
    stage.replaceChildren(panel);

    function rushPlayer(p) {
      const row = el("li","ph-player");
      const copy = el("div");
      copy.append(el("strong","",p.name+(p.you?" (you)":"")),
        el("small","",p.hits+" / 15 correct · Best streak "+p.best));
      const badges = el("div","ph-awards");
      for (const [key,label] of awards) {
        const value = p.awards[key];
        if (value == null) continue;
        const detail = ["quick","slow","wrong"].includes(key) ? " · "+seconds(value) :
          key==="comeback" ? " · +"+value : "";
        badges.append(el("span","",label+detail));
      }
      row.append(el("b",p.rank===1?"ph-gold":"","#"+p.rank),copy,el("b","",points(p.score)));
      if (badges.childElementCount) row.append(badges);
      return row;
    }

    function gameCard(game) {
      const coop = game.mode==="climb";
      const card = el("details","ph-game");
      card.dataset.mode = game.mode;
      const summary = el("summary");
      const mark = el("span","pr-mark");
      mark.setAttribute("aria-hidden","true");
      mark.append(el("span"));
      const copy = el("div","ph-copy");
      const date = el("time","",dates.format(new Date(game.finished_at)));
      date.dateTime = game.finished_at;
      const winners = game.players.filter(p=>p.rank===1);
      const won = winners.length>1 ? "Tied for first" : winners[0]?.you ? "You won" : winners[0]?.name+" won";
      const result = coop ? outcomes[game.outcome]+" · "+game.cleared+"/12 cleared" : won;
      copy.append(el("strong","",coop?"The Climb":"Party Rush"),date,el("span","",result));
      const total = el("b","ph-total",points(coop ? game.points : winners[0].score));
      const arrow = el("span","ph-arrow","›");
      arrow.setAttribute("aria-hidden","true");
      summary.append(mark,copy,total,arrow);
      const detail = el("div","ph-detail");
      if (coop) {
        const team = el("div","ph-team");
        for (const p of game.players) team.append(el("span","",p.name+(p.you?" (you)":"")));
        const finish = {
          summit: "All 12 questions cleared",
          bank: "Banked after question "+game.cleared,
          miss: "Missed question "+(game.cleared+1),
          timeout: "Time ran out on question "+(game.cleared+1)
        };
        detail.append(el("strong","",finish[game.outcome]),team,
          el("p","",game.lifelines.length ? "Lifelines used · "+game.lifelines.map(key=>tools[key]).join(" · ") : "No lifelines used"));
      } else {
        const rows = el("ol","ph-results");
        for (const p of game.players) rows.append(rushPlayer(p));
        detail.append(rows);
      }
      card.append(summary,detail);
      return card;
    }

    async function showPage() {
      dialog.scrollTop = 0;
      title.focus({preventScroll:true});
      list.replaceChildren(el("p","ph-empty","Loading your games…"));
      try {
        const { data, error } = await load(cursors.at(-1));
        if (!current()) return;
        if (error || !Array.isArray(data?.games)) throw error || new Error();
        list.replaceChildren(...data.games.map(gameCard));
        if (!data.games.length) {
          const empty = el("div","ph-empty");
          empty.append(el("strong","","No games here yet"),
            el("p","","Finish Party Rush or The Climb to see your results here."));
          list.append(empty);
        }
        const nav = el("div","ph-pages");
        if (cursors.length>1) nav.append(control("← Newer",()=>{ cursors.pop(); void showPage(); }));
        if (data.next_before) nav.append(control("Older →",()=>{ cursors.push(data.next_before); void showPage(); }));
        if (nav.childElementCount) list.append(nav);
      } catch (error) {
        if (!current()) return;
        list.replaceChildren(el("p","",error?.code==="PT403" ?
          "Return to the lobby to verify your server membership." : "Couldn’t load your games."),
          control("Try again",showPage));
      }
    }
    void showPage();
  };
})();
