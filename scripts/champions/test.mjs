import assert from 'node:assert/strict'
import { fixture, boss, medusa, marble, caldera, expansion, activatePair, setProgress } from './fixture.mjs'

const { db, query, account, call, activate, activateMedusa, mythology } = await fixture()
try {
  const me = await account('PlayerOne'),
    other = await account('PlayerTwo'),
    low = await account('PlayerThree', 99)
  const guest = await account('Visitor', 100, true)
  const inv = (args = {}) => call(me, 'rush_collection', args)
  const rpc = (type, args = {}, player = me) => call(player, 'champion_battle', { champion: boss, type, ...args })
  const wear = { action: 'equip', changes: { portrait: boss } }
  const shortcuts = id => call(id, 'solo_champions')
  assert.deepEqual(await shortcuts(me), {})
  await assert.rejects(shortcuts(guest))
  await assert.rejects(rpc('start'), { code: 'PT403' })
  await assert.rejects(db.exec('select trivia_private.activate_pangaea()'))
  await query(
    "insert into trivia_private.collection_progress(player,earned,portrait,tracked,captain) values($1,'{portrait_sir_waddles}','portrait_sir_waddles','portrait_anubis',true)",
    [me],
  )
  await assert.rejects(db.exec('select trivia_private.activate_medusa()'), /catalogue/)
  await assert.rejects(db.exec('select trivia_private.activate_caldera()'), /Pangaea/)
  await activate()
  await assert.rejects(db.exec('select trivia_private.activate_medusa()'), /Incomplete Mythology/)
  assert(!Object.hasOwn((await inv()).counts, medusa))
  await db.exec('set role anon')
  await assert.rejects(query('select public.solo_champions()'), { code: '42501' })
  await assert.rejects(query("select public.champion_battle('{}')"), { code: '42501' })
  await db.exec('reset role;set role authenticated')
  for (const sql of [
    'select * from trivia_private.champion_cards',
    'select * from trivia_private.champion_attempts',
    'select * from trivia_private.variant_attempts',
    'select trivia_private.activate_pangaea()',
    'select trivia_private.activate_medusa()',
    'select trivia_private.activate_caldera()',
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
  // An old Medusa portrait must neither disappear nor count as a victory.
  await query("update trivia_private.collection_progress set earned=array_append(earned,'portrait_medusa') where player=$1", [me])
  const geo = await rpc('start')
  await activateMedusa()
  const battle = (type, args = {}) => rpc(type, { champion: medusa, ...args })
  const equip = portrait => inv({ action: 'equip', changes: { portrait } })
  const initial = await inv()
  assert(initial.owned.includes('portrait_medusa'))
  assert.equal(initial.worn.portrait, boss)
  assert(!initial.owned.includes(medusa) && !initial.owned.includes(marble))
  await assert.rejects(equip(marble), { code: 'PT403' })
  await assert.rejects(equip(medusa), { code: 'PT403' })
  await mythology(me, 99)
  await assert.rejects(battle('start'), { code: 'PT403' })
  await mythology(me, 100)
  await assert.rejects(rpc('start', { champion: marble }), { code: 'PT403' })
  let myth = await battle('start')
  assert.match(myth.prompt, /^Myth test /)
  assert.equal(myth.owned, false)
  assert.equal((await battle('start')).key, myth.key)
  await assert.rejects(battle('answer', { key: geo.key, slot: 0 }), { code: 'PT409' })
  assert.equal((await rpc('start')).key, geo.key)
  for (let round = 0; round < 2; round++) {
    if (round) myth = await battle('start')
    assert.equal(myth.owned, !!round)
    for (let i = 0; i < 4; i++) {
      const grade = await battle('answer', { key: myth.key, slot: myth.options.findIndex(x => x.startsWith('A')) })
      if (i < 3) myth = await battle('next', { key: myth.key })
      else assert.equal(grade.end, 'won')
    }
    const reward = await equip(medusa)
    assert.equal(reward.worn.portrait, medusa)
    for (const id of [boss, medusa, 'portrait_medusa']) assert(reward.owned.includes(id))
    assert(!reward.owned.includes(marble))
    await assert.rejects(equip(marble), { code: 'PT403' })
    assert.equal(reward.balance, initial.balance)
    assert.equal(reward.xp.mythology, 100)
  }

  const quiz = (type, args = {}, player = me) => rpc(type, { champion: marble, ...args }, player)
  await mythology(me, 999)
  await assert.rejects(quiz('start', { xp: 1000 }), { code: 'PT403' })
  await mythology(me, 1000)
  await assert.rejects(equip(marble), { code: 'PT403' })
  const jade = await battle('start')
  const lava = (type, args = {}, player = me) => rpc(type, { champion: caldera, ...args }, player)
  await assert.rejects(lava('start'), { code: 'PT403' })
  assert(!Object.hasOwn((await inv()).counts, caldera))
  const enable = 'select trivia_private.activate_caldera()'
  await db.exec(enable)
  await db.exec(enable)
  assert.equal((await inv()).counts[caldera], 0)
  const geography = xp => query(
    "update public.player_category_progress set xp=$1,level=trivia_private.category_level_for_xp($1) where player_id=$2 and category_id='geography'",
    [xp, me],
  )
  await geography(999)
  await assert.rejects(lava('start', { xp: 1000, bank: medusa, category: 'mythology' }), { code: 'PT403' })
  await geography(1000)
  await assert.rejects(equip(caldera), { code: 'PT403' })
  const oracle = await quiz('start')
  const volcano = await lava('start', { bank: medusa })
  assert.notEqual(oracle.key, volcano.key)
  await assert.rejects(lava('answer', { key: oracle.key, slot: 0 }), { code: 'PT409' })
  await assert.rejects(quiz('answer', { key: volcano.key, slot: 0 }), { code: 'PT409' })
  assert.equal((await quiz('start')).key, oracle.key)
  assert.equal((await lava('start')).key, volcano.key)
  for (const [play, reward, bank] of [[quiz, marble, medusa], [lava, caldera, boss]]) {
    const drawn = { medium: [], hard: [] }
    const recent = []
    for (let attempt = 0; attempt < 12; attempt++) {
      let card = await play('start')
      assert.equal(card.owned, attempt >= 2)
      assert.equal(card.done, 0)
      if (!attempt) {
        assert.equal((await battle('start')).key, jade.key)
        await assert.rejects(play('answer', { key: jade.key, slot: 0 }), { code: 'PT409' })
        await assert.rejects(battle('answer', { key: card.key, slot: 0 }), { code: 'PT409' })
        await assert.rejects(play('next', { key: card.key }), { code: 'PT409' })
        await assert.rejects(play('answer', { key: card.key, slot: 3 }), { code: 'PT400' })
      }
      for (let i = 0; i < 7; i++) {
        const tier = [0, 2, 4].includes(i) ? 'medium' : 'hard'
        assert.match(card.prompt, bank === boss ? /^Test question / : /^Myth test /)
        assert(card.remaining > 0 && card.remaining <= 15000)
        const n = Number(card.prompt.split(' ').at(-1))
        assert(tier === 'medium' ? n >= 25 && n <= 60 : n >= 61 && n <= 84)
        assert(!recent.slice(-14).includes(n))
        recent.push(n)
        drawn[tier].push(n)
        assert.deepEqual(Object.keys(card).sort(), ['correct','done','hits','key','options','owned','prompt','remaining'])
        const resume = await play('start')
        assert.equal(resume.key, card.key)
        assert(resume.remaining <= card.remaining)
        assert.equal(resume.hits.length, i)
        const expired = !attempt && i === 6
        if (expired) await query('update trivia_private.variant_attempts set deadline=now() where player=$1 and bank=$2', [me, bank])
        const miss = i === 5 && attempt < 2
        const input = { key: card.key, slot: card.options.findIndex(v => v.startsWith(miss ? 'B' : 'A')), correct: 7 }
        const grade = await play('answer', input)
        assert.equal(grade.hit, !(expired || miss))
        if (expired) assert.equal(grade.slot, -1)
        assert.deepEqual(await play('answer', { ...input, slot: -1 }), grade)
        assert.equal(grade.end, i !== 6 ? '' : attempt ? 'won' : 'lost')
        if (attempt <= 1 && (attempt === 0 || i < 6)) assert(!(await inv()).owned.includes(reward))
        if (i < 6) {
          card = await play('next', input)
          await assert.rejects(play('answer', input), { code: 'PT409' })
        } else {
          assert.equal(grade.correct, Math.min(5 + attempt, 7))
          await assert.rejects(play('next', input), { code: 'PT409' })
        }
      }
    }
    assert.equal(new Set(drawn.medium).size, 36)
    for (const i of [0, 24]) assert.equal(new Set(drawn.hard.slice(i, i + 24)).size, 24)
    const equipped = await equip(reward)
    assert.equal(equipped.worn.portrait, reward)
    assert.equal(equipped.xp.geography, 1000)
    if (reward === marble) assert(!equipped.owned.includes(caldera))
  }
  const look = await equip(marble)
  assert.equal(look.worn.portrait, marble)
  assert.equal(look.xp.mythology, 1000)
  assert.equal(look.balance, initial.balance)
  const { earned } = await query('select earned from trivia_private.collection_progress where player=$1', [me])
  for (const id of [medusa, marble, caldera]) assert.equal(earned.filter(v => v === id).length, 1)
  await mythology(other, 1000)
  await mythology(guest, 1000)
  await assert.rejects(quiz('start', {}, guest))
  let solo = await quiz('start', {}, other)
  assert.equal(solo.owned, false)
  await assert.rejects(quiz('answer', { key: solo.key, slot: 0 }), { code: 'PT409' })
  const stranger = await call(other, 'rush_collection', {})
  assert(!stranger.owned.includes(medusa) && !stranger.owned.includes(marble))
  for (let i = 0; i < 7; i++) {
    const input = { key: solo.key, slot: solo.options.findIndex(v => v.startsWith('A')) }
    const grade = await quiz('answer', input, other)
    if (i < 6) solo = await quiz('next', input, other)
    else assert.equal(grade.end, 'won')
  }
  const onlyMarble = await call(other, 'rush_collection', { action: 'equip', changes: { portrait: marble } })
  assert.equal(onlyMarble.worn.portrait, marble)
  assert(!onlyMarble.owned.includes(medusa))
  await query("update trivia_private.portrait_rules set rule=rule||'{\"enabled\":false}' where id=$1", [marble])
  await assert.rejects(quiz('start'), { code: 'PT403' })
  assert((await inv()).owned.includes(marble))
  assert.equal((await lava('start')).owned, true)
  await query("update trivia_private.portrait_rules set rule=rule||'{\"enabled\":false}' where id=$1", [caldera])
  await db.exec(enable)
  await assert.rejects(lava('start'), { code: 'PT403' })
  assert((await inv()).owned.includes(caldera))
  const player = await account('Scholar')
  const inventory = () => call(player, 'rush_collection', {})
  const attempt = (champion, type = 'start', args = {}) =>
    call(player, 'champion_battle', { champion, type, ...args })
  const install = id => query('select trivia_private.activate_champion($1)', [id])
  for (const role of ['anon', 'authenticated', 'service_role']) {
    assert.equal((await query(
      "select has_function_privilege($1,'trivia_private.activate_champion(text)','execute') allowed", [role],
    )).allowed, false)
  }
  await assert.rejects(install(boss), /Unknown expansion/)
  for (const { bank, skin, category } of expansion) {
    await assert.rejects(install(bank), /Incomplete champion/)
    for (const id of [bank, skin]) assert(!Object.hasOwn((await inventory()).counts, id))
    assert(!Object.hasOwn(await shortcuts(player), bank))
    await activatePair(db, bank)
    await setProgress(db, player, category, 99)
    for (const id of [bank, skin]) {
      assert.deepEqual((await shortcuts(player))[id], { xp: 99, owned: false })
      assert(Object.hasOwn((await inventory()).counts, id))
      await assert.rejects(attempt(id, 'start', { category: 'geography', xp: 1000 }), { code: 'PT403' })
    }
    await setProgress(db, player, category, 100)
    const battleTurn = await attempt(bank)
    assert(battleTurn.prompt.startsWith(bank + ' sample '))
    await setProgress(db, player, category, 999)
    await assert.rejects(attempt(skin), { code: 'PT403' })
    await setProgress(db, player, category, 1000)
    // A quiz can be won first, even with a battle already open in the same bank.
    for (const id of [skin, bank]) {
      let turn = await attempt(id)
      if (id === bank) assert.equal(turn.key, battleTurn.key)
      const length = id === skin ? 7 : 4
      for (let n = 1; n <= length; n++) {
        assert(turn.prompt.startsWith(bank + ' sample '))
        assert(!('solution' in turn || 'fact' in turn))
        const slot = turn.options.findIndex(value => value.startsWith(n === 7 ? 'B' : 'A'))
        const receipt = await attempt(id, 'answer', { key: turn.key, slot })
        assert.equal(receipt.end, n === length ? 'won' : '')
        if (n < length) turn = await attempt(id, 'next', { key: turn.key })
      }
      const equipped = await call(player, 'rush_collection', { action: 'equip', changes: { portrait: id } })
      assert.equal(equipped.worn.portrait, id)
      assert.equal(equipped.owned.includes(bank), id === bank)
      assert(equipped.owned.includes(skin))
      assert.deepEqual((await shortcuts(player))[id], { xp: 1000, owned: true })
      assert.equal((await shortcuts(low))[id].owned, false)
    }
    await query("update trivia_private.portrait_rules set rule=rule||'{\"enabled\":false}' where id=$1", [skin])
    assert(!Object.hasOwn(await shortcuts(player), skin))
    assert(Object.hasOwn(await shortcuts(player), bank))
    await install(bank)
    await assert.rejects(attempt(skin), { code: 'PT403' })
    assert((await inventory()).owned.includes(skin))
  }
  for (const legacy of ['portrait_cyber_ronin', 'portrait_plague_doctor']) {
    await assert.rejects(attempt(legacy), { code: 'PT403' })
    assert(!(await inventory()).owned.includes(legacy))
  }
  await query('delete from auth.users where id=$1', [me])
  assert.equal((await query('select count(*)::int as total from trivia_private.champion_attempts where player=$1', [me])).total, 0)
  assert.equal((await query('select count(*)::int as total from trivia_private.variant_attempts where player=$1', [me])).total, 0)
  console.log('Champion SQL passed: privacy, eligibility, expiry, rotation, retry, award, rematch and equipment.')
} finally {
  await db.close()
}
