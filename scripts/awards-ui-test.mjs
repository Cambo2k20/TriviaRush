import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Use real title definitions, with no server session or player records.
const catalogue = readFileSync('wardrobe.js', 'utf8')
export const items = JSON.parse(catalogue.slice(catalogue.indexOf('DB=') + 3, catalogue.indexOf('};') + 1)).titles
export function mockAwards({ items, stage }) {
  const user = window.fixtureProfile({ viewer: 1234 })
  const empty = stage === 'new', full = stage === 'full'
  const xp = empty ? {} : { science: 1000, nature_animals: 470, history: 126, geography: 180, sport: 135 }
  const titles = items.filter(t => t.mastery).map(t => {
    const currentXp = full ? 4500 : xp[t.category] || 0
    return { id: t.id, name: t.name, categoryName: t.group, categoryId: t.category, level: t.level, currentXp,
      currentLevel: full ? 10 : currentXp >= 1000 ? 5 : currentXp >= 300 ? 3 : currentXp >= 100 ? 2 : 1,
      requiredXp: t.target, unlocked: currentXp >= t.target }
  })
  const counts = { ach_roller: 2, ach_quick: 2, ach_boss: 12, ach_google: 78, ach_jack: 2, ach_conqueror: 1 }
  const earned = ['ach_rookie','ach_mountaineer','ach_king','ach_roll','ach_comeback','ach_banker','ach_safe','ach_perfect']
  const achievements = items.filter(t => !t.mastery).map(t => {
    const unlocked = full || (!empty && earned.includes(t.id))
    return { id: t.id, name: t.name, description: t.goal, group: t.group, unlocked, target: t.target,
      current: unlocked ? t.target : empty ? 0 : counts[t.id] || 0 }
  })
  const medals = Object.fromEntries(achievements.filter(t => t.unlocked).map(t => [t.id, ['03 Dec 2026', 21]]))
  const badges = titles.filter(t => t.unlocked).map(t => t.id)
  const owned = [...badges, ...Object.keys(medals), ...Object.values(user.look)]
  const goals = { day: new Date().toISOString().slice(0,10), payouts: false, goals: [
    { label: 'Answer five questions', current: empty ? 0 : 5, target: 5, status: empty ? 'open' : 'complete', coins: 5 },
    { label: 'Get three right in one game', current: empty ? 0 : 3, target: 3, status: empty ? 'open' : 'complete', coins: 5 },
    { label: 'Play a group race and a team Climb', current: 0, target: 2, status: 'open', coins: 10 },
  ] }
  const state = window.awardTest = { tracked: null, calls: [], title: empty ? null : user.title,
    pins: empty ? [] : ['ach_king', 'ach_roll', 'ach_comeback'], goals, titles, achievements }
  function equip(id) {
    if (id && !owned.includes(id)) throw Error('Locked title')
    state.title = id
  }
  const result = data => ({ data, error: null })
  window.fixtureAwards = (method, args) => {
    const a = args?.p_args || {}
    state.calls.push(method)
    if (method === 'player_showcase') {
      const p = window.fixtureProfile(a)
      if (a.settings) state.pins = a.settings.featured
      return result({ ...p, featured: state.pins, title: state.title || '', badge: empty ? '' : user.badge,
        medals: a.view ? Object.fromEntries(state.pins.map(id => [id, medals[id]])) : medals,
        badges: a.view ? [] : badges })
    }
    if (method === 'get_my_global_progression') return result({ level: 18, total_xp: 12500, credited_games: 47, xp_to_next_level: 580, progress_percent: 42 })
    if (method === 'equip_title') equip(args.p_title_id)
    if (method === 'my_tracked_award') {
      const change = args.p_change
      if (change && change.expected !== state.tracked) return { error: { code: 'PT409' } }
      if (change) state.tracked = change.title
      return result({ track: state.tracked })
    }
    if (method === 'get_my_titles' || method === 'equip_title') {
      if (state.fail) return { error: { code: 'unavailable' } }
      return result({ titles, achievements, goals, equippedId: state.title })
    }
    if (method === 'rush_collection') {
      if (a.action === 'track') state.tracked = a.item
      if (a.action === 'results') return result({ tracked: state.tracked ?
        { name: items.find(t => t.id === state.tracked)?.name || 'Character goal', done: owned.includes(state.tracked) } : null, rewards: [] })
      if (a.action === 'equip' && 'title' in a.changes) equip(a.changes.title)
      return result({ alias: user.n, owned, worn: { ...user.look, title: state.title }, track: state.tracked,
        balance: 780, spending: false, counts, xp })
    }
    if (method === 'get_my_player_card') return result({ balance: 780,
      progression: { level: 18, total_xp: 12500, progress_percent: 42 },
      appearance: { title: items.find(t => t.id === state.title)?.name || '', cosmetics: user.look } })
  }
}

