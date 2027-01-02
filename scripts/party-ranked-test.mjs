import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

const db=await PGlite.create()
const run=file=>db.exec(readFileSync(file,'utf8'))
const query=async (sql,values=[])=> (await db.query(sql,values)).rows[0]
const users=Array.from({length:6},()=>randomUUID())
const clients=users.map(()=>randomUUID())
const call=(i,sql,args)=>db.transaction(async tx=>{
  await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[users[i]])
  await tx.exec('set local role authenticated')
  return (await tx.query('select public.'+sql+' as result',args)).rows[0].result
})
const admit=(i,code=null)=>call(i,'private_party($1,$2)',[randomUUID(),code])
const read=(i=0,scope='global',step=null,start=null)=>call(i,'party_rankings($1,$2,$3)',[scope,start,step])
const guild='22334455'
async function finish(lineup,{server=false,idle=-1,scoreless=false}={}){
  const host=lineup[0]
  const room=server?{scope:guild}:await admit(host)
  const instance=server?randomUUID():'private'
  const play=(i,action,step=null,pick=null)=>call(i,'party_rush($1,$2,$3,$4,$5,$6)',
    [room.scope,instance,clients[i],'v2:'+action,step,pick])
  let state
  for(const i of lineup){
    if(!server&&i!==host)await admit(i,room.code)
    state=await play(i,'join')
    state=await play(i,'mode',state.step,0)
  }
  state=await play(host,'start',state.step,0)
  for(let n=0;n<75&&state.phase!=='final';n++){
    if(state.phase==='question'){
      // Use the test database as a deterministic scorer. Never expose cards to a client.
      const {slot}=await query(`select (select ordinality-1 from jsonb_array_elements_text(card->'options')
        with ordinality where value=card->>'answer') as slot
        from trivia_private.party_rooms r cross join lateral
          (select r.cards->((r.qno-1)%3) as card) turn where r.guild_id=$1 and r.instance_id=$2`,[room.scope,instance])
      assert.ok(slot!=null)
      for(const i of lineup)if(i!==idle)state=await play(i,'answer',state.step,(Number(slot)+(scoreless||i!==0?1:0))%3)
      if(state.phase!=='question')continue
    }
    await db.query("update trivia_private.party_rooms set expires_at=now()-interval '1 second' where guild_id=$1 and instance_id=$2",[room.scope,instance])
    state=await play(host,'view')
  }
  assert.equal(state.phase,'final')
  return state.step
}

try {
  await run('scripts/test-supabase-bootstrap.sql')
  for(const f of readdirSync('supabase/migrations').sort())
    if(f.endsWith('.sql')&&!f.includes('finalise_overdue'))await run('supabase/migrations/'+f)
  await run('supabase/seed.sql')
  await db.exec('set role anon')
  await assert.rejects(query("select public.party_rankings('global')"),{code:'42501'})
  await db.exec('reset role')
  await query("insert into auth.users(id,is_anonymous) select id,n=6 from unnest($1::uuid[]) with ordinality u(id,n)",[users])
  await query("insert into public.profiles(id,display_name) select id,'Party'||n from unnest($1::uuid[]) with ordinality u(id,n)",[users])
  await query("insert into public.discord_links(user_id,discord_user_id,discord_username) select id,(12345+n)::text,'NeverExposeMe' from unnest($1::uuid[]) with ordinality u(id,n)",[users.slice(0,3)])
  await query("insert into trivia_private.daily_server_members(guild_id,player_id,expires_at) select $1,id,now()+interval '1 hour' from unnest($2::uuid[]) u(id)",[guild,users.slice(0,3)])
  await assert.rejects(read(5),{code:'42501'})
  await assert.rejects(read(0,'server'),{code:'22023'})
  await assert.rejects(call(3,'get_party_competition($1,false)',[guild]),{code:'PT403'})
  assert.equal((await read()).total,0)
  const pair=await finish([0,3])
  assert.equal((await read(0,'global',pair))?.status,'participation')
  const inactive=await finish([0,1,3],{idle:3})
  assert.equal((await read(0,'global',inactive)).status,'participation')
  const zero=await finish([0,1,2],{scoreless:true})
  assert.equal((await read(0,'global',zero)).status,'scoreless')
  assert.equal((await read()).total,0)
  const first=await finish([0,1,2,3],{idle:3})
  const impact=await read(0,'global',first)
  assert.equal(impact.status,'ranked')
  assert.equal(impact.before,null)
  assert.equal(impact.after,1)
  assert.equal((await read(3,'global',first)).status,'individual')
  assert.equal(await read(4,'global',first),null)
  assert.equal((await read()).total,3)
  assert.equal((await read(0,'friends')).total,1)
  assert.equal((await call(0,'get_party_competition($1,false)',[guild])).weekly.length,0)
  await finish([2,1,0])
  const third=await finish([0,1,2],{server:true})
  assert.equal((await read(0,'global',third)).status,'ranked')
  const last=await finish([1,2,0])
  assert.equal((await read(0,'global',last)).status,'limit')
  assert.equal((await read(0,'global',first)).before,null)
  assert.equal((await call(0,'get_party_competition($1,false)',[guild])).weekly[0].wins,1)
  const board=await read()
  assert.equal(board.rows[0].wins,3)
  assert.equal(board.rows[0].games,3)
  assert.equal(board.rows[0].you,true)
  assert.equal(board.rows[1].rank,board.rows[2].rank)
  assert.equal(board.rows[1].tied,true)
  assert.ok(!JSON.stringify(board).includes('NeverExposeMe'))
  assert.ok(!users.some(id=>JSON.stringify(board).includes(id)))
  for(const row of board.rows)for(const key of ['account_number','guild_id','room','code','discord_identity'])
    assert.ok(!(key in row))
  await db.exec("update trivia_private.party_daily_groups set day=day-1")
  const tomorrow=await finish([1,0,2])
  assert.equal((await read(0,'global',tomorrow)).status,'ranked')
  assert.equal((await read()).rows[0].wins,4)
  await query("insert into public.friendships(requester_id,addressee_id,status) values($1,$2,'accepted'),($3,$1,'pending')",[users[0],users[1],users[2]])
  assert.equal((await read(0,'friends')).total,2)
  assert.equal((await read(1,'friends')).total,2)
  await query("insert into trivia_private.player_blocks(owner_id,blocked_id) values ($1,$2)",users.slice(0,2))
  assert.equal((await read(1,'friends')).total,1)
  assert.equal((await read(0)).total,2)
  assert.equal((await read(1)).total,2)
  assert.equal((await read(2)).total,3)
  await db.exec("update trivia_private.party_games set finished_at=finished_at-interval '8 days'")
  assert.equal((await read()).total,0)
  console.log('PASS real Party games, eligibility, shared daily cap, UTC week, isolated server, privacy and Friends')
} catch (e) {
  console.error(e.message,e.detail||'',e.where||'',e.stack.split('\n').slice(-4))
  throw new Error(e.message)
} finally { await db.close() }
