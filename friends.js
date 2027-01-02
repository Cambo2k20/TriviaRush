// Friends owns browsing, discovery and invitations. Gameplay remains with the
// existing Party and Duel controllers. All account data comes from the signed-in RPCs.
window.createRushFriends = ({ player, rpc, show, returnHome, party, profiles, challenge, joinDuel, openNotice,
  settings, updateBadge, dispatch, openAccount }) => {

  const page = document.getElementById("friendsScreen");
  if (!page) return;
  const overlay = document.getElementById("friendsOverlay");
  const dialog = document.getElementById("friendsDialog");
  const banner = document.getElementById("friendInviteBanner");
  const base = document.getElementById("friendsPage");
  const panel = dialog.firstElementChild;
  const status = document.getElementById("friendsStatus");

  const active = () => overlay.open || page.classList.contains("active");
  const root = () => overlay.open ? overlay.firstElementChild : base;
  const live = () => player()?.id === owner && !!owner;
  const number = p => Number(p?.account_number);
  const esc = value => String(value ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;")
    .replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
  const uuid = value => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
  const byNumber = (list,n) => list.find(p => number(p)===Number(n));
  const when = iso => {
    const mins = Math.max(0,Math.floor((Date.now()-Date.parse(iso))/60000));
    return mins<1 ? "Just now" : mins<60 ? mins+" min ago" : mins<1440 ? Math.floor(mins/60)+" hr ago" : Math.floor(mins/1440)+" d ago";
  };
  const games = {rush:"Party Rush",climb:"The Climb",give_or_take:"Give or Take",duels:"Duel"};
  const asset = {rush:"modes/rush",climb:"modes/climb",give_or_take:"modes/estimate",duels:"navigation/duels",party:"navigation/party"};
  const img = (key,w=20) => `<img src="icons/${asset[key]||asset.party}.svg" width="${w}" height="${w}" alt="">`;
  const icons={
    private:'M6 10V7a6 6 0 0 1 12 0v3M5 10h14q2 0 2 2v8q0 2-2 2H5q-2 0-2-2v-8q0-2 2-2M12 15v2',
    search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0M16 16l6 6',
    share:'M8 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8 11l8-5M8 13l8 5',
    copy:'M9 8h10q2 0 2 2v10q0 2-2 2H9q-2 0-2-2V10q0-2 2-2ZM15 5V4q0-2-2-2H5q-2 0-2 2v10q0 2 2 2',
    friends:'M2 21v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v2 M13 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 3a4 4 0 0 1 0 7.5 M18 14a6 6 0 0 1 4 5.7V21',
    add:'M2 21v-2a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v2 M13 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M19 6v8 M15 10h8',
    plus:'M12 4v16 M4 12h16', check:'m4 12 5 5 11-11',x:'M5 5l14 14M19 5 5 19',
    clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 6v6l4 2',
    back:'M20 12H4 M11 5l-7 7 7 7', right:'m9 6 6 6-6 6',send:'M21 3 3 10l8 3 3 8 7-18ZM11 13 21 3',
    more:'M5 12h.2M12 12h.2M19 12h.2'
  }
  const ic=(key,w=18)=>`<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[key]}"/></svg>`

  const btn = (act,body,cls="action",label="",attr="") =>
    `<button type="button" class="${cls}" data-act="${esc(act)}" ${label?'aria-label="'+esc(label)+'"':""} ${attr}>${body}</button>`;
  const count = n => n ? `<span class="dotcount">${n}</span>` : "";
  const closeButton = () => btn("close",ic("x"),"box","Close");
  const empty = (title,details,actions="") => `<div class="ff-quiet"><h3>${title}</h3><p>${details}</p>${actions}</div>`;
  const face = (p,w=50) => `<span class="pf" style="--size:${w}px"><span class="rush-player-avatar" aria-hidden="true">${esc(Array.from(p.display_name||"?")[0].toUpperCase())}</span></span>`;
  const alias = p => `<span class="alias">${esc(p.display_name)}</span>`;
  const title = p => p.title ? `<span class="title">${esc(p.title)}</span>` : "";
  const info = p => `#${number(p)} · Level ${Number(p.level)||1}`;
  const presence = p => `<span class="presence ${p.presence_status==="Online"?"online":p.presence_status==="In a game"?"busy":""}">${esc(p.presence_status||"Offline")}</span>`;
  const uiTabs = [["find","Find","search"],["share","Share","share"],["recent","Recent","clock"],["requests","Requests","friends"]];
  const hub = (p_action,p_args={}) => rpc("friends_hub",{p_action,p_args});
  let owner, generation=0, sync=0, searchId=0, searchTimer, busy=false;
  let data, notices=[], duels=[], invitations=[], seats=[], matches=[], recent=null, issue="", feedback="";
  let tab="list", modal="", section="find", query="", selected=null, ask=false, changed=false;
  let picks=new Set(), lobby, request, pendingSwitch, hiddenInvite, inviteTimer, inboxRead=0;
  let lastFocus, queuedLink;
  const contacts = () => data ? [...data.friends,...data.incoming,...data.outgoing,data.me] : [];
  const find = id => byNumber([...contacts(),...(matches||[]),...(recent||[]),...invitations.map(i=>i.sender),selected].filter(Boolean),id);
  function paint(node) {
    for (const row of node.querySelectorAll("[data-card]")) {
      const p=find(row.dataset.card);
      if(!p) continue;
      const name=row.querySelector(".alias"), avatar=row.querySelector(".rush-player-avatar");
      if (!name || !avatar) continue;
      const worn=p.cosmetics||{};
      if(row.classList.contains("cover")||row.classList.contains("hero"))
        window.RushCosmetics?.applyProfile(row,name,avatar,{...worn,plate:null});
      else window.RushCosmetics?.applyRow(name,avatar,worn);
      if(avatar.dataset.portrait && avatar.firstChild?.nodeType===3)avatar.firstChild.remove();
    }
  }
  function message(text) {
    feedback=text;
    status.textContent=text;
    const target=(dialog.open?panel:root()).querySelector("[data-feedback]");
    if(target){target.textContent=text;target.hidden=!text}
  }
  const alertLine=()=>`<div class="notice" data-feedback ${feedback?"":"hidden"}>${esc(feedback)}</div>`;
  function close() {
    clearTimeout(searchTimer);
    searchId++;
    modal=""; selected=null; feedback=""; pendingSwitch=null;
    if(dialog.open) dialog.close();
    if(lastFocus) root().querySelector('[data-act="'+CSS.escape(lastFocus)+'"]')?.focus({preventScroll:true});
  }
  function leave() {
    generation++; sync++; busy=false;
    close();
    if(overlay.open) overlay.close();
    ask=changed=false;
    lastFocus=null;
    if(base.childElementCount) base.replaceChildren();
    refreshBanner();
  }
  function reset() {
    owner=null;
    leave();
    inboxRead++;
    clearTimeout(inviteTimer);
    data=null; invitations=[]; notices=[]; duels=[]; seats=[]; recent=null; matches=[]; hiddenInvite=null;
    query=""; picks.clear(); lobby=null;
    panel.replaceChildren();overlay.firstElementChild.replaceChildren();
    banner.replaceChildren();banner.hidden=true;status.textContent="";
  }
  function focusAfter(node,key) {
    if(key) node.querySelector('[data-act="'+CSS.escape(key)+'"]')?.focus({preventScroll:true});
  }
  function consent() {
    if(changed) return `<div class="name-saved"><div class="row">${ic("check")}<div><b>Name search is ${data.searchable?"on":"off"}.</b><small>Change this any time in Add friend.</small></div></div>${btn("manage","Change "+ic("right",15),"link")}</div>`;
    if(!ask) return "";
    return `<section class="name-consent" data-card="${number(data.me)}" aria-labelledby="frQuestion">
      <span class="name-lens">${face(data.me,72)}<span class="lens-icon">${ic("search")}</span></span>
      <div class="name-words"><h2 id="frQuestion">Let players find you by name?</h2>
      <p>Players can find <b class="alias">${esc(data.me.display_name)}</b> and send a request. Your number and link work either way.</p></div>
      <div class="name-pick">${btn("choice:yes",ic("search",16)+"Allow search")}${btn("choice:no",ic("private",16)+"Keep it off")}</div></section>`;
  }
  const invitation = p => invitations.find(i=>number(i.sender)===number(p));
  const duel = p => duels.find(d=>Number(d.host_account_number)===number(p));
  const choice = (p,act,body,cls,label) => btn(act+":"+number(p),body,cls,label+" "+p.display_name);
  function person(p) {
    const n=number(p), online=p.presence_status==="Online", seat=byNumber(seats,n);
    const controls=seat?btn("closeHub",seat.joined?"In party":"Invited","action quiet"):
      invitation(p)?btn("join:"+invitation(p).id,img("rush",19)+"Join party","action line turn"):
      duel(p)?btn("duelJoin:"+duel(p).match_id,img("duels",19)+"Join duel","action line turn"):
      online?choice(p,"pick",ic("add",16)+"Invite","action line small","Invite")+
        choice(p,"live",img("duels",20),"box","Challenge"):
        choice(p,"turn",ic("clock",16)+"Take turns","action quiet small turn","Take turns with");
    const id=face(p,66)+'<span class="id-copy">'+alias(p)+title(p)+'<span class="substatus">'+presence(p)+'</span></span>';
    return `<div class="person" data-card="${n}" style="--presence:${online?"#42e7c7":p.presence_status==="In a game"?"#ffcf53":"#b1bad9"}">
      ${choice(p,"profile",id,"who","View profile for")}<div class="row">${controls}${choice(p,"inspect",ic("more",17),"box manage","Manage friendship with")}</div></div>`;
  }
  function partyCard(inv) {
    const p=inv.sender;
    return `<article class="invite"><div class="cover" data-card="${number(p)}">
      ${choice(p,"profile",face(p,57)+'<span>'+alias(p)+'<span class="title">invited you to a party</span></span>',"who","View profile for")}</div>
      <div class="invite-info"><div class="row">${img(inv.mode,38)}<div><h3>${games[inv.mode]||"Private party"}</h3>
      <small>${Number(inv.players)} of 16 players · In the lobby</small></div></div>
      <div class="row">${btn("join:"+inv.id,ic("friends",17)+"Join party","action gold grow")}${btn("decline:"+inv.id,"Decline","action quiet")}</div></div></article>`;
  }
  const respond = p => choice(p,"accept",ic("check",16)+"Accept","action teal","Accept request from")+
    choice(p,"reject","Decline","action quiet","Decline request from");
  const withdraw = p => choice(p,"withdraw","Cancel request","action quiet","Cancel request to");
  function requestRow(p,incoming=true) {
    return `<div class="req" data-card="${number(p)}">${choice(p,"inspect",face(p,43)+"<span>"+alias(p)+'<small>#'+number(p)+'</small></span>',"who","Review")}
      <div class="actions">${incoming?respond(p):withdraw(p)}</div></div>`;
  }
  function requests(){
    const group=(list,incoming)=>`<div class="panel"><h2 class="subhead">${incoming?"Received":"Sent"} · ${list.length}</h2>
      ${list.map(p=>requestRow(p,incoming)).join("")||"<small>No pending requests.</small>"}</div>`;
    return '<div class="ff-dual">'+group(data.incoming,true)+group(data.outgoing,false)+'</div>';
  }
  const duelCard = d => `<section class="panel stack"><h3>${esc(d.host_display_name)} invited you to a duel</h3>
    <small>Live · ${Number(d.duration_seconds)} seconds</small><div class="actions">
    ${btn("duelJoin:"+d.match_id,"Join duel","action gold")}${btn("duelDecline:"+d.match_id,"Decline","action quiet")}</div></section>`;
  function notifications(){
    const rows=notices.filter(n=>n.notification_type!=="party_invite"||!invitations.some(i=>i.id===n.data?.invitation));
    const actions=btn("mark","Mark all read","link")+btn("settings","Notification settings","action quiet");
    return `<div class="stack wideList">${invitations.map(partyCard).join("")}${duels.map(duelCard).join("")}
      <section class="panel"><div class="controls apart"><h2>Recent activity</h2>${actions}</div>
      ${rows.map(n=>`<div class="checkline"><span class="grow"><b>${n.read_at?"":"• "}${esc(n.title)}</b>
        <small>${esc(n.body)} · ${when(n.created_at)}</small></span>${btn("notice:"+n.notification_id,n.data?.challenge?"Play":n.data?.duel?"Join":"View","action line")}</div>`).join("")||"<small>No recent activity.</small>"}</section></div>`;
  }
  function discovery(){
    const links=btn("section:share",ic("share",17)+"Share profile","action line")+
      btn("section:recent",ic("clock",17)+"Recent players","action quiet");
    const privacy=btn("manage",ic(data.searchable?"search":"private",17)+
      "Name search is "+(data.searchable?"on":"off")+ic("right",16),"link");
    return `<aside class="discovery" aria-label="Your friend details">
      <div class="ff-idbox">${myCard()}<div class="shortcuts">${links}</div>
        ${ask||changed?"":privacy}</div>
      ${consent()}</aside>`;
  }
  function overview(){
    const side=[invitations[0]&&partyCard(invitations[0]),
      data.incoming[0]&&'<section class="panel"><h2 class="subhead only-desk">Friend request</h2>'+requestRow(data.incoming[0])+'</section>',
      !invitations.length&&duels[0]&&duelCard(duels[0])].filter(Boolean).join("");
    const list=data.friends.slice().sort((a,b)=>["Online","In a game","Offline"].indexOf(a.presence_status)-["Online","In a game","Offline"].indexOf(b.presence_status));
    const online=list.filter(p=>p.presence_status==="Online").length;
    const host=btn("pick",ic("plus",16)+(lobby?.scope?"Invite friends":"Create party"),"action gold");
    const roster=list.length?`<section class="panel roster"><div class="roster-top"><div class="row"><h2>${list.length} friend${list.length===1?"":"s"}</h2>
      <span class="presence ${online?"online":""}">${online} online</span></div>${host}</div>${list.map(person).join("")}</section>`
      :'<div class="panel">'+empty("Who do you play with?","Find someone by name or number, share your profile or add a recent opponent.",btn("add","Add friend","action teal"))+'</div>';
    // Keep the roster in place as invitations and requests arrive or expire.
    if(!side&&list.length&&!lobby)return '<div class="columns">'+roster+discovery()+'</div>';
    return consent()+'<div class="columns '+(side?"":"one")+'">'+roster+(side?'<aside class="rail">'+side+'</aside>':"")+'</div>';
  }
  function render(focus){
    if(!active()||!live()) return;
    const node=root();
    const key=focus||(node.contains(document.activeElement)?document.activeElement.dataset.act:null);
    const alerts=notices.filter(n=>!n.read_at&&!["party_invite","friend_request","live_duel_invite"].includes(n.notification_type)).length;
    const tabs=[["list","Overview",0],["requests","Requests",data?.incoming.length],["notices","Notifications",invitations.length+duels.length+alerts]]
      .map(([k,label,n])=>btn("tab:"+k,label+count(n),k===tab?"current":"",label,'aria-pressed="'+(k===tab)+'"')).join("");
    const content=!data?empty("Friends",issue||"Loading friends…",issue?btn("retry","Try again"):""):
      tab==="list"?overview():tab==="requests"?requests():notifications();
    node.innerHTML=`<div class="heading"><div class="head-title">${overlay.open?btn("closeHub",ic("back"),"box","Back to party"):""}<h1>Friends</h1></div>
      <div class="tabs" role="group" aria-label="Friends sections">${tabs}</div>${data?btn("add",ic("add",17)+"Add friend","action line"):""}</div>
      ${alertLine()}${content}`;
    paint(node);
    focusAfter(node,key);
  }
  function result(p,game=false){
    const labels=`<span class="ff-labels">${alias(p)}<span class="ff-id">${info(p)}</span>
      ${game?`<span class="ff-game">${img(p.mode,18)}${games[p.mode]||"Party"} · ${when(p.played)}</span>`:title(p)}</span>`;
    const n=number(p), label=byNumber(data.friends,n)?"Friends":byNumber(data.incoming,n)?"Review":byNumber(data.outgoing,n)?"Sent":"Add";
    return `<div class="ff-result" data-card="${n}">${choice(p,"inspect",face(p,54)+labels,"who","View #"+n)}
      ${choice(p,"inspect",label==="Add"?ic("add",16)+label:label,label==="Add"?"action line":"action quiet",label+" #"+n)}</div>`;
  }
  function results(){
    if(!query.trim())return empty("Find a player","Enter a name or an account number.");
    if(issue)return empty("Player search",esc(issue));
    if(matches===null)return "<small>Searching…</small>";
    if(!matches.length)return empty("No players found","Check the spelling or try their full account number.");
    return `<div class="ff-heading apart"><h3>${matches.length} player${matches.length===1?"":"s"}</h3>
      <span class="ff-sub">Check the account number</span></div>`+matches.map(p=>result(p)).join("");
  }
  const link=()=> "https://playtriviarush.com/?friend="+data.link;
  const myCard=()=>`<div class="cover" data-card="${number(data.me)}">${face(data.me,57)}
    <div><strong>${alias(data.me)}</strong><small>Your number · #${number(data.me)}</small></div></div>`;
  function finder(){
    if(section==="requests")return requests();
    if(section==="recent")return issue?empty("Recent players",esc(issue),btn("section:recent","Retry")):
      !recent?"<small>Loading recent games…</small>":recent.length?'<h3 class="ff-heading">Recently played with</h3><div class="ff-recent">'+recent.map(p=>result(p,true)).join("")+"</div>":
      empty("No recent players","Players from completed games in the last 30 days will appear here.");
    if(section==="share"){
      const qr=window.qrcode(0,"M");
      qr.addData(link());qr.make();
      return `<div class="ff-grid ff-share"><div class="ff-idbox">${myCard()}<div class="ff-qr" aria-label="Scan to open my player card">${qr.createSvgTag({scalable:true})}</div></div>
        <div class="ff-col"><h3>Share my profile</h3><p>Anyone with this link can see your player card and send a request. You choose who to accept.</p>
        <textarea rows="2" readonly name="shareLink" aria-label="Friend link">${esc(link())}</textarea>
        ${btn("copy",ic("copy",17)+"Copy link","action teal")}
        ${navigator.share?btn("share",ic("share",17)+"Share","action line"):""}<small role="status" id="copyResult"></small></div></div>`;
    }
    return `<div class="ff-grid">
      <div class="ff-col"><div class="ff-find">${ic("search",20)}
        <input name="friendSearch" placeholder="Name or account number" aria-label="Name or account number" maxlength="40" autocapitalize="off" autocomplete="off" spellcheck="false">
        ${btn("clear",ic("x",17),"","Clear search")}</div><div id="ffResults" aria-live="polite">${results()}</div></div>
      <div class="ff-col"><div class="ff-idbox">${myCard()}<div class="ff-cta">${btn("section:share",ic("share",17)+"Share my profile","action teal")}</div></div>
        <div class="ff-rule">${btn("privacy",'Find me by name<span class="ff-track"><i></i></span>',"ff-toggle","Find me by name",'role="switch" aria-checked="'+data.searchable+'" aria-describedby="frPrivacy"')}
        <small id="frPrivacy">${data.searchable?"On. Players can search for your name or use your number or link.":"Off. Players can still use your number, your link or a game you played together."}</small></div>
      </div></div>`;
  }
  function details(p){
    const n=number(p), incoming=byNumber(data.incoming,n), sent=byNumber(data.outgoing,n), friend=byNumber(data.friends,n);
    const actions=incoming?respond(p):sent?withdraw(p):friend?
      choice(p,"profile","View profile","action teal","View profile for")+choice(p,"remove","Remove friend","action quiet","Remove"):
      choice(p,"send",ic("send",17)+"Send friend request","action teal","Send a friend request to");
    return `<div class="ff-center"><div class="hero" data-card="${n}">${face(p,80)}<strong>${alias(p)}</strong><small>${info(p)}</small>${title(p)}</div>
      <p class="ff-viewer">${incoming?"They sent you a friend request.":sent?"Waiting for a response.":friend?"You’re already friends.":"Check the name and number before sending."}</p>
      <div class="ff-actions">${actions}</div></div>`;
  }
  function sheet(focus){
    const add=modal==="add", detail=!!selected;
    const heading=add?(detail?"Player details":"Add a friend"):modal==="confirm"?"Leave this lobby?":modal==="remove"?"Remove friend?":lobby?.scope?"Invite friends":"Create a party";
    let content="",nav="";
    if(add){
      if(!detail)nav='<div class="ff-nav" role="group" aria-label="Add friend options">'+uiTabs.map(([k,label,icon])=>btn("section:"+k,ic(icon,17)+label+(k==="requests"?count(data.incoming.length):""),"",label,'aria-pressed="'+(k===section)+'"')).join("")+"</div>";
      content=detail?details(selected):finder();
    }else if(modal==="confirm"){
      content=`<div class="stack"><p>${lobby?.scope?"You’ll leave your current private party.":"You’ll leave the Discord lobby."} ${esc(pendingSwitch.label)}</p>
        <div class="actions">${btn("close","Stay here","action quiet")}${btn("switch","Leave & continue","action gold")}</div></div>`;
    }else if(modal==="remove"){
      content='<div class="stack"><p>Remove '+esc(selected.display_name)+' from your friends?</p><div class="actions">'+btn("close","Cancel","action quiet")+btn("removeYes","Remove","action danger")+"</div></div>";
    }else{
      const choices=data.friends.filter(p=>!byNumber(seats,number(p)));
      content=choices.length?`<div class="stack"><p>${lobby?.scope?"Invite more friends to this lobby.":lobby?"Choose friends for a private party. You’ll confirm before leaving Discord.":"Choose one or more friends to invite."}</p>
        <div class="picks">${choices.map(p=>`<div data-card="${number(p)}">${btn("select:"+number(p),face(p,38)+'<span class="grow">'+alias(p)+'</span>'+presence(p)+'<span class="tick">'+(picks.has(number(p))?ic("check",16):"")+"</span>","pick",p.display_name,'aria-pressed="'+picks.has(number(p))+'"')}</div>`).join("")}</div>
        ${btn("invite",ic("send",17)+(lobby?.scope?"Send invitations":"Create & invite")+" ("+picks.size+")","action gold","",picks.size?"":"disabled")}</div>`:
        empty(data.friends.length?"Everyone’s invited":"No friends yet","Add a friend to play together.",btn("add","Add friend","action line"));
    }
    panel.innerHTML=`<div class="sheet ${add?"ff-panel":""}"><div class="${add?"ff-head":""}"><div class="apart">
      <div class="row">${add&&detail?btn("back",ic("back"),"box","Back"):img("party",32)}<h2 id="friendsDialogTitle">${heading}</h2></div>${closeButton()}</div>${nav}</div>
      <div class="${add?"ff-content":"stack"}">${alertLine()}${content}</div></div>`;
    dialog.classList.toggle("wide",add);
    if(!dialog.open)dialog.showModal();
    paint(panel);
    const field=panel.querySelector("[name=friendSearch]");
    if(field)field.value=query;
    focusAfter(panel,focus||"close");
  }
  function setInvites(list) {
    invitations=list.filter(i=>i.sender && uuid(i.id) && Date.parse(i.expires)>Date.now());
    clearTimeout(inviteTimer);
    if(invitations.length) inviteTimer=setTimeout(()=>{
      setInvites(invitations);
      if(active()&&data)render();
      if(live())void updateBadge();
    },Math.max(100,Math.min(...invitations.map(i=>Date.parse(i.expires)))-Date.now()+50));
    refreshBanner();
  }
  function refreshBanner() {
    const inv=invitations.find(x=>x.id!==hiddenInvite);
    const safe=document.querySelector("#startScreen.active,#leaderboardScreen.active,#socialScreen.active");
    banner.hidden=!inv||!safe||party?.isActive()||!!document.querySelector("dialog[open]")||document.hidden||!live();
    if(banner.hidden)return;
    banner.innerHTML=`<div class="banner apart" data-card="${number(inv.sender)}">
      <div class="row">${face(inv.sender,42)}<div>${alias(inv.sender)}<small>Invited you to ${games[inv.mode]||"a party"}</small></div></div>
      <div class="controls">${btn("join:"+inv.id,"Join party","action gold small")}${btn("later:"+inv.id,"Later","action quiet small")}</div></div>`;
    paint(banner);
  }
  async function inbox() {
    const id=player()?.id;
    if(!id||document.hidden)return;
    const turn=++inboxRead;
    const {data:list,error}=await hub("inbox");
    if(turn!==inboxRead||player()?.id!==id||error||!Array.isArray(list))return;
    if(owner&&owner!==id)return;
    owner=id;
    setInvites(list);
  }
  async function load(first=false) {
    const pass=++sync;
    const [main,liveDuels,events,room]=await Promise.all([
      hub("dashboard"),rpc("get_duel_invitations",{}),rpc("get_notifications",{p_limit:30}),
      lobby?.scope?hub("lobby",{scope:lobby.scope}):{data:[]}
    ]);
    if(!live()||!active()||pass!==sync)return false;
    if(main.error||!main.data?.me||room.error){
      issue="Couldn’t load your friends. Try again.";
      if(data) message(issue); else render();
      return false;
    }
    data=main.data;
    duels=Array.isArray(liveDuels.data)?liveDuels.data:[];
    notices=Array.isArray(events.data)?events.data:[];
    seats=room.data||[];
    inboxRead++;
    setInvites(data.invites);
    if(first){
      const initial=await hub("settings",{choice:"first"});
      if(!live()||!active()||pass!==sync)return false;
      ask=initial.data?.ask===true;
      if(!initial.error&&initial.data)data.searchable=initial.data.searchable===true;
    }
    if(liveDuels.error||events.error)feedback="Some invitations or notifications couldn’t be loaded.";
    render();
    return true;
  }
  async function open(view="list",token=null){
    if(!player()){
      queuedLink=token;
      openAccount();
      return;
    }
    const current=party?.friendLobby();
    if(party?.isActive()&&!current)return;
    if(owner&&owner!==player().id) reset();
    owner=player().id;
    const turn=++generation;
    lobby=current; tab=view==="pick"?"list":view;
    issue=feedback=query="";data=null;matches=[];recent=null;selected=null;changed=ask=false;
    if(current){
      if(!overlay.open)overlay.showModal();
    }else show(page);
    render();
    if(!await load(tab==="list"&&!token&&view!=="pick")||turn!==generation)return;
    if(view==="pick"){pick();return}
    if(!token)return;
    const result=await hub("search",{kind:"link",query:token});
    if(turn!==generation||!live()||!active())return;
    if(!result.data?.[0]){message("This shared player card is unavailable.");return}
    section="find";modal="add";selected=result.data[0];sheet();
  }
  async function refresh(){
    if(!player()||document.hidden||busy)return;
    if(active()){
      if(data&&!modal)await load();
    }else if(!document.querySelector("#gameScreen.active,#countdownScreen.active,#duelGameScreen.active,#duelWaitingScreen.active")) await inbox();
  }
  function linkIntent(){
    const url=new URL(location.href);
    const token=url.searchParams.get("friend")||queuedLink;
    if(!uuid(token))return false;
    if(player()){
      queuedLink=null;
      url.searchParams.delete("friend");history.replaceState({},"",url);
    }
    void open("list",token);
    return true;
  }
  function lookup(){
    clearTimeout(searchTimer);
    const turn=++searchId;
    const value=query.trim();
    const update=()=>{
      const out=panel.querySelector("#ffResults");
      if(!out)return;
      out.innerHTML=results();
      paint(out);
    };
    issue="";matches=[];
    if(!value){update();return}
    if(value.replace(/^#/,"")===String(number(data.me))){
      issue="That’s your own account.";update();return;
    }
    if(value.length<3&&!/^#?\d+$/.test(value)){
      issue="Enter at least 3 letters or a full account number.";update();return;
    }
    matches=null;update();
    searchTimer=setTimeout(async()=>{
      const res=await hub("search",{query:value});
      if(turn!==searchId||!live()||!dialog.open)return;
      issue=res.error?"Search unavailable. Try again.":res.data?.status==="slow"?"Wait a minute before searching again.":"";
      matches=Array.isArray(res.data)?res.data:[];
      update();
    },300);
  }
  function pick(n){
    request=crypto.randomUUID();
    picks=new Set(n?[n]:[]);
    selected=null;modal="pick";sheet();
  }
  async function tabTo(name){
    section=name;modal="add";selected=null;issue="";
    sheet("section:"+name);
    if(name==="find"&&query)lookup();
    if(name!=="recent"||recent)return;
    const turn=generation;
    const res=await hub("recent");
    if(!live()||turn!==generation||section!==name||modal!=="add"||selected)return;
    if(!Array.isArray(res.data))issue="Couldn’t load recent games.";
    else recent=res.data;
    sheet("section:recent");
  }
  function confirmSwitch(action,label) {
    if(!lobby)return action();
    pendingSwitch={action,label};selected=null;modal="confirm";sheet();
  }
  function leaveLobby(){
    if(!lobby)return true;
    if(!party.exitFriendLobby(lobby))return false;
    lobby=null;return true;
  }
  async function playRoom(kind,id){
    const fromLobby=lobby;
    const creating=kind==="invite";
    const turn=generation;
    const res=await hub(kind,creating?{request,scope:fromLobby?.scope,accounts:[...picks]}:{id});
    if(!live()||turn!==generation)return;
    if(res.error||res.data?.status||!res.data) {
      const problem=res.data?.status==="slow"?"Please wait a minute and try again.":creating?
        "Couldn’t invite those players. Check the lobby and your friends list.":"Party unavailable. It may have started, filled up or expired.";
      if(!creating){
        setInvites(invitations.filter(i=>i.id!==id));
        if(!active())await open("notices");
        else await load();
        close();
      }
      message(problem);return;
    }
    if(creating&&fromLobby?.scope){
      close();await load();message("Invitations sent to this lobby.");return;
    }
    const room=creating?res.data.room:res.data;
    if(!room?.scope||!party.enterFriendRoom(room,fromLobby)){
      message("Your lobby changed. Check Party before trying again.");return;
    }
    setInvites(invitations.filter(i=>i.id!==id));
    if(page.classList.contains('active'))returnHome();
    leave();void updateBadge();
  }
  async function perform(action,arg){
    const n=Number(arg),p=Number.isFinite(n)?find(n):null;
    const version=generation;
    const current=()=>version===generation&&live();
    const fail=()=>message("Couldn’t complete that action. Refresh and try again.");
    const renew=async note=>{
      if(!current())return;
      if(!await load()||!current())return;
      if(modal==="add")sheet("section:"+section);
      message(note);void updateBadge();
    };
    switch(action){
      case "close":close();return;
      case "closeHub":leave();return;
      case "later":hiddenInvite=arg;refreshBanner();return;
      case "retry":return load(tab==="list");
      case "tab":tab=arg;ask=changed=false;render("tab:"+tab);return;
      case "choice":case "privacy":{
        const value=action==="privacy"?!data.searchable:arg==="yes";
        const res=await hub("settings",{choice:value?"yes":"no"});
        if(!current())return;
        if(res.error||res.data?.searchable!==value)return fail();
        ask=false;data.searchable=value;changed=action==="choice";
        render("manage");
        if(dialog.open)sheet("privacy");
        status.textContent="Name search is "+(value?"on.":"off.");
        return;
      }
      case "manage":case "add":
        ask=changed=false;query="";matches=[];render();await tabTo("find");
        if(action==="manage")focusAfter(panel,"privacy");
        return;
      case "section":return tabTo(arg);
      case "clear":{
        const input=panel.querySelector("[name=friendSearch]");
        query=input.value="";input.focus();lookup();return;
      }
      case "back":selected=null;sheet("section:"+section);return;
      case "copy":case "share":{
        if(action==="share"){
          try{await navigator.share({title:"Trivia Rush",url:link()});return}
          catch(error){if(error.name==="AbortError")return}
        }
        try{await navigator.clipboard.writeText(link());if(current())message("Profile link copied.")}
        catch{
          if(!current())return;
          const field=panel.querySelector("[name=shareLink]");
          field?.focus();field?.select();message("Link selected. Use Copy on your device.");
        }
        return;
      }
      case "profile":case "inspect":
        if(!p)return;
        if(action==="profile"){
          close();profiles.open({origin:"friends",account:n,name:p.display_name});return;
        }
        selected=p;modal="add";sheet();return;
      case "remove":modal="remove";selected=p;sheet();return;
      case "removeYes":{
        const item=byNumber(data.friends,number(selected));
        if(!item)return;
        const res=await rpc("remove_friend",{p_friend_id:item.player_id});
        if(!current())return;
        if(!res.data)return fail();
        close();return renew("Friend removed.");
      }
      case "send":case "accept":case "reject":case "withdraw":{
        if(!p)return;
        const req=byNumber(action==="withdraw"?data.outgoing:data.incoming,n);
        if(action!=="send"&&!req)return;
        const res=action==="send"?await rpc("send_friend_request",{p_account_number:n}):
          action==="withdraw"?await hub("withdraw",{id:req.friendship_id}):
          await rpc("respond_friend_request",{p_friendship_id:req.friendship_id,p_accept:action==="accept"});
        if(!current())return;
        if(res.error||res.data===false||res.data?.ok===false)return fail();
        if(action==="send")void dispatch("friend-request");
        selected=null;
        if(modal==="add")section="requests";
        return renew(({send:"Request sent.",accept:"Friend added.",reject:"Request declined.",withdraw:"Request cancelled."})[action]);
      }
      case "pick":pick(n);return;
      case "select":
        if(picks.has(n))picks.delete(n);
        else if(picks.size>=15)return message("Choose up to 15 friends.");
        else picks.add(n);
        sheet("select:"+n);return;
      case "switch":return pendingSwitch.action();
      case "invite":
        if(!picks.size)return;
        if(lobby?.scope)return playRoom("invite");
        return confirmSwitch(()=>playRoom("invite"),"Create a private party and invite your friends?");
      case "join":
        if(!invitations.some(i=>i.id===arg))return;
        return confirmSwitch(()=>playRoom("join",arg),"Join your friend’s party?");
      case "decline":case "duelDecline":{
        const res=await hub(action==="decline"?"decline":"decline_duel",{id:arg});
        if(!current())return;
        if(res.error)return fail();
        return renew("Invitation declined.");
      }
      case "duelJoin":case "live":case "turn":{
        const invitation=duels.find(d=>d.match_id===arg);
        return confirmSwitch(()=>{
          if(!leaveLobby())return fail();
          leave();
          if(invitation)return joinDuel(invitation.room_code);
          if(p)challenge(n,action==="live"?"live":"turn_based");
        },"Continue to Duels?");
      }
      case "mark":
        if((await rpc("mark_notification_read",{p_notification_id:null})).error)return fail();
        return renew("All notifications marked as read.");
      case "settings":return settings();
      case "notice":{
        const notice=notices.find(item=>item.notification_id===arg);
        if(!notice)return;
        if(notice.data?.duel||notice.data?.challenge)return confirmSwitch(()=>{
          if(!leaveLobby())return fail();
          leave();return openNotice(notice);
        },"Open this challenge?");
        if(!notice.read_at)await rpc("mark_notification_read",{p_notification_id:arg});
        if(!current())return;
        if(notice.notification_type==="friend_request")tab="requests";
        return renew(notice.notification_type==="party_invite"?"This invitation is no longer active.":"");
      }
    }
  }

  async function handle(event) {
    const target=event.target.closest("[data-act]");
    if(!target||target.disabled||busy||!live())return;
    if(!dialog.open)lastFocus=target.dataset.act;
    const [action,arg]=target.dataset.act.split(":");
    const start=generation;
    busy=true;feedback="";
    target.setAttribute("aria-busy","true");
    try{await perform(action,arg)}
    catch(error){
      if(start===generation&&live())message("Couldn’t complete that action. Please try again.");
    }finally{
      target.removeAttribute("aria-busy");
      busy=false;
    }
  }
  for(const node of [page,overlay,dialog,banner])node.addEventListener("click",handle);
  dialog.addEventListener("input",e=>{
    if(e.target.name==="friendSearch"){query=e.target.value;lookup()}
  });
  dialog.addEventListener("keydown",e=>{
    if(e.key==="Enter"&&e.target.name==="friendSearch"){
      e.preventDefault();panel.querySelector("#ffResults button")?.focus();
    }
  });
  for(const node of [dialog,overlay])node.addEventListener("cancel",e=>{
    e.preventDefault();
    if(!busy)(node===dialog?close:leave)();
  });
  document.getElementById("partyFriendPicker")?.addEventListener("click",()=>void open("pick"));
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refresh()});
  document.addEventListener("trivia-rush:party-page",refreshBanner);
  new MutationObserver(()=>{
    if(overlay.open&&!party?.friendLobby())leave();
    refreshBanner();
  }).observe(document.body,{subtree:true,attributes:true,attributeFilter:["open","data-phase"]});
  return {open, reset, refresh, linkIntent, screenChanged(screen){
    if(screen!==page&&base.childElementCount)leave();
    refreshBanner();
  }};
};