export async function checkAwards(browser, install, origin, capture = async () => {}) {
  for (const [stage, width, height] of [['mid', 390, 844], ['new', 320, 640], ['full', 960, 605], ['mid', 1366, 880]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, serviceWorkers: 'block' })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await install(page)
    await page.addInitScript(mockAwards, { items, stage })
    const f = page.frameLocator('#playerShowcase iframe'), w = page.frameLocator('#rushCollection iframe')
    const act = (k, frame = f) => frame.locator('[data-act="' + k + '"]:visible').first().click()
    const shot = async (name, frame = f) => {
      await frame.locator('body').evaluate(async el => {
        await document.fonts.ready
        if (el.scrollWidth > el.clientWidth + 1) throw Error('Horizontal overflow ' + el.scrollWidth + '/' + el.clientWidth)
      })
      await capture(page, width + '-' + name)
    }
    try {
      await page.goto(origin)
      await page.locator('#globalPlayerProfile').getByText('CopperSky', { exact: true }).first().waitFor()
      if (width === 960) await page.evaluate(() => document.documentElement.dataset.discordHost = 'activity')
      await page.locator('#accountButton:visible').first().click()
      await page.locator('#accountAwards').waitFor()
      assert.equal(await page.locator('#accountMastery:visible,#accountProgressionPanel:visible,#accountCategoryMasteryPanel:visible').count(), 0)
      await capture(page, width + '-account')
      await page.locator('#accountAwards').click()
      await f.locator('.awFocus').waitFor()
      await shot('home')
      if (stage === 'new') assert.match(await f.locator('#myAwards').innerText(), /Start here/)
      if (stage === 'full') assert.match(await f.locator('#myAwards').innerText(), /All awards earned/)
      await act('aw:goals')
      await f.locator('.goal-line').first().waitFor()
      await shot('goals')
      await act('aw:back')
      await act('aw:subjects')
      assert.equal(await f.locator('.awList button').count(), 16)
      await shot('subjects')
      await act('aw:back')
      await act('aw:groups')
      await shot('groups')
      await act('aw:list:all')
      assert.equal(await f.locator('.awList button').count(), 20)
      await shot('list')
      await act('tab:awards')
      if (stage !== 'mid') continue
      await act('aw:detail:ach_roll')
      await shot('trophy')
      await act('aw:try:ach_roll')
      await w.locator('[data-act="equip"]:visible').first().waitFor()
      await shot('preview', w)
      assert.equal(await page.evaluate(() => window.awardTest.title), 'nature_animals_3')
      await act('back', w)
      await f.locator('[data-act="aw:try:ach_roll"]').waitFor()
      assert.equal(await page.evaluate(() => window.awardTest.title), 'nature_animals_3')
      await act('aw:try:ach_roll')
      await act('equip', w)
      await f.locator('.awMessage').waitFor()
      assert.equal(await page.evaluate(() => window.awardTest.title), 'ach_roll')
      assert.equal(await page.evaluate(() => window.awardTest.pins.length), 3)
      await act('aw:back')
      await act('aw:detail:ach_google')
      await act('aw:track:ach_google')
      await f.locator('.awFocus').waitFor()
      assert.equal(await page.evaluate(() => window.awardTest.tracked), 'ach_google')
      await act('view-as')
      const reads = () => page.evaluate(() => window.awardTest.calls.filter(x => x === 'get_my_titles').length)
      const before = await reads()
      await act('view:visitor')
      await f.locator('.viewer').waitFor()
      assert.equal(await f.locator('#myAwards,.awTrack,.goal-board').count(), 0)
      assert.equal(await reads(), before)
      await act('exit')
      await f.locator('.awFocus').waitFor()
      await act('aw:subjects')
      await act('aw:subject:science_7')
      await shot('science')
      await act('aw:track:science_7')
      await f.locator('.awFocus').waitFor()
      await act('aw:groups')
      await act('aw:list:earned')
      await act('aw:detail:ach_banker')
      await act('aw:feature:ach_banker')
      await act('aw:replace:ach_king')
      await f.getByText('Remove from featured', { exact: true }).waitFor()
      assert.deepEqual(await page.evaluate(() => window.awardTest.pins), ['ach_banker','ach_roll','ach_comeback'])
      await act('tab:awards')
      await act('back')
      await page.locator('#accountLook').click()
      await act('slot:title', w)
      await act('choose:science_10', w)
      await act('goal:science_10', w)
      await f.locator('.selectedStep').waitFor()
      assert.match(await f.locator('.selectedStep').innerText(), /Nobel Laureate/)
      await shot('requirement')
      await act('aw:back')
      await w.locator('[data-act="goal:science_10"]:visible').first().waitFor()
      await act('back', w)
      await page.evaluate(() => window.awardTest.fail = true)
      await page.locator('#accountAwards').click()
      await f.locator('[role=alert]').waitFor()
      await page.evaluate(() => window.awardTest.fail = false)
      await act('aw:retry')
      await f.locator('.awFocus').waitFor()
      await act('back')
      await page.locator('#closeAccountDialogButton').click()
      await page.evaluate(() => {
        const state = window.awardTest
        state.tracked = 'ach_banker'
        const slot = document.getElementById('soloAchievements')
        const data = { titles: state.achievements.filter(t => ['ach_banker','ach_safe'].includes(t.id)) }
        document.querySelectorAll('.screen.active').forEach(n => n.classList.remove('active'))
        document.getElementById('resultsScreen').classList.add('active')
        const api = window.TriviaRushAchievements
        api.result(slot, data, async id => window.fixtureAwards('equip_title', { p_title_id: id }))
        api.mastered(slot, 'sample', [{ unlocked_titles: ['Professor'] }])
        api.review(slot, data, 'sample', async () => ({ inventory: state, tracked: state.tracked }))
      })
      await page.locator('#soloAchievements .new-award button').first().click()
      await page.locator('#soloAchievements .reviewAwards').click()
      await f.locator('.awReveal').waitFor()
      assert.equal(await f.locator('.awReveal .awTile').count(), 3)
      assert.equal(await page.evaluate(() => window.awardTest.title), 'ach_banker')
      await shot('celebration')
      await act('aw:select:science_5')
      assert.match(await f.locator('.awReveal h2').innerText(), /Professor/)
      await act('back')
      await page.locator('#soloAchievements .reviewAwards').waitFor()
      await page.evaluate(() => {
        const dialog = document.getElementById('dailyServerDialog')
        dialog.showModal()
        const daily = document.getElementById('dailyResult')
        if (window.RushProfiles.open()) throw Error('Timed daily must stay in front')
        daily.hidden = false
        const api = window.TriviaRushAchievements, slot = document.getElementById('dailyAchievements')
        const state = window.awardTest
        const data = { titles: state.achievements.filter(t => t.id === 'ach_safe') }
        api.result(slot, data, async () => ({}))
        api.review(slot, data, null, async () => ({ inventory: state }))
      })
      await page.locator('#dailyAchievements .reviewAwards').click()
      await f.locator('.awReveal').waitFor()
      await act('back')
      assert.ok(await page.locator('#dailyServerDialog[open]').isVisible())
    } catch (error) {
      await capture(page, width + '-error')
      console.log('Award errors', errors, (await page.locator('body').innerText()).slice(-200))
      throw error
    } finally {
      await page.close()
      assert.deepEqual(errors, [])
    }
    console.log('PASS Awards, tracking, privacy, pins and Collection at', width)
  }
}
