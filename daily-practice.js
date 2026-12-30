(() => {
  "use strict";

  const utc = day => new Date(`${day}T00:00:00Z`);
  const iso = date => date.toISOString().slice(0,10);
  function shift(day, months, days = 0) {
    const date = utc(day);
    date.setUTCMonth(date.getUTCMonth()+months);
    date.setUTCDate(date.getUTCDate()+days);
    return iso(date);
  }
  const first = day => day.slice(0,7)+"-01";
  const format = (day, options) => utc(day).toLocaleDateString("en-GB", {...options,timeZone:"UTC"});
  const longDate = day => format(day,{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  const node = (type,cls,text) => {
    const el=document.createElement(type);
    if(cls)el.className=cls;
    if(text!=null)el.textContent=text;
    return el;
  };
  const button = (cls,text,click) => {
    const el=node("button",cls,text);
    el.type="button";
    el.onclick=click;
    return el;
  };

  // The calendar reads availability and the caller's own markers only. Its
  // month, selected day and playable dates always come from the server.
  function create({read,today,play,canPlay,refresh}) {
    const $=id=>document.getElementById("dh"+id);
    const modal=$("Archive"),opener=$("ArchiveOpen"),grid=$("Dates"),detail=$("SelectedDay");
    let generation=0,request=0,current=null,shown=null,selected=null,rankedDays=new Set();

    function reset() {
      generation++;
      request++;
      current=shown=selected=null;
      rankedDays.clear();
      if(modal.open)modal.close();
      opener.hidden=$("WeekKey").hidden=true;
      grid.replaceChildren();
      detail.replaceChildren();
      $("MonthTitle").textContent="";
      $("ArchiveNotice").replaceChildren();
    }
    function close() {
      request++;
      if(modal.open)modal.close();
      opener.focus({preventScroll:true});
    }
    function records(data,day) {
      return data?.entries.filter(e=>e.day===day)??[];
    }
    function decorate(el,day,entries,ranked=false) {
      const won=ranked||entries.some(r=>r.ranked);
      const played=entries.some(r=>r.practised);
      const pending=entries.some(r=>r.in_progress);
      const label=[longDate(day)];
      if(day===today()){
        el.setAttribute("aria-current","date");
        label.push("today");
      }
      const marks=node("span","dh-marks");
      marks.setAttribute("aria-hidden","true");
      if(won){
        label.push("ranked completed");
        el.classList.add("done");
        marks.append(node("b","dh-ranked-mark","✓"));
      }
      if(played||pending){
        label.push(played?"practice completed":"practice in progress");
        marks.append(node("b","dh-practice-mark","↻"));
      }
      if(day>today())label.push("upcoming");
      else if(day<today())label.push(entries.length?"available for unranked practice":"unavailable");
      el.append(marks);
      el.setAttribute("aria-label",label.join(", "));
      el.title=label.join(" · ");
    }
    function week(days) {
      if(days)rankedDays=new Set(days);
      const day=today(),week=$("Week");
      week.replaceChildren();
      if(!day)return;
      const monday=shift(day,0,-((utc(day).getUTCDay()+6)%7));
      for(let i=0;i<7;i++){
        const date=shift(monday,0,i),entries=records(current,date);
        const item=button("dh-day",null,()=>open(date));
        item.append(node("span",null,format(date,{weekday:"short"})),node("i",null,Number(date.slice(-2))));
        item.disabled=date>=day||!entries.length;
        decorate(item,date,entries,rankedDays.has(date));
        week.append(item);
      }
    }
    async function fetchMonth(month) {
      const {data,error}=await read({p_month:month});
      if(error||!data||!Array.isArray(data.entries)||!data.today||!data.month||
        data.entries.some(e=>e.day>data.today||!["trivia","estimate"].includes(e.mode)))
        throw Error("Invalid practice calendar");
      return data;
    }
    async function sync(returnDay) {
      const seq=++generation;
      opener.hidden=$("WeekKey").hidden=false;
      week();
      try{
        const data=await fetchMonth(null);
        if(seq!==generation||!canPlay())return;
        if(data.today!==today()){refresh();return;}
        current=data;
        week();
      }catch{
        // A failed archive read must not block the ranked challenges.
        if(seq!==generation||!canPlay())return;
      }
      if(returnDay&&!modal.open)open(returnDay);
    }
    function choose(day) {
      selected=day;
      for(const cell of grid.querySelectorAll("button")){
        cell.setAttribute("aria-pressed",String(cell.dataset.date===day));
      }
      detail.replaceChildren();
      if(!day||day===today()){
        const past=shown.first_day&&shown.first_day<today();
        detail.append(node("p","dh-eyebrow","Ranked today"),node("h3",null,longDate(today())),
          node("p",null,past?"Select a past date to practise either challenge.":"Today’s challenges open for practice tomorrow at 00:00 UTC."),
          button("dh-practise","Today’s challenges",close));
        return;
      }
      const entries=records(shown,day);
      detail.append(node("p","dh-eyebrow","Unranked practice"),node("h3",null,longDate(day)));
      if(!entries.length){
        detail.append(node("p",null,"No challenges were published this month."));
        return;
      }
      for(const [mode,name] of [["trivia","Daily Trivia"],["estimate","Give or Take"]]){
        const row=entries.find(e=>e.mode===mode);
        if(!row)continue;
        const block=node("article","dh-history-mode");
        block.append(node("h4",null,name),node("p","dh-history-ranked",row.ranked?"✓ Ranked complete":"No ranked finish"));
        if(row.in_progress)block.append(node("p","dh-history-played","↻ Practice in progress"));
        else if(row.practised)block.append(node("p","dh-history-played","↻ Last practice · "+Number(row.score).toLocaleString("en-GB")+" pts"));
        const begin=action=>{
          if(!canPlay()||!modal.open||selected!==day||day>=today())return;
          close();
          play(mode,action,{practice:true,day,run_no:row.run_no});
        };
        const action=row.in_progress?"view":row.practised?"replay":"start";
        const text=row.in_progress?"Resume practice":row.practised?"Practise again":"Practise";
        const go=button("dh-practise",text,()=>begin(action));
        go.dataset.mode=mode;
        go.setAttribute("aria-label",text+" · "+name);
        block.append(go);
        if(row.practised&&!row.in_progress){
          const results=button("dh-practice-result","View results",()=>begin("view"));
          results.setAttribute("aria-label","Practice results · "+name);
          block.append(results);
        }
        detail.append(block);
      }
    }
    function draw(data,preferred) {
      shown=data;
      $("ArchiveNotice").hidden=true;
      $("ArchiveContent").hidden=false;
      const month=data.month,stop=shift(month,1);
      $("MonthTitle").textContent=format(month,{month:"long",year:"numeric"});
      $("Earlier").disabled=!data.first_day||month<=first(data.first_day);
      $("Later").disabled=stop>today();
      grid.replaceChildren();
      const lead=(utc(month).getUTCDay()+6)%7;
      for(let i=0;i<lead;i++)grid.append(node("span"));
      const available=[];
      for(let date=month;date<stop;date=shift(date,0,1)){
        const entries=records(data,date);
        const cell=button("dh-date",Number(date.slice(-2)),()=>choose(date));
        cell.dataset.date=date;
        cell.disabled=date>today()||(!entries.length&&date!==today());
        if(!cell.disabled&&date<today())available.push(date);
        decorate(cell,date,entries);
        grid.append(cell);
      }
      choose(available.includes(preferred)?preferred:available.at(-1)??(month===first(today())?today():month));
    }
    async function open(preferred,month=first(preferred||today())) {
      if(!canPlay())return;
      const seq=++request;
      if(!modal.open)modal.showModal();
      if(current?.month===month){draw(current,preferred);return;}
      const note=$("ArchiveNotice");
      $("ArchiveContent").hidden=true;
      note.hidden=false;
      note.textContent="Loading past challenges…";
      try{
        const data=await fetchMonth(month);
        if(seq!==request||!canPlay()||!modal.open)return;
        if(data.today!==today()){close();refresh();return;}
        if(month===first(today())){current=data;week();}
        draw(data,preferred);
      }catch{
        if(seq!==request||!canPlay()||!modal.open)return;
        note.replaceChildren(node("span",null,"Couldn’t load the calendar. "),
          button("dh-practice-result","Retry",()=>open(preferred,month)));
      }
    }
    opener.onclick=()=>{
      const yesterday=shift(today(),0,-1);
      open(current?.first_day&&current.first_day<=yesterday?yesterday:null);
    };
    $("Earlier").onclick=()=>open(null,shift(shown.month,-1));
    $("Later").onclick=()=>open(null,shift(shown.month,1));
    $("ArchiveClose").onclick=close;
    modal.addEventListener("cancel",event=>{event.preventDefault();close();});
    return {reset,week,sync};
  }
  window.TriviaRushPractice=Object.freeze({create});
})();
