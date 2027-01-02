import assert from 'node:assert/strict'

// Exercise the real shell through its intercepted Supabase transport.
export async function checkRankings(browser, installFixture, origin) {
  const page = await browser.newPage({ viewport:{width:390,height:844}, hasTouch:true, reducedMotion:'reduce', serviceWorkers:'block' })
  try {
    await installFixture(page)
    await page.addInitScript(() => {
      window.fixtureAwards = (method,args) => {
        if (method === 'daily_hub_standings') return {data:{
          day:'2027-01-02',mode:args.p_mode,scope:args.p_scope,
          leaders:[{name:'Rose',points:420,rank:1,correct_count:4},{name:'Sky',points:340,rank:2,correct_count:3,is_you:true}]
        }}
        if (method === 'party_rankings'){
          const friends=args.p_scope==='friends'
          const rows=['Iona','CopperSky','Lumi'].slice(0,friends?2:3).map((name,i)=>({
            name,rank:i+1,slot:i,you:i===1,games:10,wins:7-i,diff:4-i,average:123.5
          }))
          return {data:{day:'2027-01-02',total:rows.length,rows,start:0}}
        }
        if (method !== 'rankings_page') return
        if (window.failRanking) return {error:{code:'503'}}
        const {p_scope:scope,p_period:period,p_start:offset} = args
        const total = scope === 'friends' ? 1 : period === 'today' ? 0 : 110
        const mine = total===1 ? 0 : 104
        const start = offset ?? Math.max(0,mine-2)
        const rows = []
        for (let i=0;i<total;i++) {
          if (i>=5 && Math.abs(i-mine)>2 && (i<start || i>=start+5)) continue
          rows.push({
            slot:i,account_number:i===mine?1234:4000+i,display_name:i===mine?'CopperSky':'Player '+(i+1),
            leaderboard_rank:i+1,high_score:2000-i*10,games_played:14,accuracy_percent:85.7,best_streak:6,
            wins:total-i,losses:4,draws:1,win_rate:70,total_duel_score:12345,is_current_player:i===mine
          })
        }
        return {data:{total,start,rows,day:'2027-01-02'}}
      }
      localStorage.setItem('rush.rankings.1.player.places', JSON.stringify({'solo/global/all/all/overall':{self:107,4103:103}}))
    })
    const at = s => page.locator(s).first()
    const click = s => at(s).tap()
    const select = (key,value) => at('select[data-filter='+key+']').selectOption(value)
    const rank = async () => (await at('.rk-row .rk-rank').innerText()).split('\n')[0]
    await page.goto(origin)
    await at('#homeRankList li').waitFor()
    await click('#leaderboardButton:visible')
    assert.equal(await rank(), '#103')
    assert.equal(await at('.rk-standing .rk-up').innerText(), '↑ 2 places')
    assert.equal(await at('.rk-row .rk-down').innerText(), '↓ 1')
    await click('.rk-since')
    assert.match(await at('.rk-path').innerText(), /#107 → #105/)
    await click('.rk-detail .rk-secondary')
    await click('.rk-standing .rk-primary')
    assert.match(await at('.rk-gap').innerText(), /10 points behind Player 104/)
    await click('.rk-detail .rk-secondary')
    assert.equal(await rank(), '#103')
    await click('.rk-pages .next')
    assert.equal(await rank(), '#108')
    assert.equal(await at('.rk-pages .next').isDisabled(), true)
    await click('.rk-tabs button:last-child')
    assert.equal(await rank(), '1')
    await click('.rk-tabs button:first-child')
    assert.equal(await rank(), '#103')
    await select('period','today')
    assert.match(await at('.rk-message').innerText(), /No ranked results/)
    assert.equal(await page.locator('.rk-since').count(),0)
    await select('period','all')
    await click('[data-choice=scope-friends]')
    assert.equal(await rank(), '1')
    assert.equal(await page.locator('.rk-since').count(),0)
    await click('.rk-arena .rk-link')
    await select('mode','duels')
    await select('format','turn_based')
    await click('#closeLeaderboardButton')
    await page.evaluate(()=>document.getElementById('leaderboardButton').click())
    await at('.rk-row').waitFor()
    assert.equal(await at('select[data-filter=format]').inputValue(),'turn_based')
    assert.equal(await at('[data-choice=scope-friends]').getAttribute('aria-pressed'),'true')
    assert.equal(await at('.rk-compact .rk-link').getAttribute('aria-expanded'),'false')
    assert.equal(await at('.rk-since .rk-flat').innerText(),'Unchanged')
    await page.evaluate(()=>{window.failRanking=true})
    await click('[data-choice=scope-global]')
    await at('.rk-message button').waitFor()
    assert.equal(await page.locator('.rk-row').count(),0)
    await page.evaluate(()=>{window.failRanking=false})
    await click('.rk-message button')
    assert.equal(await rank(), '#103')
    await select('mode','dailies')
    await select('daily','estimate')
    await at('.rk-row').waitFor()
    assert.equal(await page.locator('.rk-person.profileTarget').count(),0)
    await click('.rk-standing .rk-primary')
    assert.match(await at('.rk-detail').innerText(), /Exact/)
    await select('mode','party')
    await at('.rk-row').waitFor()
    assert.equal(await page.locator('[data-choice=scope-server]').count(),0)
    assert.equal(await page.locator('.rk-row').count(),3)
    assert.match(await at('.rk-standing').innerText(),/1 win behind Iona/)
    await click('.rk-standing .rk-primary')
    assert.match(await at('.rk-detail').innerText(),/Round diff/)
    await click('[data-choice=scope-friends]')
    await at('.rk-row').waitFor()
    assert.equal(await page.locator('.rk-row').count(),2)
    assert.equal(await page.locator('.rk-since').count(),0)
    await click('[data-choice=scope-global]')
    await at('.rk-row').waitFor()
    assert.equal(await page.locator('.rk-person.profileTarget').count(),0)
    console.log('PASS Rankings paging, changes, rivals, compact view, saved filters, retries and server restrictions')
  } finally { await page.close() }
}
