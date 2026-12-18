import assert from "node:assert/strict";

// Apply the release over rooms created by the previous client. Never redraw
// a live card or count the other cards before the players reach them.
export async function testPartyUpgrade(db, sql) {
  const guild = "81812345678";
  const rooms = async () => (await db.query(`
    select instance_id,phase,step,qno,cards,expires_at from trivia_private.party_rooms
    where guild_id=$1 order by instance_id`,[guild])).rows;
  await db.query(`
    with deck as (select jsonb_agg(jsonb_build_object('prompt',question_text)) as cards
      from (select question_text from public.trivia_questions where is_active order by id limit 3) q)
    insert into trivia_private.party_rooms(guild_id,instance_id,phase,qno,cards,expires_at)
      select $1,phase,phase,n,cards,now()+interval '10 seconds' from deck,
            (values ('question',4),('climb_turn',2),('ready',3)) r(phase,n)`,[guild]);
  const before = await rooms();
  await db.exec(sql);
  assert.deepEqual(await rooms(),before);
  const seen = (await db.query(`
    select q.question_text from trivia_private.party_seen s join public.trivia_questions q on q.id=s.question_id
    where guild_id=$1`,[guild])).rows;
  assert.deepEqual(new Set(seen.map(s=>s.question_text)),new Set(before[0].cards.slice(0,2).map(c=>c.prompt)));
  await db.query("delete from trivia_private.party_rooms where guild_id=$1",[guild]);
  assert.equal((await db.query("select * from trivia_private.party_seen where guild_id=$1",[guild])).rows.length,2);

  // An internal-looking address or a client-provided marker is insufficient.
  const pending = async role => {
    await db.exec("set role "+role);
    try { return (await db.query("select public.pending_discord_registration('83838') as id")).rows[0].id; }
    finally { await db.exec("reset role"); }
  };
  const [{id}] = (await db.query(`
    insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
    select gen_random_uuid(),email,now(),jsonb_build_object('trivia_signup',encode(sha256(convert_to(email,'UTF8')),'hex'))
      from (values ('discord-83838@triviarush.internal')) u(email) returning id`)).rows;
  await assert.rejects(pending("anon"),{code:"42501"});
  await assert.rejects(pending("authenticated"),{code:"42501"});
  assert.equal(await pending("service_role"),null);
  await db.query("update auth.users set raw_app_meta_data=raw_user_meta_data where id=$1",[id]);
  assert.equal(await pending("service_role"),id);
  await db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[id]);
  assert.equal(await pending("service_role"),null);
  await db.query("update auth.users set banned_until=null where id=$1",[id]);
  await db.query("insert into public.profiles(id,display_name) values ($1,'PriorAlias')",[id]);
  await db.query("insert into public.discord_links(user_id,discord_user_id,discord_username) values($1,'98765','Existing')",[id]);
  assert.equal(await pending("service_role"),null);
  console.log("PASS Live party upgrade, visible cards, private history and service-only Discord registration recovery");
}
