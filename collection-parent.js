// Keep collection state inside the current account and close when the host starts a match.
(()=>{
 let current=null
 let finalState=null
 const wardrobeUrl=new URL('wardrobe.html?v=12',document.currentScript?.src||location.href)
 const request=args=>Promise.resolve(window.triviaRushSupabaseClient.rpc('rush_collection',{p_args:args}))
 function results(d){
   if(!['estimate_final','final'].includes(d.phase)||!d.players.some(p=>p.seat===d.me&&p.playing)){
     finalState=null
     return
   }
   const anchor=document.querySelector(d.phase==='final'?'.pr-rematch':'#show .gt-rematch')
   if(!anchor||anchor.nextElementSibling?.classList.contains('rushProgress'))return
   const key=d.estimation?.run_id||d.step
   if(finalState?.key!==key)finalState={key,attempts:0}
   const state=finalState
   if(state.loading||state.attempts>=2&&!state.data)return
   function paint(){
     if(finalState!==state||!anchor.isConnected||anchor.nextElementSibling?.classList.contains('rushProgress'))return
     const {tracked:t,rewards}=state.data
     if(!t&&!rewards.length)return
     const line=document.createElement('div')
     line.className='rushProgress'+(state.seen?' settled':'')
     state.seen=true
     line.setAttribute('role','status')
     if(rewards.length){
       const hero=window.R6Config.portraits.find(p=>p.name===rewards[0])
       if(hero){
         const face=document.createElement('span')
         face.className='rushMedal'
         face.textContent='★'
         face.setAttribute('aria-hidden','true')
         line.append(face)
         const art=new Image()
         art.src=window.R6Config.sheets[hero.collection]
         art.decode().then(()=>{
           if(!face.isConnected)return
           face.dataset.portrait=hero.id
           face.textContent=''
         }).catch(()=>{})
       }
       const label=document.createElement('div')
       const name=document.createElement('strong')
       name.textContent=rewards.join(', ')
       label.append('Unlocked ',name)
       line.append(label)
     }
     if(t){
       const goal=document.createElement('div')
       goal.textContent=t.name+' \u00b7 '+(t.done?'Earned':t.current+' / '+t.total+(t.xp?' XP':''))
       if(!t.done&&t.total>0){
         const meter=document.createElement('progress')
         meter.setAttribute('aria-label',t.name)
         meter.max=t.total
         meter.value=Math.min(t.current,t.total)
         goal.append(meter)
       }
       line.append(goal)
     }
     anchor.after(line)
   }
   if(state.data){paint();return}
   state.loading=true
   state.attempts++
   request({action:'results',run:key}).then(({data})=>{
     if(data){state.data=data;paint()}
   }).catch(()=>{}).finally(()=>{state.loading=false})
 }
 function close(returnToAward=false,changed=false){
   if(!current)return
   window.RushProfiles?.close();
   const {dialog,refresh,journey}=current
   current=null
   dialog.close()
   dialog.remove()
   refresh()
   window.dispatchEvent(new Event("trivia-rush:collection-changed"))
   if(returnToAward)journey?.resume(changed)
 }
 const byId=id=>document.getElementById(id)
 const activeFrame=source=>current?.frame.contentWindow===source&&current?.canOpen()
 const destinations={
   solo:'soloModeButton',party:'partyModeButton',duels:'duelButton',dailies:'dailyHubModeButton',
   rankings:'leaderboardButton',alerts:'notificationButton',account:'accountButton',
   sound:'soundToggle',leda:'hostToggle'
 }
 function context(source){
   if(!activeFrame(source))throw Error('Collection closed')
   const level=byId('globalPlayerLevel')
   const meter=byId('globalPlayerProgress')?.querySelector('progress')
   const server=document.querySelector('[data-open-daily][data-server-ready]')
   return {
     lobby:current.parent?.id==='partyDialog',awardTitle:current.journey?.title,
     championTarget:current.championTarget,
     activity:!!document.documentElement.dataset.discordLayout,
     level:level?.firstChild?.textContent?.trim()||'',xp:level?.querySelector('span')?.textContent||'',
     percent:meter&&!meter.hidden?meter.value:null,
     host:byId('hostToggle')?.getAttribute('aria-pressed')==='true',
     server:!!server,dailyUntil:server?Number(server.dataset.completedUntil)||0:0,
     modes:Object.keys(destinations).filter(k=>{
       const button=byId(destinations[k])
       return button&&!button.disabled&&!button.hidden
     })
   }
 }
 // Use the game's own buttons. Opening an eligible mode must never submit an answer
 // or start a match. A player in a Party stays in that Party until they leave it.
 function navigate(where,source,id){
   if(!activeFrame(source))return false
   if(where==='champProfile'&&!current.parent){
     close()
     byId('globalPlayerProfile')?.click()
     return true
   }
   if(where==='back'){close(true);return true}
   if(where==='equipped'&&current.journey){close(true,true);return true}
   if(['achievements','mastery'].includes(where)){
     return window.RushProfiles?.collectionAwards(source,{section:where,id})
   }
   const lobby=current.parent?.id==='partyDialog'
   if(lobby&&where==='party'){close();return true}
   if(lobby&&['solo','duels','dailies','server','rankings'].includes(where))return false
   const target=where==='server'?document.querySelector('[data-open-daily][data-server-ready]'):
     Object.hasOwn(destinations,where)&&byId(destinations[where])
   if(!target||target.disabled||target.hidden&&where!=='server')return false
   if(where==='leda'){target.click();return true}
   const account=byId('accountDialog')
   close()
   if(where==='account'){
     if(!account?.open)target.click()
   }else{
     if(account?.open&&where!=='sound')byId('closeAccountDialogButton')?.click()
     target.click()
   }
   return true
 }
 window.rushWardrobe={
  close,results,context,navigate,
  awardUpdate(detail){
   if(current?.canOpen()){
     const frame=current.frame.contentWindow
     frame.dispatchEvent(new frame.CustomEvent('trivia-rush:award-update',{detail}))
   }
  },
  open(parent,refresh,tab="look",canOpen=()=>!!parent?.open,journey,championTarget){
   if(current||!canOpen())return
   const dialog=document.createElement('dialog')
   dialog.id='rushCollection'
   dialog.setAttribute('aria-label','Rush Collection')
   const frame=document.createElement('iframe')
   frame.title='Collection · My Look, Champions and Discover'
   frame.src=new URL('#'+tab,wardrobeUrl).href
   dialog.append(frame)
   document.body.append(dialog)
   // Fetch only on demand, in parallel with the frame. Never share reads across openings.
   const opening=request({}).catch(()=>null)
   current={dialog,frame,refresh,parent,opening,canOpen,journey,championTarget}
   dialog.oncancel=e=>{e.preventDefault();close(true)}
   dialog.showModal()
  },
  parent:()=>current?.parent,
  isOpen:()=>!!current,
  async battle(args,source){
   if(!activeFrame(source)||context(source).lobby)throw Error('Battle unavailable')
   const active=current
   const {data,error}=await window.triviaRushSupabaseClient.rpc('champion_battle',{p_args:args})
   if(active!==current||!activeFrame(source)||error||!data)throw Error('Battle interrupted')
   return data
  },
  closeGlobal:()=>{if(current&&!current.parent)close()},
  async request(args,source){
   const active=current
   if(!active||active.frame.contentWindow!==source||!active.canOpen())throw Error()
   const pending=!Object.keys(args).length&&active.opening
   active.opening=null
   let response
   try{response=await (pending||request(args))}
   finally{
     // A lost response can still mean a committed purchase, even if the frame just closed.
     if(args.action==='buy'){
       active.refresh()
       window.dispatchEvent(new Event("trivia-rush:collection-changed"))
     }
   }
   if(current!==active||!active.canOpen()||response?.error||!response?.data)throw Error()
   if(args.action==="equip"||args.action==="track")window.dispatchEvent(new Event("trivia-rush:collection-changed"))
   return response.data
  }
 }
})()
