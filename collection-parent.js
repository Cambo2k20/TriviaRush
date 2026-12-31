// Keep collection state inside the current account and close when the host starts a match.
(()=>{
 let current=null
 let finalState=null
 const wardrobeUrl=new URL('wardrobe.html?v=3',document.currentScript?.src||location.href)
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
       const hero=R6Config.portraits.find(p=>p.name===rewards[0])
       if(hero){
         const face=document.createElement('span')
         face.className='rushMedal'
         face.textContent='★'
         face.setAttribute('aria-hidden','true')
         line.append(face)
         const art=new Image()
         art.src=R6Config.sheets[hero.collection]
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
 function close(){
   if(!current)return
   const {dialog,refresh}=current
   current=null
   dialog.close()
   dialog.remove()
   refresh()
   window.dispatchEvent(new Event("trivia-rush:collection-changed"))
 }
 window.rushWardrobe={
  close,results,
  open(parent,refresh,tab="characters",canOpen=()=>!!parent?.open){
   if(current||!canOpen())return
   const dialog=document.createElement('dialog')
   dialog.id='rushCollection'
   dialog.setAttribute('aria-label','Rush Collection')
   const frame=document.createElement('iframe')
   frame.title='Characters, My Style and Shop'
   frame.src=new URL('#'+tab,wardrobeUrl).href
   dialog.append(frame)
   document.body.append(dialog)
   // Fetch only on demand, in parallel with the frame. Never share reads across openings.
   const opening=request({}).catch(()=>null)
   current={dialog,frame,refresh,parent,opening,canOpen}
   dialog.oncancel=e=>{e.preventDefault();close()}
   dialog.showModal()
  },
  parent:()=>current?.parent,
  isOpen:()=>!!current,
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
