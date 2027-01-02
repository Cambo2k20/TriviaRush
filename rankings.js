// The leaderboard is read-only. Only the game services determine rank and eligibility.
;(() => {
  'use strict'
  const byId = id => document.getElementById(id)
  const el = (tag, cls, text) => {
    const node = document.createElement(tag)
    node.className = cls
    if (text != null) node.textContent = text
    return node
  }
  const button = (cls, text, action, label) => {
    const node = el('button', cls, text)
    node.type = 'button'
    if (label) node.setAttribute('aria-label',label)
    node.addEventListener('click',action)
    return node
  }
  const image = name => {
    const icon = el('img','rk-icon')
    icon.src = 'icons/navigation/'+name+'.svg'
    icon.alt = ''
    return icon
  }
  const modes = {dailies:'Dailies',solo:'Solo',party:'Party',duels:'Duels'}
  const periods = {all:'All time',week:'This week',today:'Today'}
  const formats = {all:'All Duels',live:'Live',turn_based:'Turn-based'}
  const dailyModes = {trivia:'Daily Trivia',estimate:'Give or Take'}
  const scopes = {global:'Global',friends:'Friends',server:'Server'}
  const defaults = {mode:'solo',scope:'global',period:'all',category:'overall',format:'all',daily:'trivia'}
  const number = n => n == null || !Number.isFinite(Number(n)) ? '—' : Number(n).toLocaleString('en-GB')
  const percent = n => n == null ? '—' : number(n)+'%'
  const validRank = n => Number.isSafeInteger(n) && n > 0
  const pageSize = 5
  const read = key => {
    try { return JSON.parse(localStorage.getItem(key)) || {} } catch { return {} }
  }
  const write = (key,value) => {
    try { localStorage.setItem(key,JSON.stringify(value)) } catch { /* Private storage may be disabled. */ }
  }
  function change(from,to,mini=false) {
    const d = from-to
    const node = el('span','rk-change '+(d>0?'rk-up':d<0?'rk-down':'rk-flat'))
    node.textContent = d ? (d>0?'↑ ':'↓ ')+Math.abs(d)+(mini?'':Math.abs(d)===1?' place':' places') : mini?'–':'Unchanged'
    const words = d ? (d>0?'Up ':'Down ')+Math.abs(d)+(Math.abs(d)===1?' place':' places') : 'Unchanged'
    node.setAttribute('aria-label',words+(mini?' since last visit':''))
    return node
  }
  function impactLine(title,from,to) {
    const line=el('span','rk-line')
    const copy=el('span','rk-event')
    copy.append(el('small','',title),el('b','',validRank(from)?'#'+from+' → #'+to:'#'+to))
    line.append(copy)
    if(validRank(from))line.append(change(from,to))
    return line
  }

  window.createRushRankings = ({rpc,context,applySoloFilters,closeMenu,profiles,discordName}) => {
    const screen=byId('leaderboardScreen')
    if(!screen)return null
    const card=screen.querySelector('.leaderboard-card')
    const title=byId('leaderboardTitle'),status=byId('leaderboardStatus')
    const back=byId('closeLeaderboardButton'),panel=screen.querySelector('.leaderboard-filter-panel')
    const host=el('div','rk-host'),toolbar=el('div','rk-toolbar')
    const options=el('div','rk-options'),summary=byId('leaderboardFilterSummary')
    const impacts=new Map()
    let data, selection, route, version=0, mounted=false, active=false, compact=false, view, selected
    let history={},session={},prior={},currentKey='',saved,accountKey='',filtersOwner
    const userKey=()=>context().owner?'rush.rankings.1.'+context().owner:''
    const mainBoard=()=>selection.mode==='solo'||selection.mode==='duels'
    const byWins=()=>selection.mode==='duels'||selection.mode==='party'
    const formatScore=p=>number(p.value)+(byWins()?(p.value===1?' win':' wins'):'')
    const topic=()=>context().categories.find(c=>c.id===selection.category)?.label || 'Overall'
    function clean(v) {
      const f={...defaults}
      for(const [k,choices] of Object.entries({mode:modes,scope:scopes,period:periods,format:formats,daily:dailyModes}))
        if(Object.hasOwn(choices,v?.[k]))f[k]=v[k]
      if(context().categories.some(c=>c.id===v?.category))f.category=v.category
      if(f.scope==='server'&&(!['dailies','party'].includes(f.mode)||!context().guild))f.scope='global'
      return f
    }
    const caption=()=>({
      solo:topic()+' · '+periods[selection.period],duels:formats[selection.format],
      dailies:dailyModes[selection.daily]+' · Today',party:'Party Rush · This week'
    })[selection.mode]+' · '+scopes[selection.scope]
    const boardKey=day=>{
      const f=selection
      const period=f.mode==='solo'?f.period:f.mode==='party'?'week':f.mode==='dailies'?'today':'all'
      let windowId='all'
      if(period!=='all'){
        const date=new Date(day+'T00:00:00Z')
        if(!Number.isFinite(date.getTime()))return ''
        if(period==='week')date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7)
        windowId=date.toISOString().slice(0,10)
      }
      const scope=f.scope==='server'?context().guild:f.scope
      return [f.mode,scope,period,windowId,f.mode==='solo'?f.category:f.mode==='duels'?f.format:f.mode==='party'?'rush':f.daily].join('/')
    }
    // Keep the previous visit fixed while swapping filters, drilling down or paging.
    // No names, scores, portraits or private server aliases are persisted.
    function remember(d) {
      currentKey=boardKey(d.day)
      prior={}
      if(!currentKey||!accountKey||!context().permanent||d.failed)return
      prior=history[currentKey]||{}
      const next=session[currentKey]??={}
      for(const p of d.rows){
        const id=p.mine?'self':p.account
        if(id&&validRank(p.rank))next[id]=p.rank
      }
      if(!d.me)delete next.self
      if(d.seenAt)next.visited=d.seenAt
      const recent={...history}
      for(const [key,places] of Object.entries(session)){
        delete recent[key]
        recent[key]=places
      }
      const compactHistory=Object.fromEntries(Object.entries(recent).slice(-24).map(([key,rows])=>
        [key,Object.fromEntries(Object.entries(rows).slice(-120))]))
      write(accountKey+'.places',compactHistory)
    }
    function mount(){
      if(mounted)return
      mounted=true
      screen.classList.add('rk-ready')
      title.textContent='Rankings'
      const header=screen.querySelector('.leaderboard-header')
      const nav=el('div','rk-navigation')
      header.replaceChildren(title,back)
      panel.querySelector('.leaderboard-filter-group').hidden=true
      toolbar.append(header,options,panel)
      nav.append(toolbar,status,summary)
      card.replaceChildren(nav,host)
      screen.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&view&&!e.defaultPrevented&&!e.target.closest('.leaderboard-category-select-wrap')){
          e.preventDefault()
          detail(null)
        }
      })
    }
    function switcher(values,key,node){
      node.replaceChildren()
      for(const [id,text] of Object.entries(values)){
        const b=button('rk-option',text,()=>choose(key,id))
        b.dataset.choice=key+'-'+id
        b.setAttribute('aria-pressed',String(selection[key]===id))
        node.append(b)
      }
      return node
    }
    function choose(key,id) {
      if(selection[key]===id)return
      const source=route?.linked && key==='mode'?saved:selection
      select({...source,[key]:id})
      card.querySelector('[data-choice="'+key+'-'+id+'"],select[data-filter="'+key+'"]')?.focus({preventScroll:true})
    }
    function picker(values,key,label){
      const wrap=el('label','rk-picker')
      const select=el('select','')
      select.dataset.filter=key
      select.setAttribute('aria-label',label)
      for(const [id,text] of Object.entries(values))select.add(new Option(text,id,false,id===selection[key]))
      select.addEventListener('change',()=>choose(key,select.value))
      if(key==='mode')wrap.append(image(selection.mode))
      wrap.append(el('span','',values[selection[key]]),el('span','rk-downmark','⌄'),select)
      return wrap
    }
    function select(next){
      selection=clean(next)
      if(route)route.linked=false
      saved={...selection}
      if(accountKey)write(accountKey,{...saved,compact})
      closeMenu()
      controls()
      return load()
    }
    function controls(){
      options.replaceChildren(picker(modes,'mode','Ranking mode'))
      const f=selection
      back.textContent=route?.mode==='dailies'?'← Dailies':route?'← Results':'← Back'
      panel.hidden=f.mode!=='solo'
      const scope=el('div','rk-switch')
      scope.setAttribute('role','group')
      scope.setAttribute('aria-label','Leaderboard scope')
      const hasServer=['dailies','party'].includes(f.mode)&&context().guild
      options.append(switcher(hasServer?scopes:{global:'Global',friends:'Friends'},'scope',scope))
      if(f.mode==='duels')options.append(picker(formats,'format','Duel format'))
      if(f.mode==='dailies')options.append(picker(dailyModes,'daily','Daily mode'))
      panel.querySelector('.rk-picker')?.remove()
      if(f.mode==='solo')panel.prepend(picker(periods,'period','Ranking period'))
      applySoloFilters(f.period,f.category)
      summary.textContent=caption()
    }
    function open(source){
      mount()
      active=true
      filtersOwner=context().owner
      accountKey=userKey()
      const v=accountKey?read(accountKey):{}
      saved=clean(v)
      history=accountKey?read(accountKey+'.places'):{}
      session={}
      route=source?{...source,linked:true}:null
      compact=v.compact===true
      selection=source?clean(source):{...saved}
      controls()
      return load()
    }
    function leave(){
      if(!active)return
      active=false
      version++
      data=selected=route=view=null
      host.replaceChildren()
      status.textContent=''
      closeMenu()
    }
    function reset(){
      leave()
      impacts.clear()
      for(const id of ['soloRankImpact','duelRankImpact']){
        const slot=byId(id)
        if(slot){slot.replaceChildren();slot.hidden=true}
      }
      history=session=prior={}
      accountKey=''
    }
    function row(r,i){
      const account=r.account_number
      const kind=selection.mode
      const mine=!!(r.is_current_player||r.you||r.is_you||(account&&Number(account)===Number(context().account)))
      const p={slot:r.slot??i,name:r.display_name||r.name||'Player',rank:Number(r.leaderboard_rank??r.rank),
        account,mine,raw:r,look:kind==='party'?r.look:null,title:r.title||'',tied:r.tied===true}
      if(kind==='solo'){
        p.value=r.high_score
        p.stats={'Games':number(r.games_played),'Accuracy':percent(r.accuracy_percent),'Best streak':number(r.best_streak)}
        p.note=p.stats.Accuracy+' accuracy'
      }else if(kind==='duels'){
        p.value=r.wins
        p.stats={'Record':number(r.wins)+'W '+number(r.losses)+'L '+number(r.draws)+'D','Win rate':r.is_provisional?'Provisional':percent(r.win_rate),'Duel points':number(r.total_duel_score)}
        p.note=r.is_provisional?'Provisional':percent(r.win_rate)+' wins'
      }else if(kind==='dailies'){
        const trivia=selection.daily==='trivia'
        p.value=r.points
        p.stats={[trivia?'Correct':'Exact']:number(r.correct_count)+' / 5','Max score':trivia?'600':'5,000'}
        p.note=p.stats[trivia?'Correct':'Exact']+(trivia?' correct':' exact')
      }else{
        p.value=r.wins
        p.stats={'Games':number(r.games),'Round diff.':number(r.diff),'Points / Q':number(r.average)}
        p.note=p.stats['Round diff.']+' round diff.'
      }
      return p
    }
    function normalise(payload,requested,limit,personal,failed=false){
      const rows=payload.rows.map(row)
      const me=rows.find(p=>p.mine)|| (personal?row({...personal,slot:-1,is_current_player:true},-1):null)
      const remote=Number.isInteger(payload.total)
      const total=remote?payload.total:rows.length
      const split=!remote&&limit&&total>limit
      const count=split?limit:total
      const near=me&&me.slot>=0&&me.slot<count&&!split
      const start=remote?payload.start:Math.max(0,Math.min(requested??(near?me.slot-2:0),Math.max(0,count-(requested==null?5:1))))
      const leaders=rows.filter(p=>p.rank<=3&&p.slot<(limit||5)).slice(0,4)
      const rivals=rows.filter(p=>!p.mine)
      if(me)me.tied ||= rivals.some(p=>p.rank===me.rank)
      const rival=near?rivals.filter(p=>p.rank<me.rank).at(-1)||rivals.find(p=>p.rank===me.rank)||rivals[0]:null
      return {day:payload.day,seenAt:payload.seen_at,rows,me,rival,near:!!near,failed:failed&&!me,leaders,start,total:count,
        limited:!!(limit&&count>=limit),visible:rows.filter(p=>p.slot>=start&&p.slot<Math.min(start+5,count)),around:requested==null&&!!near}
    }
    async function fetchBoard(start) {
      const {mode,scope,period,category,format,daily}=selection
      const {permanent,guild}=context()
      if((mode==='party'||mode==='dailies'||scope==='friends')&&!permanent)
        throw Error('Sign in to view this board.')
      if(mode==='party'&&scope!=='server'){
        const {data:r,error}=await rpc('party_rankings',{p_scope:scope,p_start:start,p_step:null})
        if(error||!Array.isArray(r?.rows)||!Number.isInteger(r.total))throw Error('Party rankings are unavailable. Please try again.')
        return normalise(r,start)
      }
      if(mode==='party'){
        if(!guild)throw Error('Open Trivia Rush in a Discord server to see its weekly Party Rush rankings.')
        const {data:r,error}=await rpc('get_party_competition',{p_guild:guild,p_lobby_only:false})
        if(error||!Array.isArray(r?.weekly))throw Error('Join the Party lobby in this server to verify membership, then try again.')
        return normalise({rows:r.weekly,day:r.week_start?.slice(0,10)},start,25)
      }
      if(mode==='dailies'){
        const {data:r,error}=await rpc('daily_hub_standings',{p_mode:daily,p_scope:scope,p_guild_id:scope==='server'?guild:null})
        if(error||!Array.isArray(r?.leaders)||r.mode!==daily||r.scope!==scope)
          throw Error(scope==='server'?'Verify this server in Dailies and try again.':'Daily rankings are unavailable. Please try again.')
        return normalise({rows:r.leaders,day:r.day},start,5)
      }
      if(permanent){
        const {data:r,error}=await rpc('rankings_page',{p_mode:mode,p_period:period,p_category:category,p_format:format,p_scope:scope,p_start:start})
        if(Array.isArray(r?.rows)&&!error)return normalise(r,start)
        if(scope==='friends'||(error&&!['PGRST202','42883'].includes(error.code)))throw Error('Rankings could not be loaded. Please try again.')
      }
      // Older servers and guests can still read public leaders. A missing
      // personal response is never proof of an unranked player.
      const params={p_period:period,p_category:category}
      const [leaders,mine]=await Promise.all(mode==='solo'?[
        rpc('get_leaderboard_v2',{...params,p_limit:100}),rpc('get_my_leaderboard_rank_v2',params)
      ]:[rpc('get_duel_leaderboard_v2',{p_match_format:format,p_limit:100})])
      if(leaders.error||!Array.isArray(leaders.data))throw Error('Rankings are unavailable. Please try again.')
      const own=Array.isArray(mine?.data)?mine.data[0]:mine?.data
      return normalise({rows:leaders.data},start,100,own,!!mine?.error||(!mine&&leaders.data.length===100))
    }
    async function load(start=null,focus){
      if(!active)return []
      const request=++version
      const valid=()=>active&&version===request&&context().owner===filtersOwner
      view=selected=null
      data=null
      host.replaceChildren()
      status.textContent='Loading rankings…'
      status.className='leaderboard-status'
      try{
        const d=await fetchBoard(start)
        if(!valid())return []
        data=d
        remember(d)
        render()
        if(focus)host.querySelector(focus)?.focus({preventScroll:true})
        const accounts=[...new Set([...d.visible,...d.leaders,d.me,d.rival].map(p=>p?.account).filter(Boolean))]
        if(accounts.length){
          const {data:looks,error}=await rpc('get_visible_player_looks',{p_accounts:accounts.map(Number)})
          if(valid()&&!error&&looks){
            for(const p of [...d.rows,d.me])if(p)p.look=looks[p.account]
            decorate()
          }
        }
        return d.rows
      }catch(e){
        if(!valid())return []
        status.textContent=''
        const msg=el('div','rk-message')
        msg.append(el('p','',e.message),button('rk-secondary','Try again',()=>load(start)))
        host.replaceChildren(msg)
        return []
      }
    }
    function decorate(){
      for(const slot of host.querySelectorAll('[data-rk-face]')){
        const p=slot.person
        const styles=p.look?.cosmetics
        if(!styles&&!p.look?.title)continue
        const avatar=slot.querySelector('.rush-player-avatar')
        const name=slot.querySelector('.rk-alias')
        const sub=slot.querySelector('.rk-title')
        if(sub)sub.textContent=p.look?.title||p.title
        if(slot.dataset.rkFace==='banner'&&styles?.banner)
          window.RushCosmetics?.applyProfile(slot,name,avatar,{...styles,plate:null})
        else if(styles)window.RushCosmetics?.applyRow(name,avatar,styles)
      }
    }
    function face(p,banner=false){
      const slot=el('span','rk-id')
      slot.person=p
      slot.dataset.rkFace=banner?'banner':'plain'
      const avatar=el('span','rush-player-avatar',Array.from(p.name)[0]?.toUpperCase()||'?')
      avatar.setAttribute('aria-hidden','true')
      const copy=el('span','rk-name')
      const alias=el('b','rk-alias',p.mine&&banner?'You':p.name)
      copy.append(alias,el('small','rk-title',p.title))
      slot.append(avatar,copy)
      return slot
    }
    function canProfile(p){return !!(p?.account&&profiles&&context().permanent)}
    function profile(p){
      const r=p.raw
      profiles.open({account:p.account,name:p.name,origin:selection.mode,
        contextual:selection.mode==='duels'?{wins:r.wins,rate:r.win_rate,score:r.total_duel_score}
          :{score:r.high_score,accuracy:r.accuracy_percent,streak:r.best_streak},
        allowed:()=>active&&context().owner===filtersOwner&&screen.classList.contains('active')})
    }
    function selectPlayer(p){
      if(data.me&&!p.mine)detail('compare',p)
      else if(canProfile(p))profile(p)
      else detail('stats',p)
    }
    function titleBar(text,action){
      const wrap=el('div','rk-titlebar')
      wrap.append(el('h2','',text))
      if(action)wrap.append(action)
      return wrap
    }
    function sectionName(){
      if(selection.mode==='solo')return selection.category==='overall'?'Solo':topic()
      if(selection.mode==='dailies')return dailyModes[selection.daily]
      return selection.mode==='party'?'Party Rush':'Duel'
    }
    function podium(){
      const box=el('section','rk-box rk-arena'+(compact?' rk-compact':''))
      box.dataset.sky='dj_capybara'
      const toggle=button('rk-link',compact?'Expand ⌄':'Compact ↑',()=>{
        compact=!compact
        if(accountKey)write(accountKey,{...saved,compact})
        render()
        host.querySelector('.rk-arena button')?.focus({preventScroll:true})
      })
      toggle.setAttribute('aria-expanded',String(!compact))
      const heading=titleBar(sectionName()+' leaders',toggle)
      heading.firstChild.prepend(image('rankings'))
      box.append(heading)
      const top=data.leaders.slice()
      if(!compact&&top.length>=3)top.sort((x,y)=>[2,1,3].indexOf(x.rank)-[2,1,3].indexOf(y.rank))
      const stage=el('div','rk-podium')
      stage.dataset.count=top.length
      for(const p of top){
        const b=button('rk-pod rk-place-'+p.rank,'',()=>selectPlayer(p),'#'+p.rank+' '+p.name+' · '+formatScore(p))
        b.dataset.focus='pod-'+p.slot
        if(p.rank===1)b.append(el('span','rk-crown','♛'))
        const steps=el('span','rk-step')
        steps.append(el('strong','',formatScore(p)),el('span','rk-medal',p.rank))
        b.append(face(p),steps)
        stage.append(b)
      }
      box.append(stage)
      return box
    }
    function gap(p){
      const me=data.me
      if(!me||!p)return ''
      if(me.rank===p.rank)return 'Level with '+p.name
      const d=p.value-me.value
      if(!d){
        const a=me.raw,b=p.raw
        const by=selection.mode==='solo'?(a.accuracy_percent!==b.accuracy_percent?'accuracy':'best streak'):
          selection.mode==='party'?(a.diff!==b.diff?'round difference':'points per question'):
          a.is_provisional!==b.is_provisional?'completed games':a.win_rate!==b.win_rate?'win rate':'Duel points'
        return (me.rank<p.rank?'You lead':p.name+' leads')+' on '+by
      }
      return number(Math.abs(d))+(byWins()?' win':' point')+(Math.abs(d)===1?'':'s')+(d>0?' behind ':' ahead of ')+p.name
    }
    function personal(){
      const wrap=el('section','rk-box rk-standing')
      const line=el('div','rk-personal')
      const {me,rival,failed}=data
      const body=el('div','rk-summary')
      const name=!me?'Your rank':me.tied?'Joint #'+me.rank:me.rank===1?'You’re leading':'Your rank'
      body.append(el('small','rk-kicker',name))
      const score=el('strong','')
      if(me){
        const pic=face(me,true)
        const portrait=canProfile(me)?button('rk-own','',()=>profile(me),'Your profile'):el('span','rk-own')
        portrait.append(pic)
        line.append(portrait)
        score.append(el('b','','#'+me.rank),' · '+formatScore(me))
      }else score.textContent=failed?'Rank unavailable':'Unranked'
      const hint=failed?'Couldn’t load your position':!me?'Complete a ranked game to join':gap(rival)||me.note
      body.append(score,el('small','rk-hint',hint))
      line.append(body)
      const action=failed?button('rk-primary','Retry',()=>load()):rival?
        button('rk-primary','Compare',()=>detail('compare',rival),'Compare with '+rival.name):
        button('rk-primary',me?'Stats':'How to rank',()=>detail(me?'stats':'rules',me))
      action.dataset.focus='personal'
      line.append(action)
      wrap.append(line)
      if(me&&validRank(prior.self)){
        const visit=button('rk-since','Since last visit',()=>detail('movement'))
        visit.dataset.focus='movement'
        visit.append(change(prior.self,me.rank),el('span','','›'))
        wrap.append(visit)
      }
      return wrap
    }
    function rowView(p){
      const row=el('div','rk-row'+(p.mine?' current-player':'')+(selected===p?' rk-selected':''))
      const rank=el('span','rk-rank')
      rank.append(el('span',p.rank<=3?'rk-medal rk-place-'+p.rank:'',p.rank<=3?p.rank:'#'+p.rank))
      const prev=prior[p.mine?'self':p.account]
      if(validRank(prev))rank.append(change(prev,p.rank,true))
      const id=face(p)
      if(p.mine)id.querySelector('b').append(el('span','rk-you','YOU'))
      const label=discordName(p.raw.discord_identity)
      if(label)id.querySelector('.rk-name').append(el('small','rk-discord',label))
      const identity=canProfile(p)?button('rk-person profileTarget','',()=>profile(p),'View profile for '+p.name)
        :button('rk-person','',()=>selectPlayer(p))
      identity.dataset.focus='name-'+p.slot
      identity.append(id)
      const pick=button('rk-pick','',()=>selectPlayer(p),(data.me&&!p.mine?'Compare with ':'View ')+p.name+' · '+formatScore(p))
      pick.dataset.focus='row-'+p.slot
      const points=el('span','rk-points')
      const next=data.rival===p
      const note=next?(p.rank===data.me.rank?'Joint rank':p.rank<data.me.rank?'Next place':'Nearest rival'):p.note
      points.append(el('b','',formatScore(p)),el('small',next?'rk-next':'',note))
      pick.append(points,el('span','rk-chevron','›'))
      row.append(rank,identity,pick)
      return row
    }
    function ladder(){
      const {near,start,total,around,visible}=data
      const box=el('section','rk-box rk-board'+(visible.length<pageSize?' rk-short':''))
      const tabs=el('div','rk-tabs')
      if(near&&total>pageSize){
        for(const [label,active,offset] of [['Around me',around,null],['All players',!around,0]]){
          const tab=button('',label,()=>load(offset,'.rk-tabs [aria-pressed=true]'))
          tab.setAttribute('aria-pressed',String(active))
          tabs.append(tab)
        }
      }else tabs.append(el('h2','',data.limited?'Top '+total:scopes[selection.scope]+' standings'))
      const head=el('div','rk-labels')
      for(const label of ['Rank','Player',byWins()?'Wins':selection.mode==='solo'?'High score':'Score'])head.append(el('span','',label))
      const rows=el('div','rk-rows')
      rows.id='leaderboardList'
      for(const p of visible)rows.append(rowView(p))
      box.append(tabs,head,rows)
      if(total>pageSize){
        const foot=el('div','rk-pages')
        const jump=around||!near?button('rk-link','↑ Top 5',()=>load(0,'.rk-pages .rk-link')):
          button('rk-link','My rank',()=>load(null,'.rk-pages .rk-link'))
        const end=start+visible.length
        const prev=button('rk-secondary','‹',()=>load(Math.max(0,start-5),'.rk-pages .prev'),'Previous players')
        const next=button('rk-secondary','›',()=>load(start+5,'.rk-pages .next'),'Next players')
        prev.classList.add('prev')
        next.classList.add('next')
        prev.disabled=start===0
        next.disabled=end>=total
        foot.append(jump,prev,el('span','',number(start+1)+'–'+number(end)+' of '+number(total)),next)
        box.append(foot)
      }
      return box
    }
    function fighter(p){
      const b=canProfile(p)?button('rk-fighter','',()=>profile(p),'View profile for '+p.name):el('div','rk-fighter')
      const bio=face(p,true)
      bio.prepend(el('span','rk-pos','#'+p.rank))
      bio.append(el('strong','',formatScore(p)))
      b.append(bio)
      return b
    }
    function explanation(){
      const box=el('section','rk-box rk-detail')
      const compare=view==='compare'
      const heading={compare:'Head to head',rules:'How ranks work',movement:'Your rank changes',stats:'Player stats'}
      box.append(titleBar(heading[view],button('rk-secondary','← Back',()=>detail(null))))
      const contextLine=el('strong','rk-context',caption())
      if(view==='movement'){
        box.append(contextLine)
        const event=impacts.get(selection.mode)
        const board=selection.mode==='solo'?selection.category:selection.format
        const linked=route?.linked&&event?.id===route?.id&&event?.result?.board===board
          &&Date.parse(prior.visited)<Date.parse(event.result.played_at)
        const ranks=linked?event.result:null
        const path=el('div','rk-path')
        path.append(impactLine('Last visit',null,prior.self))
        if(ranks&&validRank(ranks.before)){
          path.append(impactLine('Before this game',prior.self,ranks.before),impactLine('After this game',ranks.before,ranks.after))
        }
        if(ranks?.after!==data.me.rank)path.append(impactLine('Now',ranks?.after??prior.self,data.me.rank))
        box.append(path,impactLine('Since last visit',prior.self,data.me.rank))
      }else if(view==='rules'){
        const copy={
          solo:['Finish a Solo round. Your highest score in this period and category counts.','Equal scores are ranked by accuracy across those games, then best streak. Identical results share a place.'],
          duels:['Finish a Live or Turn-based Duel. The most wins take first place.','After five matches, win rate breaks ties. Total Duel points are next.'],
          party:[
            selection.scope==='server'?'Play multiplayer Party Rush in this Discord server. Games joined by code stay separate.':
              'Every week, compete across the web and Discord. At least three players must each answer half the questions, stay to the finish and include a winner with points.',
            selection.scope==='server'?'A shared first earns a win unless everyone scores zero.':
              'The first three eligible finishes with the same active group each UTC day count, even across different rooms. Shared first earns a win each. Friends shows you and your accepted friends.',
            'Most wins first. Ties use round difference, then points per question. The week resets on Monday at midnight UTC.'
          ],
          dailies:['Finish today’s ranked challenge. Practice does not count. Only one ranked attempt is allowed in each mode.','Equal scores share a rank. A new challenge opens at midnight UTC.']
        }
        box.append(contextLine)
        for(const text of copy[selection.mode])box.append(el('p','rk-copy',text))
        box.append(el('p','rk-copy','Arrows compare positions with your previous visit to this board on this device. A dash means no change. Blank means there’s no comparison.'))
      }else{
        const p=selected
        const group=el('div','rk-pair')
        if(compare)group.append(fighter(data.me),el('span','rk-vs','VS'))
        group.append(fighter(p))
        box.append(group)
        if(compare)box.append(el('strong','rk-gap',gap(p)))
        for(const [key,value] of Object.entries(p.stats)){
          const line=el('div','rk-stat')
          if(compare)line.append(el('b','',data.me.stats[key]))
          line.append(el('span','',key),el('b','',value))
          box.append(line)
        }
        if(canProfile(p))box.append(button('rk-link','View profile ›',()=>profile(p)))
      }
      return box
    }
    let returnFocus
    function detail(next,person=null){
      if(next)returnFocus=document.activeElement?.dataset.focus
      view=next
      selected=person
      render()
      const node=next?host.querySelector('.rk-detail button'):card.querySelector('[data-focus="'+returnFocus+'"]')
      node?.focus({preventScroll:true})
      if(node&&(node.getBoundingClientRect().top<0||node.getBoundingClientRect().bottom>innerHeight))
        node.scrollIntoView({block:'center',behavior:'instant'})
    }
    function render(){
      const {total,limited}=data
      status.textContent=caption()+' · '+(limited?'Top '+total:number(total)+(total===1?' player':' players'))
      const grid=el('div','rk-grid')
      if(view)grid.append(explanation())
      else{
        const hero=el('div','rk-hero')
        if(data.leaders.length)hero.append(podium())
        hero.append(personal())
        grid.append(hero)
      }
      if(total)grid.append(ladder())
      else grid.append(el('p','rk-message',selection.mode==='party'&&selection.scope!=='server'
        ?'No ranked finishes yet this week. Play Party Rush with at least three active players on the web or Discord.'
        :'No ranked results on this board yet.'))
      const foot=el('div','rk-foot')
      const rules=button('rk-link','ⓘ How ranks work',()=>detail(view==='rules'?null:'rules'))
      rules.dataset.focus='rules'
      foot.append(rules)
      host.replaceChildren(grid,foot)
      decorate()
    }
    async function impact(mode,id,board) {
      const slot=byId(mode==='solo'?'soloRankImpact':'duelRankImpact')
      if(!slot)return
      const owner=context().owner
      if(id&&impacts.get(mode)?.id===id&&impacts.get(mode).result)return
      slot.hidden=true
      slot.replaceChildren()
      impacts.delete(mode)
      if(!id||!context().permanent)return
      const event={id}
      impacts.set(mode,event)
      const {data:r,error}=await rpc('rankings_result',{p_mode:mode,p_id:id})
      if(error||context().owner!==owner||impacts.get(mode)!==event||!validRank(r?.after)||r.board!==board)return
      event.result=r
      slot.append(impactLine(r.before==null?'First rank':mode==='solo'?'This round':'This game',r.before,r.after))
      if(mode==='solo'&&r.best!=null&&r.score>r.best){
        const label=byId('resultComparison')
        label.classList.add('record')
        label.textContent='Personal best! +'+number(r.score-r.best)+' points'
      }
      slot.hidden=false
    }
    // Keep the rematch vote active. Never request server data from a code room,
    // even when a player opened it inside a guild Activity.
    function partyResult(step,weekly,privateRoom){
      const {owner,guild,permanent}=context()
      const slot=el('div','rk-party')
      const valid=()=>slot.isConnected&&owner===context().owner&&guild===context().guild
      if(!permanent)return slot
      const reasons={
        participation:'At least three players must each answer half the questions and stay to the finish.',
        individual:'Answer at least half the questions and stay to the finish to rank.',
        scoreless:'A qualifying winner needs a positive score.',
        limit:'This group has already played three ranked games today. The limit resets at midnight UTC.'
      }
      function receipt(scope){
        const server=scope==='server'
        const label=server?'Server':'Global'
        const impact=el('div','rk-impact')
        impact.hidden=true
        impact.setAttribute('role','status')
        slot.append(impact)
        const request=server?rpc('rankings_result',{p_mode:'party',p_id:step})
          :rpc('party_rankings',{p_scope:scope,p_step:step,p_start:null})
        request.then(({data:r,error})=>{
          if(!valid())return
          if(!error&&r?.board===(server?'party':scope)&&validRank(r.after)){
            impact.append(impactLine(label+(r.before==null?' · First rank this week':' · This game'),r.before,r.after))
          }else if(!server){
            const reason=!error&&reasons[r?.status]
            impact.append(el('p','rk-reason',reason?'Unranked in Global and Friends. '+reason:
              r?.status==='ranked'?'Counted in Global and Friends.':'Global rank unavailable.'))
          }else return
          impact.hidden=false
        })
      }
      function standings(scope){
        const server=scope==='server'
        const table=el('details','rk-week')
        const content=el('div','rk-week-body')
        table.append(el('summary','',scopes[scope]+' · Weekly Party rankings'),content)
        slot.append(table)
        let read=0
        table.addEventListener('toggle',async()=>{
          const request=++read
          if(!valid()||!table.open)return
          content.textContent='Loading rankings…'
          const {data:r,error}=server?await rpc('get_party_competition',{p_guild:guild,p_lobby_only:false})
            :await rpc('party_rankings',{p_scope:scope,p_start:0,p_step:null})
          if(!valid()||request!==read||!table.open)return
          if(error||!Array.isArray(server?r?.weekly:r?.rows)||!r.week_start||!r.week_end){
            content.textContent='Rankings are unavailable. Reopen to try again.'
            return
          }
          content.replaceChildren()
          if(!server){
            if(r.total>5)content.append(el('small','','Top five and your place'))
            r.weekly=r.rows.filter(p=>p.slot<5||p.you).map(p=>({...p,title:p.look?.title}))
          }
          weekly(content,r)
        })
      }
      if(guild&&!privateRoom)receipt('server')
      receipt('global')
      if(guild&&!privateRoom)standings('server')
      standings('global')
      standings('friends')
      return slot
    }
    return {open,reset,leave,impact,partyResult,filters:(period,category)=>{
      if(active) return select({...selection,period,category})
    }}
  }
})()
