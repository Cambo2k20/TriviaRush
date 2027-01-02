import assert from 'node:assert/strict'
import { fixture, boss } from './fixture.mjs'

// Real collection, RPC definitions and arena against throwaway accounts and synthetic cards.
export async function checkChampions(browser, installFixture, origin) {
  const { db, account, activate, call } = await fixture()
  try {
    await activate()
    for (const width of [1280, 390]) {
      const me = await account('Atlas' + width, width === 390 ? 99 : 100)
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
        await col.locator('.championCard').waitFor()
        if (width === 390) {
          await col.getByText('99 / 100 XP').waitFor()
          assert.equal(await col.locator('[data-act="duelBoss"]').count(), 0)
          await db.query('update public.player_category_progress set xp=100,level=2 where player_id=$1', [me])
          await page.reload()
          await page.locator('#globalPlayerProfile .rush-player-title').waitFor()
          await page.locator('#globalShopButton').click()
          await click('tab:champions')
        }
        await click('duelBoss')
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
      } finally {
        await page.close()
      }
    }
    console.log('PASS Geography champion in desktop and phone layouts')
  } finally {
    await db.close()
  }
}
