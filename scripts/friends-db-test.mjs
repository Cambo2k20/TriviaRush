// Run the real migrations and public RPCs with isolated, unlinked web accounts.
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
const read = path => readFileSync(path, "utf8");
const db = await PGlite.create();
try {
  await db.exec(read("scripts/test-supabase-bootstrap.sql"));
  for (const name of readdirSync("supabase/migrations").sort()) {
    if (name.endsWith(".sql") && !name.startsWith("20261128202202_")) await db.exec(read("supabase/migrations/"+name));
  }
  await db.exec(read("supabase/seed.sql"));
  const users = Array.from({length:7},()=>randomUUID());
  const clients = users.map(()=>randomUUID());
  for (const [i,id] of users.entries()) {
    await db.query("insert into auth.users(id,is_anonymous,created_at,updated_at) values($1,$2,now(),now())",[id,i===6]);
    await db.query("insert into public.profiles(id,display_name) values($1,$2)",[id,"Web"+i]);
  }
  const call=(i,sql,args)=>db.transaction(async tx=>{
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[users[i]]);
    await tx.exec("set local role authenticated");
    return (await tx.query("select "+sql+" as result",args)).rows[0].result;
  });
  const admit=(i,code=null,key=randomUUID())=>call(i,"public.private_party($1,$2)",[key,code]);
  let room;
  const play=(i,action="join",step=null,pick=null,instance="private",client=clients[i])=>
    call(i,"public.party_rush($1,$2,$3,$4,$5,$6)",[room.scope,instance,client,"v2:"+action,step,["join","view"].includes(action)?-701:pick]);
  const hub=(i,action="dashboard",args={})=>call(i,"public.friends_hub($1,$2)",[action,JSON.stringify(args)]);
  const number=async i=>(await hub(i)).me.account_number;
  const [a,b,c,d]=await Promise.all([0,1,2,3].map(number));
  const search=(q,kind)=>hub(0,"search",{query:String(q),kind});
  const settings=(i,choice)=>hub(i,"settings",{choice});
  await assert.rejects(hub(6),/permanent/);
  assert.equal((await settings(1,"first")).ask,true);
  assert.equal((await settings(1,"first")).ask,undefined);
  assert.deepEqual(await search("Web1"),[]);
  assert.equal((await search("#"+b))[0].account_number,b);
  assert.deepEqual(await search(a),[]);
  assert.equal((await settings(1,"yes")).searchable,true);
  assert.equal((await search("web1")).length,1);
  assert.equal((await settings(1,"first")).searchable,true);
  const token=(await hub(1)).link;
  await settings(1,"no");
  assert.deepEqual(await search("Web1"),[]);
  const card=(await search(token,"link"))[0];
  assert.equal(card.account_number,b);
  assert.ok(!card.player_id && !card.presence_status && !card.link);
  assert.deepEqual((await hub(1)).incoming,[]);
  await db.query("insert into trivia_private.player_blocks values($1,$2)",[users[1],users[0]]);
  assert.deepEqual(await search(b),[]);
  assert.deepEqual(await search(token,"link"),[]);
  await db.query("delete from trivia_private.player_blocks where owner_id=$1",[users[1]]);
  const send=num=>call(0,"public.send_friend_request($1)",[num]);
  const id=await send(b);
  assert.equal((await hub(2,"withdraw",{id})).ok,false);
  assert.equal((await hub(0,"withdraw",{id})).ok,true);
  assert.deepEqual((await hub(1)).incoming,[]);
  for (const [i,num] of [[1,b],[2,c]]) {
    const id=await send(num);
    assert.equal((await hub(i)).incoming[0].friendship_id,id);
    await call(i,"public.respond_friend_request($1,true)",[id]);
  }
  assert.equal((await hub(0)).friends.length,2);
  await db.query("insert into public.notification_preferences(player_id,push_enabled,email_enabled) values($1,true,true) on conflict(player_id) do update set email_enabled=true,push_enabled=true",[users[1]]);
  assert.equal(Number(await call(1,"public.get_unread_notification_count()",[])),0);
  const request=randomUUID();
  await assert.rejects(hub(0,"invite",{request,accounts:[d]}),/unavailable/);
  const batch=await hub(0,"invite",{request,accounts:[b,c]});
  room=batch.room;
  assert.equal(batch.sent,2);
  assert.equal((await db.query("select * from public.notification_deliveries d join public.notifications n on n.id=d.notification_id where n.notification_type='party_invite'")).rows.length,0);
  assert.equal(Number(await call(1,"public.get_unread_notification_count()",[])),1);
  await play(0);
  const first=(await hub(1,"inbox"))[0];
  assert.equal(first.sender.account_number,a);
  assert.equal(first.players,1);
  assert.equal((await hub(0,"lobby",{scope:room.scope})).length,2);
  assert.equal((await hub(3,"lobby",{scope:room.scope})).length,0);
  assert.equal((await hub(3,"join",{id:first.id})).status,"unavailable");
  assert.equal((await hub(3,"decline",{id:first.id})).ok,false);
  const notices=await call(1,"(select jsonb_agg(n) from public.get_notifications(20) n)",[]);
  assert.ok(notices.some(n=>n.data.invitation===first.id));
  assert.ok(!JSON.stringify([notices,first]).includes(room.code));
  assert.ok(!JSON.stringify([notices,first]).includes(room.scope));
  assert.equal((await hub(0,"invite",{scope:room.scope,accounts:[b]})).sent,1);
  assert.equal((await hub(1,"inbox")).length,1);
  await db.query("insert into trivia_private.player_blocks values($1,$2)",[users[1],users[0]]);
  assert.deepEqual(await hub(1,"inbox"),[]);
  assert.equal((await hub(1,"join",{id:first.id})).status,"unavailable");
  await db.query("delete from trivia_private.player_blocks where owner_id=$1",[users[1]]);
  assert.equal((await hub(1,"join",{id:first.id})).scope,room.scope);
  await play(1);
  assert.equal((await hub(1,"join",{id:first.id})).status,"unavailable");
  const second=(await hub(2,"inbox"))[0];
  assert.equal((await hub(2,"decline",{id:second.id})).ok,true);
  assert.deepEqual(await hub(2,"inbox"),[]);
  assert.deepEqual(await hub(0,"recent"),[]);
  await hub(0,"invite",{scope:room.scope,accounts:[c]});
  await db.query("update trivia_private.friend_party_invites set expires_at=now()-interval '1 minute'");
  assert.deepEqual(await hub(2,"inbox"),[]);
  await hub(0,"invite",{scope:room.scope,accounts:[c]});
  await play(0,"leave");
  assert.deepEqual(await hub(2,"inbox"),[]);
  await play(0);
  await hub(0,"invite",{scope:room.scope,accounts:[c]});
  await db.query("update trivia_private.party_rooms set phase='pick' where guild_id=$1",[room.scope]);
  assert.deepEqual(await hub(2,"inbox"),[]);
  const full=(await db.query("select count(*)::int as n from trivia_private.friend_party_invites")).rows[0];
  assert.equal(full.n,0);
  const security=await db.query(`select
    has_function_privilege('anon','public.friends_hub(text,jsonb)','execute') as anon,
    has_function_privilege('authenticated','trivia_private.friend_lobby(uuid,jsonb)','execute') as direct,
    has_table_privilege('authenticated','trivia_private.friend_settings','select') as exposed`);
  assert.deepEqual(security.rows,[{anon:false,direct:false,exposed:false}]);
  await db.query("update trivia_private.friend_settings set since=now(),attempts=60 where player_id=$1",[users[0]]);
  assert.equal((await search("Web1")).status,"slow");
  console.log("Friends DB passed: private discovery, cards, consent, links, requests, blocks, invites, admission, expiry, start.");
} catch(error) {
  console.error(error.message,error.where,error.detail,error.position);
  throw error;
} finally { await db.close(); }
