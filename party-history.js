(() => {
  "use strict";

  const dates = new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
  });
  const points = value => value.toLocaleString("en-GB") + " pts";
  const tools = { fifty: "50/50", chance: "Second Chance", swap: "Swap Question" };
  const outcomes = { summit: "Summit reached", bank: "Banked", miss: "Missed", timeout: "Timed out" };
  const awards = [
    ["champion","Champion","Finish first with a positive score","M6 3h12v5a6 6 0 0 1-12 0z M6 5H2q0 7 6 7 M18 5h4q0 7-6 7 M12 14v6 M8 21h8"],
    ["quick","Quick Draw","Fastest correct answer","M14 2 4 14h7l-1 8 10-13h-7z"],
    ["mastermind","Mastermind","Most correct answers","M9 18c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9z M10 21h4 M9 9l3 3 3-3 M12 12v6"],
    ["streak","On Fire","Longest correct streak","M12 2c0 6-8 7-8 13a8 8 0 0 0 16 0c0-3-1-5-3-7l-2 4c0-5-1-8-3-10z M12 15l-2 3a2 2 0 1 0 4 0z"],
    ["slow","Eventually","Slowest correct answer","M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18 M12 7v5l4 2"],
    ["wrong","Confidently Wrong","Fastest wrong answer","M7 3h10l4 4v10l-4 4H7l-4-4V7z M9 9l6 6 M15 9l-6 6"],
    ["comeback","Comeback King","Most places gained","M3 18l7-7 4 4 7-9 M14 6h7v7"]
  ];

  window.openPartyHistory = function ({guild,stage, el, seconds, close, active, load, loadCollection, summary, resultControl, explainResult}) {
    const panel = el("section","ph-panel");
    const header = el("div","pr-meta");
    const title = el("h2","","Party history");
    const list = el("div","ph-list");
    const cursors = [null];
    const dialog = stage.closest("dialog");
    const current = () => active() && panel.isConnected;
    function control(label, action, style="party-subtle") {
      const b = el("button",style,label);
      b.type = "button";
      b.addEventListener("click", action);
      return b;
    }
    header.append(el("span","pr-kicker","THIS SERVER"),control("← Lobby",close));
    title.tabIndex = -1;
    list.setAttribute("aria-live","polite");
    const tabs=el("div","pc-nav ph-tabs");
    tabs.setAttribute("role","group");
    tabs.setAttribute("aria-label","Party history");
    const games=el("div","ph-games");
    games.append(el("p","","Games you played in this server"),summary,list);
    const collection=el("div","ph-collection");
    collection.setAttribute("aria-live","polite");
    panel.append(header,title,tabs,games,collection);
    stage.replaceChildren(panel);

    function rushPlayer(p,questions=15) {
      const row = el("li","ph-player");
      const copy = el("div");
      copy.append(el("strong","",p.name+(p.you?" (you)":"")),
        el("small","",(p.rounds_won==null?"":p.rounds_won+(p.rounds_won===1?" round":" rounds")+" won · ")+
          p.hits+" / "+questions+" correct · Best streak "+p.best));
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
        for (const p of game.players) rows.append(rushPlayer(p,game.questions));
        detail.append(rows);
        const reason=explainResult?.(game.players);
        if (reason) detail.append(el("p","ph-reason",reason));
      }
      detail.append(resultControl(game));
      card.append(summary,detail);
      return card;
    }

    function collectionTitle(label) {
      const row=el("div","pc-heading");
      row.append(el("h3","",label),el("span","","Only you"));
      collection.append(row);
    }
    function awardValue(key,n) {
      if (key==="champion") return points(n);
      if (key==="mastermind") return n+" correct";
      if (key==="streak") return n+" in a row";
      if (key==="comeback") return "+"+n+(n===1?" place":" places");
      return seconds(n);
    }
    function drawAwards(earned) {
      const unlocked=awards.filter(([key])=>earned[key]).length;
      collectionTitle(unlocked+" of "+awards.length+" collected");
      collection.append(el("p","","Party Rush awards in this server. Shared awards count for each winner."));
      const grid=el("ul","ph-badges");
      for (const [key,label,hint,path] of awards) {
        const record=earned[key];
        const card=el("li","ph-badge"+(record?" earned":""));
        const icon=document.createElementNS("http://www.w3.org/2000/svg","svg");
        icon.setAttribute("viewBox","0 0 24 24");
        icon.setAttribute("aria-hidden","true");
        const symbol=document.createElementNS(icon.namespaceURI,"path");
        symbol.setAttribute("d",path);
        icon.append(symbol);
        card.append(icon,el("strong","",label),el("b","",record?"×"+record.count:"Locked"),
          el("small","",hint));
        if (record) card.append(el("span","","Best · "+awardValue(key,record.best)));
        grid.append(card);
      }
      collection.append(grid);
    }
    function drawRivals({rivals,pages}) {
      collectionTitle("Head to head");
      if (!rivals.length) {
        const empty=el("div","ph-empty");
        empty.append(el("strong","","No rivalries to show"),
          el("p","","Finish Party Rush with another player in this server to compare scores."));
        collection.append(empty);
      } else {
        collection.append(el("p","","Each shared Party Rush counts once. Your last five results run from oldest to newest."));
      }
      const tally=(n,label)=>n+" "+label+(n===1?"":label==="loss"?"es":"s");
      const labels={W:"Win",D:"Draw",L:"Loss"};
      for (const r of rivals) {
        const card=el("article","ph-rival");
        const form=el("div","ph-form");
        for (const outcome of r.recent) {
          const tag=el("span","ph-"+outcome,outcome);
          tag.title=labels[outcome];
          tag.setAttribute("aria-label",labels[outcome]);
          form.append(tag);
        }
        card.append(el("strong","",r.name),form,
          el("b","",[tally(r.wins,"win"),tally(r.draws,"draw"),tally(r.losses,"loss")].join(" · ")),
          el("small","","Last game · You "+(r.your_rounds==null?"":r.your_rounds+"–"+r.their_rounds+" rounds · ")+
            r.yours.toLocaleString("en-GB")+" – "+r.theirs.toLocaleString("en-GB")));
        collection.append(card);
      }
      if (pages>1 || page>0) {
        const nav=el("div","ph-pages");
        if (page>0) nav.append(control("← Previous",()=>fetchCollection(page-1)));
        if (page+1<pages) nav.append(control("Next →",()=>fetchCollection(page+1)));
        collection.append(nav);
      }
    }
    let view=0,page=0,version=0,data,pending=false;
    function drawCollection() {
      collection.replaceChildren();
      if (view===1) drawRivals(data);
      else drawAwards(data.awards);
    }
    async function fetchCollection(target) {
      const request=++version;
      pending=true;
      data=null;
      dialog.scrollTop=0;
      tabs.children[view].focus({preventScroll:true});
      collection.replaceChildren(el("p","ph-empty","Loading your results…"));
      try {
        const response=await loadCollection(target);
        if (!current() || request!==version) return;
        if (response.error || !Array.isArray(response.data?.rivals) || !response.data.awards) throw response.error || new Error();
        data=response.data;
        page=target;
        drawCollection();
      } catch (error) {
        if (!current() || request!==version) return;
        data=null;
        collection.replaceChildren(el("p","",error?.code==="PT403" ?
          "Return to the lobby to verify your server membership." : "Couldn’t load your results."),
          control("Try again",()=>fetchCollection(target)));
      } finally {
        if (request===version) pending=false;
      }
    }
