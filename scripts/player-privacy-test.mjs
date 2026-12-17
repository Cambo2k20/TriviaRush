import assert from "node:assert/strict";

export async function exercisePrivacyMigration(db, migration) {
  async function newPlayer(label, email) {
    const {rows:[p]} = await db.query(`with u as (insert into auth.users(id,email,email_confirmed_at)
      values(gen_random_uuid(), $1, now()) returning id)
      insert into public.profiles(id,display_name) select id,$2 from u returning id,account_number`, [email,label]);
    return p;
  }
  const a=await newPlayer("OldName", "discord-100@triviarush.internal");
  const b=await newPlayer("OtherName", "other@example.test");
  const query = async (sql, params=[]) => (await db.query(sql,params)).rows[0];
  async function as(p, sql, params=[]) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[p.id]);
    await db.exec("set role authenticated");
    try { return (await query("select public."+sql+" result",params)).result; }
    finally { await db.exec("reset role"); }
  }

  await db.query(`insert into public.discord_links(discord_user_id,user_id,discord_handle,discord_username)
    values('100',$1,'current.name','Current name')`,[a.id]);
  await db.query("insert into public.notification_preferences(player_id,email_enabled) values($1,true)",[a.id]);
  await as(a,"send_friend_request($1)",[b.account_number]);
  await db.exec(migration);
  const me=await query("select * from public.profiles where id=$1",[a.id]);
  assert.match(me.display_name,/^Player [0-9a-f]{8}$/);
  assert.equal(me.account_number,a.account_number);
  assert.equal((await query("select display_name from public.profiles where id=$1",[b.id])).display_name,"OtherName");
  assert.ok(!(await query("select body from public.notifications where actor_id=$1",[a.id])).body.includes("OldName"));
  const email = () => query("select email_enabled from public.notification_preferences where player_id=$1",[a.id]);
  assert.equal((await email()).email_enabled,false);
  await as(a,"update_notification_preferences(false,true,true,true)");
  assert.equal((await email()).email_enabled,false);
  await as(b,"update_notification_preferences(false,true,true,true)");
  assert.equal((await query("select email_enabled from public.notification_preferences where player_id=$1",[b.id])).email_enabled,true);

  const state=()=>as(a,"get_player_privacy()");
  assert.equal((await state()).shared,false);
  await assert.rejects(as(b,"set_discord_visibility('current.name')"));
  await as(a,"set_discord_visibility('current.name')");
  assert.equal((await state()).shared,true);
  await as(a,"request_account_action('delete')");
  assert.equal((await state()).shared,false);
  await assert.rejects(as(a,"set_discord_visibility('current.name')"));
  assert.equal((await as(b,"get_player_privacy()")).request,null);
  await as(a,"request_account_action('cancel')");
  assert.equal((await state()).request,null);
  await assert.rejects(as(b,"request_account_action('unlink')"));

  const block=flag=>as(a,"set_player_block($1,$2)",[b.account_number,flag]);
  const friend=()=>as(b,"send_friend_request($1)",[a.account_number]);
  await block(true);
  assert.equal((await state()).blocked.length,1);
  assert.equal((await query("select count(*)::int n from public.friendships")).n,0);
  await assert.rejects(friend(),{code:"PT403"});
  await assert.rejects(as(a,"create_duel('mixed',60,$1)",[b.account_number]),{code:"PT403"});
  await assert.rejects(as(b,"create_turn_challenge('science',30,$1)",[a.account_number]),{code:"PT403"});
  const room=await as(a,"create_duel()");
  await assert.rejects(as(b,"join_duel($1)",[room.room_code]),{code:"PT403"});
  await block(false);
  await friend();
  await as(a,"report_player_issue('name',$1,'Check this name')",[b.account_number]);
  for(let i=0;i<4;i++) await as(a,"report_player_issue('bug',null,'Lost score')");
  await assert.rejects(as(a,"report_player_issue('bug',null,'Lost score')"),{code:"PT429"});
  for (const role of ["anon","authenticated"]) {
    await db.exec("set role "+role);
    try {
      for(const table of ["player_reports","player_blocks","account_requests","departed_scores"]) {
        await assert.rejects(query("select * from trivia_private."+table),{code:"42501"});
      }
      await assert.rejects(query("select trivia_private.privacy_maintenance()"),{code:"42501"});
      await assert.rejects(query("select trivia_private.complete_unlink(null)"),{code:"42501"});
      if(role==="anon") await assert.rejects(query("select public.get_player_privacy()"),{code:"42501"});
    } finally { await db.exec("reset role"); }
  }

  await db.query("insert into trivia_private.daily_server_members values('111',$1,now()-interval '1 minute'),('222',$1,now()+interval '30 minutes')",[a.id]);
  await db.exec("update trivia_private.retention_start set enabled_at=now()-interval '120 days'");
  const newGuest=async(days)=>query(`insert into auth.users(id,is_anonymous,created_at,updated_at)
    values(gen_random_uuid(),true, now()-$1::int*interval '1 day',now()-$1::int*interval '1 day') returning id`,[days]);
  const unused=await newGuest(95), existing=await newGuest(130), active=await newGuest(95), recent=await newGuest(2), played=await newGuest(95);
  await db.query("insert into auth.sessions(user_id,updated_at) values($1,now())",[active.id]);
  await db.query("insert into public.profiles(id,display_name) values($1,'PlayedGuest')",[played.id]);
  await db.exec("update trivia_private.player_reports set reviewed_at=now()-interval '91 days' where kind='bug'");
  await db.exec("select trivia_private.privacy_maintenance()");
  assert.equal((await query("select count(*)::int n from trivia_private.player_reports")).n,1);
  assert.equal((await query("select count(*)::int n from trivia_private.daily_server_members")).n,1);
  const exists=p=>query("select id from auth.users where id=$1",[p.id]);
  assert.equal(await exists(unused),undefined);
  for(const p of [existing,active,recent,played,a,b]) assert.ok(await exists(p));

  await as(a,"request_account_action('unlink')");
  const ref=(await state()).reference;
  const unlink=()=>query("select trivia_private.complete_unlink($1)",[ref]);
  await assert.rejects(unlink(),/Verify another login/);
  await db.query("update auth.users set email='new@example.test' where id=$1",[a.id]);
  await unlink();
  assert.equal((await state()).linked,false);
  assert.equal((await query("select count(*)::int n from trivia_private.daily_server_members")).n,0);
  assert.equal((await query("select account_number from public.profiles where id=$1",[a.id])).account_number,a.account_number);
  await db.query("delete from auth.users where id=any($1::uuid[])",[[a,b,existing,active,recent,played].map(p=>p.id)]);
  console.log("PASS Player privacy, aliases, sharing, blocks, reports, alert safeguards, retention and unlinking");
}
