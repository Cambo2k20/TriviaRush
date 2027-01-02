import assert from 'node:assert/strict'

export function mockProfiles() {
  const self = {
    number: 1234,
    n: 'CopperSky',
    lv: 18,
    title: 'nature_animals_3',
    look: {
      portrait: 'portrait_tartan_terror',
      banner: 'banner_highland_sunset',
      frame: 'frame_best_in_show',
      plate: 'neon_rush',
    },
  }
  const rival = {
    number: 1233,
    n: 'River',
    lv: 21,
    title: 'ach_roll',
    look: {
      portrait: 'portrait_dj_capybara',
      banner: 'banner_midnight_frequency',
      frame: 'frame_on_air',
      plate: 'arcade',
      colour: 'mint',
    },
  }
  const medals = Object.fromEntries(
    ['ach_king', 'ach_comeback', 'ach_google', 'ach_roll'].map((k) => [k, ['03 Dec 2026', 25]]),
  )
  let preferences = {
    featured: Object.keys(medals).slice(0, 3),
    motto: 0,
    badge: 'nature_animals_3',
    mode: 'rush',
    category: 'nature_animals',
    signature: 'solo',
    career: 'friends',
    awards: 'private',
  }
  window.fixtureProfile = ({ viewer, account, view, settings }) => {
    if (viewer !== self.number) throw Error('Wrong player')
    if (settings) preferences = settings
    const own = !account || account === self.number
    const { career, awards, ...prefs } = preferences
    const visible = own && !view
    const profile = own ? self : { ...rival, number: account }
    return {
      ...profile,
      ...prefs,
      self: own,
      view,
      relationship: own ? 'none' : 'outgoing',
      value: 2700,
      ...(!own ? { viewer: self } : {}),
      ...(visible ? { privacy: { career, awards }, revision: 1 } : {}),
      ...(visible || (view === 'friend' && career === 'friends')
        ? { solo: [2700, 82.1, 11, 34], duels: [18, 6, 0, 9420], party: [14, 28, 1520, 7] }
        : {}),
      medals: visible ? medals : Object.fromEntries(prefs.featured.map((k) => [k, medals[k]])),
      allAwards: visible,
      badges: ['nature_animals_3'],
      rivals: view
        ? []
        : [
            {
              ...rival,
              number: account || rival.number,
              record: [6, 4, 1],
              recent: [
                ['live', 910, 860, 'win'],
                ['turn_based', 780, 900, 'loss'],
              ],
            },
          ],
    }
  }
}

export async function checkProfiles(browser, install, origin, shot = async () => {}) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 940 },
    serviceWorkers: 'block',
    hasTouch: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await install(page)
  await page.goto(origin)
  const frame = page.frameLocator('#playerShowcase iframe')
  const tap = async (a) =>
    frame
      .locator('[data-act="' + a + '"]:visible')
      .last()
      .tap()
  const fit = async () => {
    assert.equal(await frame.locator('body').evaluate((n) => n.scrollWidth > innerWidth + 1), false)
    assert.deepEqual(
      await frame.locator('img').evaluateAll(async (images) => {
        await Promise.allSettled(images.map((i) => i.decode()))
        return images.filter((i) => !i.naturalWidth).map((i) => i.src)
      }),
      [],
    )
  }
  try {
    await page.locator('#globalPlayerProfile .rush-player-title').waitFor()
    await page.locator('#globalPlayerProfile').tap()
    await frame.locator('.profileBody').waitFor()
    await fit()
    await shot(page, 'profile')
    await tap('award:ach_king')
    assert.match(await frame.locator('dialog').innerText(), /25%/)
    await tap('dismiss')
    await tap('edit')
    await tap('pins:edit')
    await tap('toggle:ach_king')
    await tap('toggle:ach_roll')
    await tap('return-edit')
    await tap('save')
    await frame.locator('[data-act="award:ach_roll"]').waitFor()
    await tap('view-as')
    await tap('view:visitor')
    await frame.locator('.viewer').waitFor()
    assert.equal(await frame.locator('.wallet,.xp').count(), 0)
    await tap('tab:career')
    await frame.getByText('Career is private').waitFor()
    await tap('view-as')
    await tap('view:friend')
    await frame.getByText('Career stats').waitFor()
    await tap('exit')
    await frame.locator('.viewer').waitFor({ state: 'detached' })
    for (const [width, height] of [
      [1024, 640],
      [320, 640],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height })
      for (const tab of ['overview', 'awards', 'career', 'rivalry']) {
        await tap('tab:' + tab)
        await fit()
        if (tab === 'rivalry') assert.match(await frame.locator('.score').innerText(), /6\s*–\s*4/)
        if (width === 390 && (tab === 'overview' || tab === 'rivalry')) await shot(page, tab)
      }
    }
    await tap('back')
    await page.locator('#globalShopButton:visible').first().click()
    const wardrobe = page.frameLocator('#rushCollection iframe')
    await wardrobe.locator('.profileButton').click()
    await wardrobe.locator('[data-act="viewPublic"]').click()
    await frame.locator('.quick').waitFor()
    await tap('expand')
    await frame.locator('.viewer').waitFor()
    assert.equal(await frame.locator(".wallet,.xp,[data-act='edit']").count(), 0)
    await tap('back')
    await frame.locator('.quick').waitFor()
    await tap('close')
    await wardrobe.locator('dialog[open]').waitFor()
    await page.evaluate(() => window.rushWardrobe.close())
    await page.locator('#leaderboardButton:visible').first().click()
    await page.locator('#leaderboardList .profileTarget:visible').first().tap()
    await frame.locator('.quick').waitFor()
    await fit()
    await shot(page, 'quick')
    await tap('expand')
    await tap('tab:rivalry')
    await frame.locator('.battle').waitFor()
    await tap('back')
    await tap('challenge:1233')
    await tap('turn_based:1233')
    await page.locator('#duelConfigDialog[open]').waitFor()
    assert.equal(await page.locator('#duelInviteAccount').inputValue(), '1233')
    assert.equal(await page.locator('#duelFormatSelect').inputValue(), 'turn_based')
    await page.keyboard.press('Escape')
    await page.locator('#socialTab-friends').click()
    await page.locator('#socialPanel-friends .profileTarget').first().click()
    await frame.locator('.quick').waitFor()
    assert.match(await frame.locator('.context').innerText(), /Head to head/i)
    await page.evaluate(() => (document.documentElement.dataset.discordLayout = 'pip'))
    await page.locator('#playerShowcase').waitFor({ state: 'detached' })
    assert.deepEqual(errors, [])
    console.log(
      'PASS player cards, edits, visitor and friend visibility, awards, rivalry, ranking and duel setup',
    )
  } finally {
    await page.close()
  }
}