// A personal history page beside the existing server games and rivalries.
const estimatePages=[null];
async function showEstimates(){
  const ticket=++version;
  pending=false;data=null;
  collection.replaceChildren(el('p','ph-empty','Loading your estimates…'));
  const result=await Promise.resolve(window.triviaRushSupabaseClient.rpc('estimate_history',{p_guild:guild,p_before:estimatePages.at(-1)??null})).catch(()=>null);
  if(!current()||view!==3||ticket!==version)return;
  if(!result?.data){
    collection.replaceChildren(el('p','ph-empty','Could not load your results.'),control('Try again',showEstimates));return;
  }
  const {totals,games:rounds,next}=result.data;
  const summary=el('div','r6-history');
  summary.append(el('strong','','Give or Take'),el('p','',totals.games+' games · '+totals.wins+' wins · '+totals.exact+' exact guesses'));
  if(totals.games)summary.append(el('p','','Best across all games · '+points(totals.best_score)));
  else summary.append(el('p','','Finish a solo or multiplayer game to see your scores here.'));
  if(result.data.solo)summary.append(el('p','','Solo best · '+points(result.data.solo.best)+' · '+result.data.solo.games+' solo games'));
  collection.replaceChildren(summary);
  for(const game of rounds){
    const row=el('div','r6-history');
    row.append(el('strong','',(game.player_count===1?'Solo':'#'+game.rank+' of '+game.player_count)+' · '+points(game.total_points)),
      el('p','',dates.format(new Date(game.completed_at))+' · '+(game.player_count===1?game.submitted_count+' of 5 locked · ':game.closest_count+' closest · ')+game.exact_count+' exact'));
    collection.append(row);
  }
  const nav=el('div','ph-pages');
  if(estimatePages.length>1)nav.append(control('← Newer',()=>{estimatePages.pop();void showEstimates()}));
  if(next)nav.append(control('Older →',()=>{estimatePages.push(next);void showEstimates()}));
  collection.append(nav);
}

    function select(index) {
      view=index;
      [...tabs.children].forEach((b,i)=>b.setAttribute("aria-pressed",String(i===view)));
      games.hidden=view!==0;
      collection.hidden=view===0;if(view===3){void showEstimates();return;}
      if (!view) {
        ++version;
        pending=false;
        data=null;
        page=0;
        collection.replaceChildren();
      } else if (data) drawCollection();
      else if (!pending) void fetchCollection(page);
    }
    ["Games","Rivalries","Awards","Give or Take"].forEach((label,index)=>{
      tabs.append(control(label,()=>select(index),""));
    });
    select(0);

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
