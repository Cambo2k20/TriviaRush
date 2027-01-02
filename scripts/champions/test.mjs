import assert from 'node:assert/strict'
import { fixture, boss } from './fixture.mjs'

const { db, query, account, call, activate } = await fixture()
try {
  const me = await account('PlayerOne'),
    other = await account('PlayerTwo'),
    low = await account('PlayerThree', 99)
  const guest = await account('Visitor', 100, true)
  const inv = (args = {}) => call(me, 'rush_collection', args)
  const rpc = (type, args = {}, player = me) => call(player, 'champion_battle', { champion: boss, type, ...args })
  const wear = { action: 'equip', changes: { portrait: boss } }
  await assert.rejects(rpc('start'), { code: 'PT403' })
  await assert.rejects(db.exec('select trivia_private.activate_pangaea()'))
  await query(
    "insert into trivia_private.collection_progress(player,earned,portrait,tracked,captain) values($1,'{portrait_sir_waddles}','portrait_sir_waddles','portrait_anubis',true)",
    [me],
  )
  await activate()
  await db.exec('set role anon')
  await assert.rejects(query("select public.champion_battle('{}')"), { code: '42501' })
  await db.exec('reset role;set role authenticated')
  for (const sql of [
    'select * from trivia_private.champion_cards',
    'select * from trivia_private.champion_attempts',
    'select trivia_private.activate_pangaea()',
  ])
    await assert.rejects(query(sql), { code: '42501' })
  await db.exec('reset role')
  const before = await inv()
  assert.equal(before.counts[boss], 0)
  assert.equal(before.track, null)
  assert.equal(before.worn.portrait, 'portrait_sir_waddles')
  assert(!before.owned.includes('portrait_captain_quackers'))
  await assert.rejects(inv(wear), { code: 'PT403' })
  await assert.rejects(rpc('start', {}, low), { code: 'PT403' })
  await assert.rejects(rpc('start', {}, guest))
  await assert.rejects(rpc('start', { champion: 'portrait_sir_waddles' }), { code: 'PT403' })
  let c = await rpc('start')
  assert.equal(c.key, (await rpc('start')).key)
  assert(!('solution' in c || 'fact' in c || 'card' in c))
  const turn = { key: c.key, slot: c.options.findIndex((v) => v.startsWith('A')) }
  await assert.rejects(rpc('answer', turn, other), { code: 'PT409' })
  await assert.rejects(rpc('answer', { ...turn, slot: null }), { code: 'PT400' })
  await assert.rejects(rpc('next', turn), { code: 'PT409' })
  await query(
    "update trivia_private.champion_attempts set deadline=clock_timestamp()-interval '1 second' where player=$1",
    [me],
  )
  const late = await rpc('answer', turn)
  assert.equal(late.hearts, 2)
  assert.equal(late.slot, -1)
  assert.deepEqual(await rpc('answer', turn), late)
  const seen = [c.prompt]
  for (let i = 1; i < 168; i++) {
    c = await rpc(i % 3 ? 'next' : 'start', { key: c.key })
    if (i === 1) {
      const resume = await rpc('start')
      assert.equal(resume.key, c.key)
      assert(resume.remaining <= c.remaining)
      assert.deepEqual(resume.hits, [false])
      assert.equal(resume.hearts, 2)
    }
    assert(!seen.slice(-14).includes(c.prompt))
    seen.push(c.prompt)
    const miss = await rpc('answer', { key: c.key, slot: -1 })
    assert.equal(miss.end, i % 3 === 2 ? 'lost' : '')
  }
  for (const start of [0, 84]) assert.equal(new Set(seen.slice(start, start + 84)).size, 84)
  assert(!(await inv()).owned.includes(boss))
  for (const hits of [
    [true, false, true, true, false, true, true],
    [true, true, true, true],
  ]) {
    c = await rpc('start')
    for (const [i, hit] of hits.entries()) {
      const input = {
        key: c.key,
        slot: c.options.findIndex((v) => v.startsWith(hit ? 'A' : 'B')),
        hp: 0,
        correct: 99,
      }
      const grade = await rpc('answer', input)
      assert.equal(grade.hit, hit)
      assert.equal(grade.end, i === hits.length - 1 ? 'won' : '')
      assert.equal(grade.done, i + 1)
      assert.equal(
        grade.solution,
        c.options.findIndex((v) => v.startsWith('A')),
      )
      assert.deepEqual(await rpc('answer', input), grade)
      if (grade.end) await assert.rejects(rpc('next', input), { code: 'PT409' })
      else c = await rpc('next', input)
      await assert.rejects(rpc('answer', turn), { code: 'PT409' })
    }
    const after = await inv(wear)
    assert.equal(after.worn.portrait, boss)
    assert.equal(after.balance, before.balance)
    assert.equal(after.xp.geography, 100)
    assert(after.owned.includes('portrait_sir_waddles'))
    assert.equal(
      (await query('select earned from trivia_private.collection_progress where player=$1', [me])).earned.filter(
        (v) => v === boss,
      ).length,
      1,
    )
  }
  assert(!(await call(other, 'rush_collection', {})).owned.includes(boss))
  await query('delete from auth.users where id=$1', [me])
  assert.equal((await query('select count(*)::int as total from trivia_private.champion_attempts where player=$1', [me])).total, 0)
  console.log('Champion SQL passed: privacy, eligibility, expiry, rotation, retry, award, rematch and equipment.')
} finally {
  await db.close()
}
