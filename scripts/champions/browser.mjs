import assert from 'node:assert/strict'
import { fixture, boss, medusa, marble, caldera, expansion, activatePair, setProgress } from './fixture.mjs'

// Real collection, RPC definitions and arena against throwaway accounts and synthetic cards.
export async function checkChampions(browser, installFixture, origin) {
  const { db, account, activate, activateMedusa, mythology, call } = await fixture()
  try {
    await activate()
    for (const width of [1280, 390]) {
      const me = await account('Atlas' + width, width === 390 ? 99 : 100)
      if (width === 390) await mythology(me, 99)
      const page = await browser.newPage({ viewport: { width, height: 820 }, serviceWorkers: 'block' })
      try {
        await installFixture(page)
        for (const [name, fn] of [
          ['collectionRpc', 'rush_collection'],
          ['championRpc', 'champion_battle'],
        ]) {
          await page.exposeFunction(name, async (args) => ({ data: await call(me, fn, args) }))
        }
        await page.goto(origin)
        await page.locator('#globalPlayerProfile .rush-player-title').waitFor()
        await page.locator('#globalShopButton').click()
        const col = page.frameLocator('#rushCollection iframe')
        const click = (key) =>
          col
            .locator('[data-act="' + key + '"]:visible')
            .first()
            .click()
        await click('tab:champions')
        // First visit before the second bank is active still has one card.
        if (width === 1280) {
          await col.locator('.championCard').waitFor()
          assert.equal(await col.locator('.championCard').count(), 1)
          await activateMedusa()
          await mythology(me, 99)
          await page.reload()
          await page.locator('#globalPlayerProfile .rush-player-title').waitFor()
          await page.locator('#globalShopButton').click()
          await click('tab:champions')
        }
        const gorgon = col.locator('[data-boss="mythology"]')
        await gorgon.getByText('99 / 100 XP').waitFor()
        assert.equal(await col.locator('.championCard').count(), 2)
        const labels = gorgon.locator('.bossStyle > span')
        assert.equal(await labels.count(), 2)
        assert(await labels.evaluateAll(nodes => nodes.every(node => {
          const label = node.getBoundingClientRect()
          const button = node.parentElement.getBoundingClientRect()
          return label.left >= button.left && label.right <= button.right &&
            label.top >= button.top && label.bottom <= button.bottom
        })))
        assert.equal(await gorgon.locator('[data-act^="duelBoss:"]').count(), 0)
        assert.equal(await gorgon.locator('[data-act="bossMastery:mythology_2"]').count(), 1)
        if (width === 390) {
          await col.locator('[data-boss="geography"]').getByText('99 / 100 XP').waitFor()
          assert.equal(await col.locator('[data-act^="duelBoss:"]').count(), 0)
          await db.query("update public.player_category_progress set xp=100,level=2 where player_id=$1 and category_id='geography'", [me])
          await page.reload()
          await page.locator('#globalPlayerProfile .rush-player-title').waitFor()
          await page.locator('#globalShopButton').click()
          await click('tab:champions')
        }
        await click('duelBoss:' + boss)
        const arena = col.frameLocator('#championArena iframe')
        const press = (key) =>
          arena
            .locator('[data-act="' + key + '"]:visible')
            .first()
            .click()
        await press('start')
        for (let i = 0; i < 4; i++) {
          await arena.locator('.answerBox:enabled').first().waitFor()
          await arena.locator('.answerBox').filter({ hasText: /A\d+$/ }).click()
          await press('next')
        }
        await press('equip')
        await press('home')
        await col.getByText('Equipped', { exact: true }).first().waitFor()
        assert.equal((await call(me, 'rush_collection', {})).worn.portrait, boss)
        await click('tab:discover')
        await col.locator('#catalogueResults').waitFor()
        assert(!/Waddles|Wee Nessie/.test(await col.locator('#landing').innerText()))
        await click('tab:look')
        await col.locator('.lookPane').waitFor()
        assert(await col.locator('.portrait[style*="champions/portrait.webp"]').count())
        await mythology(me, 100)
        await page.reload()
        await page.locator('#globalPlayerProfile .rush-player-title').waitFor()
        await page.locator('#globalShopButton').click()
        await click('tab:champions')
        await gorgon.locator('button[aria-pressed="true"][aria-label="Jade Viper · Level 2 battle"]').waitFor()
        // Viewing a locked variant must not grant a new battle draw or reset its clock.
        await click('duelBoss:' + medusa)
        await press('start')
        await arena.locator('.answerBox:enabled').first().waitFor()
        const firstTurn = await call(me, 'champion_battle', { champion: medusa, type: 'start' })
        await press('pause')
        await arena.locator('#modal [data-act="home"]').click()
        await click('bossStyle:' + marble)
        assert.match(await gorgon.locator('.championView > img').getAttribute('src'), /medusa-marble.webp/)
        await gorgon.getByText('100 / 1000 XP').waitFor()
        assert.equal(await gorgon.locator('[data-act="bossMastery:mythology_5"]').count(), 1)
        assert.equal(await gorgon.locator('[data-act^="duelBoss:"]').count(), 0)
        await click('bossStyle:' + medusa)
        await click('duelBoss:' + medusa)
        await arena.getByRole('heading', { name: 'Medusa' }).waitFor()
        assert.match(await arena.locator('#goals').innerText(), /1 \/ 2/)
        await arena.getByText('Win to unlock Jade Viper').waitFor()
        await press('start')
        await arena.locator('.answerBox:enabled').first().waitFor()
        const resumed = await call(me, 'champion_battle', { champion: medusa, type: 'start' })
        assert.equal(resumed.key, firstTurn.key)
        assert(resumed.remaining < firstTurn.remaining)
        assert.equal(await arena.locator('#ask').innerText(), firstTurn.prompt)
        for (let i = 0; i < 4; i++) {
          await arena.locator('.answerBox:enabled').first().waitFor()
          assert.match(await arena.locator('#ask').innerText(), /Myth test/)
          await arena.locator('.answerBox').filter({ hasText: /A\d+$/ }).click()
          await press('next')
        }
        await arena.getByText('Medusa unlocked!').waitFor()
        assert.match(await arena.locator('#goals').textContent(), /2 \/ 2/)
        await press('equip')
        await press('home')
        await gorgon.getByText('Equipped', { exact: true }).waitFor()
        const look = await call(me, 'rush_collection', {})
        assert.equal(look.worn.portrait, medusa)
        assert(!look.owned.includes(marble))
        await mythology(me, 1000)
        await page.reload()
        await page.locator('#globalPlayerProfile .rush-player-title').waitFor()
        await page.locator('#globalShopButton').click()
        await click('tab:champions')
        await click('bossStyle:' + marble)
        await gorgon.getByText('Quiz ready').waitFor()
        await click('duelBoss:' + medusa)
        await arena.getByRole('heading', { name: 'Marble Oracle' }).waitFor()
        assert.match(await arena.locator('#face').getAttribute('aria-label'), /Marble Oracle/)
        await arena.getByText('Lv 5').waitFor()
        await press('start')
        for (let i = 0; i < 7; i++) {
          await arena.locator('.answerBox:enabled').first().waitFor()
          assert.equal(await arena.locator('#hpLabel').innerText(), Math.min(i, 6) + '/7')
          await arena.locator('.answerBox').filter({ hasText: i === 6 ? /B\d+$/ : /A\d+$/ }).click()
          await press('next')
        }
        await arena.getByText('Marble Oracle unlocked!').waitFor()
        assert.match(await arena.locator('#goals').textContent(), /2 \/ 2/)
        await press('equip')
        await press('home')
        await gorgon.getByText('Equipped', { exact: true }).waitFor()
        assert.equal((await call(me, 'rush_collection', {})).worn.portrait, marble)
        await click('tab:look')
        await col.locator('.lookPane .marbleOracle').first().waitFor()
        await click('tab:champions')
        await click('bossStyle:' + medusa)
        await click('wearBoss:' + medusa)
        await gorgon.getByText('Equipped', { exact: true }).waitFor()
        assert.equal((await call(me, 'rush_collection', {})).worn.portrait, medusa)
        if (width === 1280) await db.exec('select trivia_private.activate_caldera()')
        const mountain = col.locator('[data-boss="geography"]')
        const openCaldera = async () => {
          await page.reload()
          await page.locator('#globalPlayerProfile .rush-player-title').waitFor()
          await page.locator('#globalShopButton').click()
          await click('tab:champions')
          await click('bossStyle:' + caldera)
        }
        await openCaldera()
        await mountain.getByText('100 / 1000 XP').waitFor()
        assert.equal(await mountain.locator('[data-act="bossMastery:geography_5"]').count(), 1)
        assert.equal(await mountain.locator('[data-act^="duelBoss:"]').count(), 0)
        await db.query("update public.player_category_progress set xp=1000,level=5 where player_id=$1 and category_id='geography'", [me])
        await openCaldera()
        await mountain.getByText('Quiz ready').waitFor()
        await mountain.getByRole('button', { name: 'Take Caldera quiz' }).click()
        await arena.getByRole('heading', { name: 'Caldera' }).waitFor()
        await arena.getByText('Score 6/7 to unlock Caldera').waitFor()
        const face = arena.locator('#face')
        assert.match(await face.evaluate(el => getComputedStyle(el).backgroundImage), /pangaea-caldera\.webp/)
        await press('start')
        for (let i = 0; i < 7; i++) {
          await arena.locator('.answerBox:enabled').first().waitFor()
          assert.match(await arena.locator('#ask').innerText(), /^Test question /)
          await arena.locator('.answerBox').filter({ hasText: i === 1 ? /B\d+$/ : /A\d+$/ }).click()
          await press('next')
        }
        await arena.getByText('Caldera unlocked!').waitFor()
        assert.match(await arena.locator('#goals').textContent(), /2 \/ 2/)
        await press('equip')
        await press('home')
        await mountain.getByText('Equipped', { exact: true }).waitFor()
        const finalLook = await call(me, 'rush_collection', {})
        assert.equal(finalLook.worn.portrait, caldera)
        for (const id of [boss, medusa, marble, caldera]) assert(finalLook.owned.includes(id))
        await click('tab:look')
        await col.locator('.lookPane .portrait[style*="champions/pangaea-caldera.webp"]').first().waitFor()
        await click('tab:champions')
        assert.equal(await col.locator('.championCard').count(), 2)
        assert(await col.locator('.championPage').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
      } finally {
        await page.close()
      }
    }
    for (const { bank } of expansion) await activatePair(db, bank)
    for (const width of [1280, 390]) {
      const me = await account('Reader' + width)
      for (const { category } of expansion) await setProgress(db, me, category, 1000)
      const page = await browser.newPage({ viewport: { width, height: 820 }, serviceWorkers: 'block' })
      try {
        await installFixture(page)
        await page.exposeFunction('soloChampionRpc', async () => ({ data: await call(me, 'solo_champions') }))
        await page.exposeFunction('collectionRpc', async args => ({ data: await call(me, 'rush_collection', args) }))
        await page.exposeFunction('championRpc', async args => ({ data: await call(me, 'champion_battle', args) }))
        await page.goto(origin)
        await page.locator('#globalPlayerProfile .rush-player-title').waitFor()
        await page.locator('#globalShopButton').click()
        const col = page.frameLocator('#rushCollection iframe')
        await col.locator('[data-act="tab:champions"]:visible').first().click()
        await col.locator('.championGrid.expanded').waitFor()
        assert.equal(await col.locator('.championCard').count(), 2 + expansion.length)
        assert(await col.locator('.championPage').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
        const arena = col.frameLocator('#championArena iframe')
        for (const { category, skin, art, variant, name } of expansion) {
          const card = col.locator('[data-boss="' + category + '"]')
          for (const quiz of [false, true]) {
            if (quiz) await card.locator('[data-act="bossStyle:' + skin + '"]').click()
            assert(await card.locator('.bossStyles').evaluate(el => el.scrollWidth <= el.clientWidth + 1))
            await card.locator('[data-act^="duelBoss:"]').click()
            await arena.getByRole('heading', { name: quiz ? variant : name, exact: true }).waitFor()
            for (const [selector, suffix] of [['#land', '-scene'], ['#face', quiz ? '-5' : '']]) {
              const url = await arena.locator(selector).evaluate(el => getComputedStyle(el).backgroundImage)
              assert(url.includes('champions/' + art + suffix + '.webp'), url)
            }
            await arena.locator('#collection').click()
            await col.locator('#championArena').waitFor({ state: 'detached' })
          }
        }
        await page.keyboard.press('Escape')
        await page.locator('#rushCollection').waitFor({ state: 'detached' })
        const choose = async category => {
          if (width > 800) await page.locator('.home-category-card[data-category-id="' + category + '"]').click()
          else await page.locator('#categorySelect').selectOption(category, { force: true })
        }
        const row = page.locator('#soloRival')
        await choose('mythology')
        await row.locator('.rivalDuel[data-locked="true"]').click()
        await col.locator('[data-act="bossMastery:mythology_2"]').waitFor()
        assert.equal(await col.locator('#championArena').count(), 0)
        await page.keyboard.press('Escape')
        await page.locator('#rushCollection').waitFor({ state: 'detached' })
        await setProgress(db, me, 'geography', 1000)
        await setProgress(db, me, 'mythology', 1000)
        await page.reload()
        await page.locator('#globalPlayerProfile .rush-player-title').waitFor()
        for (const { category, name, variant } of [
          { category: 'geography', name: 'Pangaea', variant: 'Caldera' },
          { category: 'mythology', name: 'Medusa', variant: 'Marble Oracle' },
          ...expansion,
        ]) {
          await choose(category)
          await row.locator('.rivalDuel[data-locked="false"]').waitFor()
          assert.match(await row.locator('.rivalDuel').innerText(), new RegExp(name))
          assert((await row.locator('.rivalQuiz').innerText()).includes(variant))
          assert(await row.evaluate(el => el.scrollWidth <= el.clientWidth + 1))
        }
        for (const category of ['mixed', 'nature_animals']) {
          await choose(category)
          assert(await row.isHidden())
        }
        for (const [category, button, heading] of [
          ['sport', '.rivalDuel', 'The Highlander'],
          ['gaming', '.rivalQuiz', 'Soul Vault'],
        ]) {
          await choose(category)
          await row.locator(button).click()
          await arena.getByRole('heading', { name: heading, exact: true }).waitFor()
          await arena.locator('#collection').click()
          await col.locator('#championArena').waitFor({ state: 'detached' })
          await page.keyboard.press('Escape')
          await page.locator('#rushCollection').waitFor({ state: 'detached' })
        }
      } finally {
        await page.close()
      }
    }
    console.log('PASS ten champions, paired arenas, Solo shortcuts and locked access on desktop and phone layouts')
  } finally {
    await db.close()
  }
}
