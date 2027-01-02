(() => {
  "use strict";
  const modes = ["trivia", "estimate"];
  const labels = { trivia: "Daily Trivia", estimate: "Daily Give or Take" };
  const enabled = () => window.TRIVIA_RUSH_CONFIG?.dailyHubEnabled === true;
  const make = (tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) node.textContent = value;
    return node;
  };
  const button = (label, click, primary = true) => {
    const node = make("button", primary ? "primary-button" : "secondary-button", label);
    node.type = "button";
    node.onclick = click;
    return node;
  };
  const number = value => Number(value ?? 0).toLocaleString("en-GB");
  const dayLabel = day => new Date(day+"T00:00:00Z").toLocaleDateString("en-GB", {
    weekday:"long", day:"numeric", month:"long", year:"numeric", timeZone:"UTC"
  });

  const runKey = data => (data.practice?"practice:"+data.run_no+":":"daily:")+data.mode+":"+data.day;
  const turnKey = data => runKey(data)+":"+data.position;

  // The shared estimate stage receives only data the authenticated daily RPC
  // has released. The one-seat view is presentation, not a party or score engine.
  function estimateFrame(data) {
    const live = data.status === "playing";
    const last = live ? null : data.review.at(-1);
    const position = live ? data.position : last.position;
    const question = live ? data.question : last.question;
    const grade = last && {
      seat:1, estimate:last.estimate, delta:last.delta, points:last.points,
      exact:last.exact, bullseye:last.bullseye, closest:false
    };
    const run = runKey(data);
    return {
      mode:"give_or_take", phase:live ? "estimate_question" : "estimate_reveal", solo:true, practice:data.practice===true,
      step:run+":"+position+":"+(live?"question":"reveal"), number:position,
      me:1, players:[{seat:1,name:"You",playing:true,online:true,ready:true,locked:!live}],
      deadline:data.deadline || data.server_now, server_now:data.server_now,
      estimation:{
        run_id:run, round_token:run+":"+position, phase_started_at:data.server_now,
        question, mine:null, can_lock:live, guesses:[], grades:grade?[grade]:[],
        standings:[{seat:1,score:data.points||0,rank:1,movement:0}],
        ...(last?{answer:last.answer, explanation:last.explanation, source:last.source}:{})
      }
    };
  }
  // Keep the tab independent of an open game. Reading the calendar cannot
  // start an attempt, advance a timer or reveal a card.
  function createDailyTab({getContext,signedIn,calendar}) {
    const utcToday=()=>new Date().toISOString().slice(0,10);
    const account=()=>signedIn()?getContext().user.id:null;
    let owner=null,day=utcToday(),complete=0,version=0,rollover;
    let initial=Promise.resolve(false),prefetch=null;

    function render(){
      const button=document.getElementById("dailyHubModeButton");
      const icon=button?.querySelector(".dh-nav-calendar");
      if(!icon)return;
      const short=new Date(day+"T00:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"});
      icon.dateTime=day;
      icon.textContent=String(Number(day.slice(-2)));
      button.dataset.ranked=String(complete);
      button.querySelector(".dh-nav-status").textContent=complete===2?"✓":complete===1?"1/2":short;
      const label="Dailies · "+dayLabel(day)+" UTC"+(complete?" · "+complete+" of 2 ranked challenges complete":"");
      button.title=label;
      button.setAttribute("aria-label",label);
    }
    function schedule(){
      clearTimeout(rollover);
      const midnight=Date.parse(utcToday()+"T00:00:00Z")+86400000;
      rollover=setTimeout(()=>{
        publish(utcToday(),0);
        if(owner)void sync();
      },midnight-Date.now()+100);
    }
    function publish(date,count){
      day=date;complete=count;
      render();
      schedule();
    }
    function reset(){
      ++version;
      owner=null;prefetch=null;
      initial=Promise.resolve(false);
      publish(utcToday(),0);
    }
    async function sync(launch=false){
      if(!owner||!calendar)return false;
      const ticket=++version;
      try{
        const response=await calendar({p_month:null});
        if(ticket!==version||owner!==account())return false;
        const {data,error}=response;
        if(error||!Array.isArray(data?.entries)||!/^\d{4}-\d{2}-\d{2}$/.test(data.today))return false;
        const today=modes.map(mode=>data.entries.find(e=>e.day===data.today&&e.mode===mode))
          .filter(row=>typeof row?.ranked==="boolean");
        publish(data.today,today.filter(row=>row.ranked).length);
        if(launch)prefetch={response,at:performance.now()};
        return today.some(row=>!row.ranked);
      }catch{return false;}
    }
    function refreshAccount(){
      const id=account();
      if(id===owner)return;
      reset();owner=id;
      if(owner)initial=sync(true);
    }
    function ranked(snapshots){
      if(!account()||!snapshots.trivia?.day||snapshots.trivia.day!==snapshots.estimate?.day)return;
      ++version;
      owner=account();
      publish(snapshots.trivia.day,modes.filter(mode=>snapshots[mode].status==="complete").length);
    }
    function readCalendar(args){
      const cached=prefetch;
      prefetch=null;
      if(args.p_month==null&&cached&&owner===account()&&cached.response.data.today===day&&
        performance.now()-cached.at<5000)return Promise.resolve(cached.response);
      return calendar(args);
    }
    document.addEventListener("trivia-rush:daily-tab-ready",render);
    render();schedule();
    return {reset,refreshAccount,ranked,readCalendar,sync,initial:()=>initial};
  }

  function create({getContext,request,category,revealChoices,showScreen,standings,verify,calendar,practice,voiceBase,openRankings}) {
    const dialog = document.getElementById("dailyHubDialog");
    if (!dialog || !enabled()) return { reset(){}, refreshEntries(){} };
    const body = document.getElementById("dhBody"), status = document.getElementById("dhMessage");
    const title=document.getElementById("dailyHubTitle"), closeButton=document.getElementById("dhClose");
    let epoch=0, busy=false, open=false, view=null, timer=null, deadline=0, resetDeadline=0;
    let snapshots={}, resultShown=false;
    const signedIn = () => Boolean(getContext().user?.id && getContext().user.is_anonymous === false && getContext().profile);
    const tab=createDailyTab({getContext,signedIn,calendar});
    const current = (token,id) => open && token===epoch && id===getContext().user?.id;
    function stopTimer(){clearInterval(timer);timer=null;}
    let inGame=false;
    function finishGame(){
      if(!inGame)return;
      inGame=false;
      window.TriviaRushVoice?.stop("daily-hub");
      window.TriviaRushAudio?.enter?.("menu");
    }
    function closeAll(){
      finishGame();
      epoch++;open=false;busy=false;view=null;snapshots={};resultShown=false;
      membership?.reset();
      archive?.reset();
      owner=null;scope="friends";boardMode="trivia";
      clearOverview();
      stopTimer();window.R6?.hideDaily?.();
      if(dialog.open)dialog.close();
      body.replaceChildren();status.textContent="";
    }
    function showHub(){
      overview=false;boardRequest++;
      dialog.classList.remove("dh-practising");
      dialog.querySelector(".dh-top .eyebrow").textContent="Daily challenges";
      title.textContent="Dailies";closeButton.textContent="Back";closeButton.setAttribute("aria-label","Back to Dailies");
      window.R6?.hideDaily?.();

      if(!dialog.open)dialog.showModal();
    }
    function canOpen(){
      const active=document.querySelector(".screen.active")?.id;
      return ["startScreen","socialScreen","leaderboardScreen","resultsScreen","duelResultsScreen","dailyHubScreen"].includes(active)
        && !document.querySelector("dialog[open]");
    }
    function refreshEntries(){
      tab.refreshAccount();
      const nav=document.getElementById("dailyHubModeButton");
      if(nav)nav.hidden=!enabled();
      if(open && owner!==getContext().user?.id)closeAll();
      if(page.classList.contains("active")&&!open)start();
      else if(overview && !busy && signedIn() && !snapshots.trivia)void refresh();
    }
    function loading(text){
      status.textContent=text;
      for(const b of body.querySelectorAll("button"))b.disabled=true;
    }
    function errorScreen(message){
      finishGame();stopTimer();showHub();view=null;
      body.replaceChildren(make("h2",null,"Couldn’t load your daily"),make("p",null,message),
        button("Refresh Dailies",()=>void refresh()));
      status.textContent="";
    }
    async function rpc(mode,action,data,pick){
      const began=performance.now();
      const args={p_mode:mode,p_action:action};
      const historical=data?.practice===true;
      if(historical||action!=="view")args.p_day=data.day;
      if(historical&&data.run_no!=null)args.p_run=data.run_no;
      if(action==="answer"||action==="next")args.p_position=data.position;
      if(action==="answer")args.p_pick=pick;
      const response=await (historical?practice:request)(args);
      if(response?.error||!response?.data)throw Error("Daily request was not confirmed");
      const d=response.data, now=Date.parse(d.server_now);
      const elapsed=performance.now()-began;
      if(d.mode!==mode||!/^\d{4}-\d{2}-\d{2}$/.test(d.day)||!Number.isFinite(now)||
        !["ready","playing","reveal","complete","unavailable"].includes(d.status))throw Error("Invalid daily state");
      if(historical){
        if(d.practice!==true||d.day!==data.day||!Number.isInteger(d.run_no)||d.run_no<1||
           !["playing","reveal","complete"].includes(d.status)||
           (d.status==="playing"&&!Number.isFinite(Date.parse(d.deadline))))throw Error("Invalid practice state");
      }else if(d.practice)throw Error("Unexpected practice response");
      return {d,deadline:performance.now()+Date.parse(d.deadline)-now-elapsed,
        reset:performance.now()+Date.parse(d.resets_at)-now-elapsed};
    }
    // The overview is an ordinary application screen. Only questions and
    // personal results use a modal. Changing screens invalidates pending reads.
    const page=document.getElementById("dailyHubScreen");
    const $=id=>document.getElementById("dh"+id);
    const membership=verify && window.createServerMembership?.({getContext,verify});
    let boardMode="trivia", scope="friends", boardRequest=0, memberDeadline=0;
    let owner=null, overview=false;
    const currentGuild=()=>getContext().sdk?.guildId || null;
    const cards=modes.map(mode=>page.querySelector(".dh-"+mode));

    const archive=calendar&&practice&&window.TriviaRushPractice?.create({
      read:tab.readCalendar, today:()=>snapshots.trivia?.day,
      canPlay:()=>overview&&open&&!busy&&signedIn()&&owner===getContext().user?.id,
      refresh:()=>void refresh(),
      play:(mode,action,data)=>void act(mode,action,data)
    });

    function notice(text=""){
      $("Notice").hidden=!text;
      $("Notice").textContent=text;
    }
    function countdown(){
      const ms=resetDeadline-performance.now();
      if(!Number.isFinite(ms)||ms<=0){
        $("Countdown").textContent="00:00:00";
        if(!busy&&overview)void refresh();
        return;
      }
      const seconds=Math.ceil(ms/1000);
      $("Countdown").textContent=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
        .map(n=>String(n).padStart(2,"0")).join(":");
      if(memberDeadline && performance.now()>=memberDeadline && scope==="server"){
        memberDeadline=0;
        void loadBoard();
      }
    }
    function progress(){
      const done=modes.map(m=>snapshots[m]?.status==="complete");
      const count=done.filter(Boolean).length;
      $("Completed").textContent=count+" / 2";
      $("Track").value=count;
      $("ProgressMessage").textContent=["Complete both daily challenges.","One more challenge to go.","Both challenges complete. See you tomorrow!"][count];
      for(const [i,id] of ["CheckTrivia","CheckEstimate"].entries()){
        const check=$(id);
        check.textContent=(done[i]?"✓ ":"○ ")+(i?"Give or Take":"Daily Trivia");
        check.classList.toggle("done",done[i]);
        check.setAttribute("aria-label",check.textContent.slice(2)+(done[i]?" complete":" incomplete"));
      }
    }
    function streak(data){
      const today=snapshots.trivia?.day;
      const days=new Set(data?.week);
      $("StreakTitle").textContent=data?.streak ? data.streak+"-day streak" : "Daily streak";
      $("StreakMessage").textContent=days.has(today)?"You’ve kept your streak going today.":"Complete either challenge to keep it going.";
      const week=$("Week");
      week.replaceChildren();
      if(!today||!data)return;
      if(archive){archive.week(days);return;}
      const cursor=new Date(today+"T00:00:00Z");
      cursor.setUTCDate(cursor.getUTCDate()-(cursor.getUTCDay()+6)%7);
      for(const name of ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]){
        const day=cursor.toISOString().slice(0,10);
        const item=make("span",days.has(day)?"dh-day done":"dh-day",name);
        item.append(make("i",null,days.has(day)?"✓":day>today?"·":"–"));
        item.setAttribute("aria-label",dayLabel(day)+(days.has(day)?", complete":day>today?", upcoming":", incomplete"));
        if(day===today)item.setAttribute("aria-current","date");
        week.append(item);
        cursor.setUTCDate(cursor.getUTCDate()+1);
      }
    }
    function drawRanks(rows){
      const list=$("Ranks");
      list.replaceChildren();
      if(!rows.length){
        list.append(make("p","dh-empty",snapshots[boardMode]?.status==="unavailable"
          ?"Today’s pack isn’t available.":"No scores yet. Be the first to finish today’s five."));
        return;
      }
      for(const entry of rows){
        const row=make("div","dh-player"+(entry.is_you?" dh-me":""));
        const name=entry.is_you?"You":entry.name;
        const avatar=make("span","dh-avatar",Array.from(name.trim())[0]?.toUpperCase()||"?");
        avatar.setAttribute("aria-hidden","true");
        const person=make("div","dh-person");
        const detail=boardMode==="trivia"?" correct":" exact";
        person.append(make("b",null,name),make("small",null,entry.correct_count+" / 5"+detail));
        row.append(make("span","dh-rank",number(entry.rank)),avatar,person,make("strong",null,number(entry.points)));
        list.append(row);
      }
    }
    async function loadBoard(interactive=false){
      const list=$("Ranks");
      const seq=++boardRequest, token=epoch, id=owner;
      const guild=scope==="server"?currentGuild():null;
      const valid=()=>current(token,id)&&seq===boardRequest&&overview&&
        (scope!=="server"||guild===currentGuild());
      memberDeadline=0;
      for(const b of page.querySelectorAll("[data-dh-scope],[data-dh-mode]")){
        b.setAttribute("aria-pressed",String(b.dataset.dhMode===boardMode||b.dataset.dhScope===scope));
      }
      $("BoardCaption").textContent=(boardMode==="trivia"?"Trivia · 600":"Give or Take · 5,000")+" points possible";
      $("BoardNote").textContent={
        friends:"You and your friends. Everyone plays the same five.",
        server:"Scores from currently verified members of this Discord server.",
        global:"Today’s highest scores across Trivia Rush."
      }[scope];
      list.replaceChildren(make("p","dh-empty","Loading scores…"));
      if(!signedIn()){list.replaceChildren(make("p","dh-empty","Sign in to see today’s scores."));return;}
      const noGuild=scope==="server"&&!guild;
      if(noGuild)list.replaceChildren(make("p","dh-empty","Open Trivia Rush in a Discord server to see its scores."));
      const showVerify=()=>{
        list.replaceChildren(make("p","dh-empty","Verify your Discord membership to see this board."),
          button("Verify membership",()=>void loadBoard(true),false));
      };
      try{
        const denied=interactive&&guild&&!(await membership?.check(true));
        if(!valid())return;
        // The personal streak is independent of Discord membership. Never
        // display fallback Friends rows under the Server heading.
        let selected=noGuild||denied?"friends":scope;
        const began=performance.now();
        let {data,error}=await standings({p_mode:boardMode,p_scope:selected,p_guild_id:selected==="server"?guild:null});
        if(!valid())return;
        if(selected==="server"&&error?.code==="PT403"){
          selected="friends";
          ({data,error}=await standings({p_mode:boardMode,p_scope:selected,p_guild_id:null}));
          if(!valid())return;
        }
        if(error||!data||data.mode!==boardMode||data.scope!==selected||data.day!==snapshots.trivia?.day)
          throw Error("Unconfirmed daily standings");
        streak(data);
        if(noGuild)return;
        if(guild){
          if(selected!=="server"){showVerify();return;}
          memberDeadline=began+Date.parse(data.membership_expires_at)-Date.parse(data.server_now);
          if(!Number.isFinite(memberDeadline)||memberDeadline<=performance.now()){memberDeadline=0;showVerify();return;}
        }
        drawRanks(data.leaders);
      }catch{
        if(valid()&&!noGuild)list.replaceChildren(make("p","dh-empty","Scores unavailable. Refresh to try again."));
      }
    }
    for(const b of page.querySelectorAll("[data-dh-scope],[data-dh-mode]")){
      b.onclick=()=>{
        if(!overview||busy)return;
        boardMode=b.dataset.dhMode??boardMode;
        scope=b.dataset.dhScope??scope;
        void loadBoard();
      };
    }
    function clearOverview(){
      overview=false;
      boardRequest++;
      memberDeadline=0;
      $("Ranks").replaceChildren();
      $("Week").replaceChildren();
      $("Today").textContent="";
      $("Countdown").textContent="--:--:--";
      for(const card of cards){
        card.querySelector(".dh-state").textContent="";
        const action=card.querySelector("button");
        action.onclick=null;
        action.removeAttribute("aria-label");
        action.disabled=true;
        action.textContent="Loading…";
      }
      notice();
      streak(null);progress();
    }
    function mountOverview(returnDay){
      finishGame();
      stopTimer();view=null;resultShown=false;
      window.R6?.hideDaily?.();
      if(dialog.open)dialog.close();

      body.replaceChildren();status.textContent="";
      overview=true;
      const guest=!signedIn();
      const date=snapshots.trivia?.day;
      $("Today").dateTime=date||new Date().toISOString().slice(0,10);
      $("Today").textContent=dayLabel($("Today").dateTime);
      notice(guest?"Sign in to play ranked daily challenges on web and Discord.":"");
      for(const [i,mode] of modes.entries()){
        const data=snapshots[mode],card=cards[i],go=card.querySelector("button");
        const completed=data?.status==="complete";
        const resume=["playing","reveal"].includes(data?.status);
        const ready=data?.status==="ready";
        const state=guest?"Signed out":completed?number(data.points)+" pts":resume?
          data.review.length+" / 5 answered":ready?"Ready to play":"Unavailable";
        card.querySelector(".dh-state").textContent=state;
        go.disabled=!(guest||completed||resume||ready);
        go.textContent=guest?"Sign in":completed?"View results":resume?"Resume daily":ready?
          (mode==="trivia"?"Play Daily Trivia":"Play Give or Take"):"Not available yet";
        go.setAttribute("aria-label",go.textContent+(ready?"":" · "+labels[mode]));
        go.onclick=()=>{
          if(!overview||busy)return;
          if(guest){document.getElementById("accountButton")?.click();return;}
          if(performance.now()>=resetDeadline){void refresh();return;}
          if(completed){result(data);return;}
          void act(mode,ready?"start":"view",data);
        };
      }
      const legacy=document.querySelector("[data-open-daily][data-server-ready]");
      $("Legacy").hidden=!legacy;
      $("Legacy").onclick=()=>legacy?.click();
      $("Refresh").disabled=guest;
      progress();
      void loadBoard();
      if(!guest){
        void archive?.sync(returnDay);
        countdown();
        timer=setInterval(countdown,1000);
      }
    }
    async function refresh(returnDay){
      if(!open||busy)return;
      finishGame();
      archive?.reset();
      stopTimer();view=null;resultShown=false;
      if(dialog.open)dialog.close();
      window.R6?.hideDaily?.();
      body.replaceChildren();status.textContent="";

      if(!signedIn()){mountOverview();return;}
      busy=true;overview=false;boardRequest++;
      $("Refresh").disabled=true;
      for(const card of cards)card.querySelector("button").disabled=true;
      notice("Loading today’s challenges…");
      const token=epoch,id=owner;
      try {
        const values=await Promise.all(modes.map(mode=>rpc(mode,"view")));
        if(!current(token,id))return;
        if(values[0].d.day!==values[1].d.day)throw Error("UTC date changed");
        if(snapshots.trivia?.day!==values[0].d.day)streak(null);
        snapshots=Object.fromEntries(values.map(({d})=>[d.mode,d]));
        resetDeadline=Math.min(...values.map(x=>x.reset));
        if(!Number.isFinite(resetDeadline))throw Error("Invalid reset time");
        tab.ranked(snapshots);
        mountOverview(returnDay);
      }catch{
        if(current(token,id))errorScreen("Your existing attempt is safe. Check your connection and refresh.");
      }finally{if(current(token,id))busy=false;}
    }
    $("Refresh").onclick=()=>void refresh();
    function start(){
      if(open||!enabled())return;
      epoch++;open=true;owner=getContext().user?.id;
      clearOverview();
      $("Heading").focus({preventScroll:true});
      void refresh();
    }
    function screenChanged(screen){
      if(screen===page)start();
      else if(open)closeAll();
    }
    function navigate(){
      if(!canOpen()||open)return;
      showScreen(page);
    }
    function clock(){
      if(!view||view.status!=="playing")return;
      const remaining=Math.max(0,deadline-performance.now());
      const seconds=Math.ceil(remaining/1000);
      if(seconds<=3)window.TriviaRushAudio?.countdown?.(turnKey(view),seconds,true);
      if(view.mode==="estimate")window.R6?.clock();
      else{
        const value=body.querySelector('[data-dh-id="timerValue"]');
        const ring=body.querySelector('[data-dh-id="timerProgress"]');
        if(value)value.textContent=String(seconds);
        if(ring){const circumference=2*Math.PI*52;ring.style.strokeDasharray=String(circumference);
          ring.style.strokeDashoffset=String(circumference*(1-Math.min(1,remaining/15000)));
          ring.style.stroke=seconds<=3?"var(--red)":seconds<=7?"var(--yellow)":"var(--green)";}
      }
      if(remaining<=0&&!busy){
        body.querySelectorAll(".answer-button").forEach(b=>b.disabled=true);
        // Re-read authoritative expiry; never send a fabricated answer.
        void act(view.mode,"view",view);
      }
    }
    function markPractice(data){
      dialog.classList.add("dh-practising");
      title.textContent=labels[data.mode];
      const tag=dialog.querySelector(".dh-top .eyebrow");
      tag.textContent="Unranked practice · "+dayLabel(data.day);
    }
    function renderTrivia(data,newQuestion,reveal){
      showHub();title.textContent=labels.trivia;closeButton.textContent="Leave";closeButton.setAttribute("aria-label","Back to Dailies");
      if(data.practice)markPractice(data);
      const template=document.querySelector("#gameScreen .question-card");
      if(!template)throw Error("Solo question card unavailable");
      const card=template.cloneNode(true);card.classList.add("dh-question");
      for(const node of card.querySelectorAll("[id]")){
        node.dataset.dhId=node.id;node.removeAttribute("id");
      }
      const $=id=>card.querySelector('[data-dh-id="'+id+'"]');
      const live=data.status==="playing", last=live?null:data.review.at(-1);
      const question=live?data.question:last.question;
      if(newQuestion)card.classList.add("dh-enter");
      if(reveal)card.classList.add("dh-reveal");
      $("scoreValue").textContent=number(data.points);
      $("categoryBadge").textContent=category(question.category_id);
      $("categoryIcon").hidden=true;
      $("questionNumber").textContent=(live?data.position:last.position)+" / 5";
      $("streakValue").textContent=String(data.correct_count||0);
      $("soloMultiplier").remove();
      card.querySelector(".streak-box > span").textContent="Correct";
      $("questionText").textContent=question.prompt;
      $("timerValue").textContent=live?String(Math.max(0,Math.ceil((deadline-performance.now())/1000))):"—";
      const grid=$("answerGrid");grid.replaceChildren();
      question.options.forEach((choice,index)=>{
        const b=make("button","answer-button");
        b.type="button";b.dataset.index=String(index);
        b.append(make("span","answer-key",String.fromCharCode(65+index)),make("span",null,choice));
        b.onclick=()=>void act("trivia","answer",data,index);
        b.disabled=!live;grid.append(b);
      });
      const actions=card.querySelector(".game-actions");actions.replaceChildren();
      $("feedback").className="feedback";
      $("feedback").textContent="";
      if(!live){
        const selected=last.choice==null?null:question.options.indexOf(last.choice);
        revealChoices([...grid.children],question.options,selected,last);
        $("feedback").classList.add(last.is_correct?"correct":"wrong");
        $("feedback").textContent=(last.is_correct?"Correct!":last.choice==null?"Time’s up.":"Not quite.")+
          " · "+number(last.points)+" points"+(last.explanation?" · "+last.explanation:"");
        actions.append(button(last.position===5?"Results":"Next question",()=>last.position===5?result(data):void act("trivia","next",data)));
      }
      body.replaceChildren(card);
      dialog.scrollTop=0;
      status.textContent="";
      if(live){card.querySelector("h2").tabIndex=-1;card.querySelector("h2").focus({preventScroll:true});}
      else actions.querySelector("button").focus({preventScroll:true});
    }
    function display(data,allowFinalReveal=false,restored=false){
      const previous=view;
      stopTimer();view=data;resultShown=false;overview=false;boardRequest++;
      notice();
      if(data.status==="ready"||data.status==="unavailable"){mountOverview();return;}
      if(data.status==="complete"&&!allowFinalReveal){result(data);return;}
      const live=data.status==="playing";
      const previousTurn=previous?.status==="playing"?turnKey(previous):null;
      const newQuestion=live&&previousTurn!==turnKey(data)&&deadline>performance.now();
      const last=live?null:data.review.at(-1);
      const reveal=!live&&!restored&&!document.hidden&&previousTurn===runKey(data)+":"+last.position;
      if(data.mode==="trivia")renderTrivia(data,newQuestion,reveal);
      else{
        if(!window.R6?.showDaily)throw Error("Give or Take stage unavailable");
        if(dialog.open)dialog.close();
        window.R6.showDaily(estimateFrame(data),deadline,{
          newQuestion,reveal,
          action:(action,pick)=>act("estimate",action,data,pick),
          advance:()=>data.status==="complete"?result(data):act("estimate","next",data),
          leave:leaveOrClose,
          interrupt:closeAll
        });
      }
      inGame=true;
      const mixer=window.TriviaRushAudio, voice=window.TriviaRushVoice;
      mixer?.enter?.("daily-hub","party-rush");
      if(live&&deadline>performance.now()){
        if(newQuestion&&!restored)mixer?.cue?.("question",.6);
        // Only speak the card returned to this player. Estimates have no spoken answer.
        voice?.show("daily-hub",turnKey(data),data.question.prompt,data.mode==="trivia"?data.question.options:[],voiceBase);
      }else{
        voice?.stop("daily-hub");
        if(reveal&&data.mode==="trivia")mixer?.result?.(last.is_correct);
        if(reveal&&(data.mode==="trivia"?last.is_correct:last.exact)){
          const effect=window.RushPlayerIdentity?.answerEffect;
          const target=data.mode==="trivia"?body.querySelector(".score-box"):
            document.querySelector('#gt-roster [data-seat="1"]');
          if(effect&&target)window.RushCosmetics?.demo?.(target,"answer_effect",effect);
        }
      }
      if(live){
        // Allow a late server response to be reconciled without duplicate writes.
        timer=setInterval(clock,200);
      }
    }
    function result(data){
      finishGame();stopTimer();showHub();view=data;resultShown=true;
      const historical=data.practice===true;
      if(historical)markPractice(data);
      else boardMode=data.mode;
      const recap=make("section","dh-result");
      recap.append(make("p","eyebrow",historical?"Practice complete":labels[data.mode]+" · Completed"),make("h2",null,number(data.points)+" points"),
        make("p",null,data.mode==="trivia"?(data.correct_count||0)+" of 5 correct":(data.correct_count||0)+(data.correct_count===1?" exact estimate":" exact estimates")+" · Out of 5,000 points"));
      const list=make("ol","dh-review");
      for(const item of data.review){
        const li=make("li");li.append(make("strong",null,item.prompt));
        li.append(make("span",null,data.mode==="trivia"?
          "You: "+(item.choice??"No answer")+" · Answer: "+item.correct_answer:
          "You: "+(item.estimate==null?"No estimate":window.EstimateStage.format(item.question,item.estimate))+" · Answer: "+window.EstimateStage.format(item.question,item.answer)));
        li.append(make("b",null,"+"+number(item.points)+" pts"));
        if(item.explanation)li.append(make("span",null,item.explanation));
        list.append(li);
      }
      const details=make("details");details.append(make("summary",null,"Review your five answers"),list);
      if(historical){
        recap.append(make("p","dh-unranked","Practice only. Your ranked scores and streak are unchanged."),details,
          button("Back to calendar",()=>void refresh(data.day)),
          button("Practise again",()=>void act(data.mode,"replay",data),false));
      }else {
        recap.append(details,button("Back to Dailies",()=>void refresh()));
        if(openRankings){
          const link=button("View today’s rankings",()=>openRankings(data.mode),false);
          recap.append(link);
          const token=epoch,id=owner;
          void standings({p_mode:data.mode,p_scope:"global",p_guild_id:null}).then(({data:r,error})=>{
            if(!current(token,id)||!link.isConnected||error||r?.day!==data.day||r?.mode!==data.mode||r.scope!=="global")return;
            const me=r.leaders?.find(p=>p.is_you);
            if(me&&Number.isInteger(me.rank)&&me.rank>0)link.textContent="Today’s rank #"+me.rank+" · View rankings";
          });
        }
      }
      body.replaceChildren(recap);status.textContent="";dialog.scrollTop=0;recap.querySelector("button").focus({preventScroll:true});
    }
    async function act(mode,action,data,pick,restored=false){
      if(!open||busy||!signedIn())return;
      if(action==="answer"&&performance.now()>=deadline){return act(mode,"view",data);}
      busy=true;stopTimer();
      if(action==="answer"||(view?.status==="playing"&&performance.now()>=deadline)){
        window.TriviaRushVoice?.stop("daily-hub");
        if(action==="answer"){
          window.TriviaRushAudio?.cue?.("lock",.75);
          if(mode==="trivia")body.querySelector('.answer-button[data-index="'+pick+'"]')?.classList.add("dh-locked");
        }
      }
      if(overview){
        archive?.reset();
        notice("Opening "+(data?.practice?"practice · ":"")+labels[mode]+"…");
      }else if(mode==="trivia"||resultShown)loading(action==="answer"?"Checking your answer…":"Loading…");
      const token=epoch,id=getContext().user?.id;
      try{
        const response=await rpc(mode,action,data,pick);
        if(!current(token,id))return;
        const d=response.d;
        deadline=response.deadline;
        if(!d.practice){
          snapshots[mode]=d;resetDeadline=response.reset;
          if(d.status==="complete")tab.ranked(snapshots);
        }
        // A previous-day action returns today’s state, not an answer to the old card.
        if(data&&d.day!==data.day){busy=false;await refresh();return;}
        display(d,d.status==="complete"&&(action==="answer"||action==="view"&&data?.status==="playing"),restored);
      }catch{
        if(current(token,id))errorScreen(data?.practice?
          "Practice couldn’t sync. Reopen Past dailies to resume. Your ranked scores are unchanged.":
          "The request wasn't confirmed. Refresh to resume from the last saved answer.");
      }finally{if(current(token,id))busy=false;}
    }
    document.addEventListener("trivia-rush:open-dailies",navigate);
    function leaveOrClose(){
      const returnDay=view?.practice?view.day:undefined;
      epoch++;busy=false;stopTimer();view=null;void refresh(returnDay);
    }
    closeButton.onclick=leaveOrClose;
    dialog.addEventListener("cancel",event=>{event.preventDefault();leaveOrClose();});
    dialog.addEventListener("keydown",event=>{
      if(event.repeat||event.ctrlKey||event.metaKey||event.altKey||busy||view?.mode!=="trivia"||view.status!=="playing")return;
      const index=["1","2","3","a","b","c"].indexOf(event.key.toLowerCase());
      if(index>=0){event.preventDefault();void act("trivia","answer",view,index%3);}
    });
    document.addEventListener("visibilitychange",()=>{
      if(document.visibilityState==="visible"&&!open)void tab.sync();
      if(document.visibilityState==="visible"&&open&&!busy){
        if(view?.status==="playing")void act(view.mode,"view",view,undefined,true);
        else if(!resultShown&&!view&&!$("Archive").open)void refresh();
      }
    });
    return {reset(){tab.reset();closeAll();},refreshEntries,screenChanged,initialDaily:tab.initial,isBusy:()=>busy||inGame};
  }
  window.TriviaRushDailyHub=Object.freeze({enabled,create,estimateFrame});
})();
