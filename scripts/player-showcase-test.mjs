import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'

const db = await PGlite.create()
const apply = (file) => db.exec(readFileSync(file, 'utf8'))
const query = async (sql, args = []) => (await db.query(sql, args)).rows[0]
try {
  await apply('scripts/test-supabase-bootstrap.sql')
  for (const file of readdirSync('supabase/migrations').sort()) {
    if (file.endsWith('.sql') && !file.includes('finalise_overdue')) await apply('supabase/migrations/' + file)
  }
  await apply('supabase/seed.sql')
  const ids = [],
    accounts = []
  for (let i = 0; i < 5; i++) {
    ids.push(randomUUID())
    await query('insert into auth.users(id,is_anonymous) values($1,$2)', [ids[i], i === 4])
    const row = await query(
      'insert into public.profiles(id,display_name) values($1,$2) returning account_number',
      [ids[i], 'Player' + i],
    )
    accounts.push(Number(row.account_number))
  }
  const [a, b, c] = ids
  const call = (i, args = {}) =>
    db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [ids[i]])
      await tx.exec('set local role authenticated')
      return (await tx.query('select public.player_showcase($1) as card', [{ viewer: accounts[i], ...args }]))
        .rows[0].card
    })
  await db.exec('set role anon')
  await assert.rejects(query('select public.my_tracked_award(null)'), { code: '42501' })
  await assert.rejects(query("select public.player_showcase('{}')"), { code: '42501' })
  await db.exec('reset role;set role authenticated')
  await assert.rejects(query('select * from trivia_private.player_showcases'), { code: '42501' })
  await db.exec('reset role')
  await assert.rejects(call(4))
  await assert.rejects(call(0, { viewer: accounts[1] }))
  const self = await call(0)
  assert.equal(self.revision, 0)
  assert.deepEqual(self.featured, [])
  await query(
    "insert into trivia_private.achievement_unlocks(player_id,title_id) values ($1,'ach_king'),($1,'ach_roll')",
    [a],
  )
  await query("insert into trivia_private.mastery_unlocks(player_id,title_id) values($1,'science_2')", [a])
  const goal = (i, change = null) => db.transaction(async tx => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [ids[i]])
    await tx.exec('set local role authenticated')
    return (await tx.query('select public.my_tracked_award($1) as goal', [change])).rows[0].goal.track
  })
  await assert.rejects(goal(4))
  assert.equal(await goal(0), null)
  assert.equal((await query('select count(*)::int n from trivia_private.collection_progress where player=$1', [a])).n, 0)
  for (const title of ['ach_king', 'science_2', 'unknown', 'portrait_anubis'])
    await assert.rejects(goal(0, { expected: null, title }), { code: 'PT400' })
  assert.equal(await goal(0, { expected: null, title: 'ach_banker' }), 'ach_banker')
  assert.equal(await goal(1), null)
  assert.equal(await goal(0, { expected: 'ach_banker', title: 'science_3' }), 'science_3')
  assert.equal(await goal(0, { expected: 'science_3', title: null }), null)
  await query("update trivia_private.collection_progress set tracked='portrait_anubis',earned='{portrait_anubis}' where player=$1", [a])
  await assert.rejects(goal(0, { expected: null, title: 'science_3' }), { code: 'PT409' })
  assert.equal(await goal(0), 'portrait_anubis')
  assert.equal(await goal(0, { expected: 'portrait_anubis', title: 'ach_banker' }), 'ach_banker')
  assert.deepEqual((await query('select earned from trivia_private.collection_progress where player=$1', [a])).earned, ['portrait_anubis'])
  console.log('PASS isolated award tracking, stale changes and preserved character discoveries')
  await query(
    "insert into public.game_sessions(player_id,game_mode,questions_answered,correct_answers,incorrect_answers,score,best_streak) values($1,'rush_60',5,4,1,340,3)",
    [a],
  )
  const settings = {
    featured: ['ach_king'],
    motto: 0,
    category: 'science',
    mode: 'duels',
    badge: 'science_2',
    signature: 'solo',
    career: 'friends',
    awards: 'private',
  }
  for (const bad of [
    { featured: ['ach_king', 'ach_king'] },
    { featured: ['ach_wiki'] },
    { badge: 'science_4' },
    { name: 'Another' },
    { motto: 88 },
    { mode: null },
    { awards: 'other' },
  ]) {
    await assert.rejects(call(0, { settings: { ...settings, ...bad }, revision: 0 }), { code: 'PT400' })
  }
  await assert.rejects(call(1, { account: accounts[0], settings, revision: 0 }), { code: 'PT403' })
  const saved = await call(0, { settings, revision: 0 })
  assert.equal(saved.revision, 1)
  assert.equal(saved.value, 340)
  assert.deepEqual(saved.badges, ['science_2'])
  assert.equal(saved.medals.ach_roll[1], 25)
  await assert.rejects(call(0, { settings, revision: 0 }), { code: 'PT409' })
  const visit = { account: accounts[0] }
  const stranger = await call(1, visit)
  for (const k of ['privacy', 'solo', 'duels', 'party', 'revision', 'balance', 'email', 'xp', 'id'])
    assert(!(k in stranger))
  assert.equal(stranger.value, 340)
  assert.deepEqual(Object.keys(stranger.medals), ['ach_king'])
  await assert.rejects(call(1, { ...visit, view: 'friend' }))
  await query(
    "insert into public.friendships(requester_id,addressee_id,status,accepted_at) values($1,$2,'accepted',now())",
    [a, b],
  )
  const friend = await call(1, visit)
  assert.deepEqual(friend.solo, [340, 80, 3, 1])
  assert.equal(friend.relationship, 'friends')
  assert.equal(friend.allAwards, false)
  for (const [i, other] of [b, c].entries()) {
    const match = await query(
      "insert into public.duel_matches(host_id,guest_id,game_mode,category_id,room_code,status,completed_at) values($1,$2,'duel_60','mixed',$3,'completed',now()) returning id",
      [a, other, 'ABCDEF0' + i],
    )
    await query(
      "insert into public.duel_players(match_id,player_id,player_role,score,outcome) values($1,$2,'host',450,'win'),($1,$3,'guest',380,'loss')",
      [match.id, a, other],
    )
  }
  assert.equal((await call(0)).rivals.length, 2)
  const rival = await call(1, visit)
  assert.deepEqual(
    rival.rivals.map((r) => r.record),
    [[0, 1, 0]],
  )
  assert.deepEqual(rival.rivals[0].recent, [['live', 380, 450, 'loss']])
  assert.equal((await call(0, { view: 'friend' })).rivals.length, 0)
  assert.equal((await call(0, { view: 'visitor' })).solo, undefined)
  const { id, step } = await query(
    "insert into trivia_private.party_rooms(guild_id,instance_id,phase) values('private:test','private','lobby') returning id,step",
  )
  const client = randomUUID()
  await query(
    'insert into trivia_private.private_rooms(room_id,creator,request_id) values($1,$2,gen_random_uuid())',
    [id, a],
  )
  await query('insert into trivia_private.private_players(room_id,player_id) values($1,$2),($1,$3)', [id, a, b])
  await query(
    'insert into trivia_private.party_seats(room_id,player_id,seat,connection,joined,seen) overriding system value values($1,$2,1,$4,now(),now()),($1,$3,2,gen_random_uuid(),now(),now())',
    [id, a, b, client],
  )
  const party = { guild: 'private:test', instance: 'private', step, client, seat: 2 }
  assert.equal((await call(0, { party })).number, accounts[1])
  await assert.rejects(call(2, { party }))
  await assert.rejects(call(0, { party: { ...party, client: randomUUID() } }))
  await query('insert into trivia_private.player_blocks(owner_id,blocked_id) values($1,$2)', [a, b])
  await assert.rejects(call(0, { party }))
  await assert.rejects(call(1, visit))
  assert.equal((await call(0)).rivals.length, 1)
  await query("update auth.users set banned_until=now()+interval '1 day' where id=$1", [a])
  await assert.rejects(call(2, visit))
  console.log(
    'Player showcases passed privacy, ownership, concurrency, achievements, rivalry, lobby and blocking checks.',
  )
} finally {
  await db.close()
}
