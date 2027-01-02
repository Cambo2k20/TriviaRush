'use strict'
// Collection owns the account and outfit. The arena receives a turn at a time.
window.createChampions = ({ champion, user, host, btn, ico, render, refresh, equip }) => {
  const owned = () => user.owned.includes(champion.id)
  const wearing = () => user.worn.portrait === champion.id
  const xp = () => user.xp.geography || 0
  const profile = () => host.navigate('champProfile', window)
  let message = ''

  function view() {
    const ready = xp() >= 100
    const status = wearing() ? 'Equipped' : owned() ? 'Collected' : ready ? 'Battle ready' : 'Locked'
    const hint = owned()
      ? 'You defeated the Geography champion.'
      : ready
        ? 'Defeat Pangaea to unlock his portrait.'
        : 'Reach Geography Level 2 to challenge Pangaea.'
    const lobby = host.context(window).lobby
    const award = !owned()
      ? ''
      : wearing()
        ? btn('tab:look', 'My Look', 'secondary')
        : btn('wearBoss', 'Equip Pangaea', 'primary')
    const action = !ready
      ? btn('bossMastery', 'View mastery ' + ico('next'), 'secondary')
      : lobby
        ? '<p>Leave your Party to start a battle.</p>'
        : btn(
            'duelBoss',
            '<img alt="" src="icons/navigation/duels.svg">' + (owned() ? 'Rematch' : 'Challenge Pangaea'),
            owned() ? 'secondary' : 'primary',
          )
    return `<main class="championPage">
      <article class="championCard">
        <div class="championView">
          <img src="art/champions/portrait.webp" alt="Pangaea">
          <span>${owned() ? ico('check') : !ready ? ico('lock') : ''}${status}</span>
        </div>
        <section>
          <div class="championRole"><img src="icons/categories/globe.svg" alt="">Geography champion</div>
          <h2>Pangaea</h2><p>${hint}</p>
          ${ready ? '' : '<div class="championProgress"><progress aria-label="Geography XP" max="100" value="' + xp() + '"></progress>' + xp() + ' / 100 XP</div>'}
          <div class="championControls">${award}${action}</div>
          ${message ? '<p role="alert">' + message + '</p>' : ''}
        </section>
      </article>
      <div class="championStats">
        <div><strong>6 boss health</strong>Two hits in a row deal bonus damage.</div>
        <div><strong>3 hearts</strong>Lose one for a miss or timeout.</div>
        <div><strong>Up to 7 questions</strong>15 seconds each. No entry fee.</div>
      </div>
    </main>`
  }

  async function wear() {
    try {
      await equip()
      message = ''
    } catch {
      message = 'Couldn’t confirm your look. Reopen Collection to check it.'
    }
    render()
  }

  function challenge() {
    if (xp() < 100 || host.context(window).lobby || window.championBattle) return
    const dialog = document.createElement('dialog')
    const frame = document.createElement('iframe')
    dialog.id = 'championArena'
    dialog.setAttribute('aria-label', 'Geography boss battle')
    frame.title = 'Pangaea’s arena'
    frame.src = 'champion-arena.html?v=1'
    dialog.addEventListener('cancel', (e) => e.preventDefault())
    let won = owned()
    async function exit(toProfile = false) {
      if (!dialog.open) return
      dialog.close()
      dialog.remove()
      window.championBattle = null
      if (toProfile && profile()) return
      try {
        await refresh()
        message = ''
      } catch {
        message = 'Couldn’t refresh your collection. Reopen it to check your progress.'
      }
      render()
      document.querySelector('[data-act="duelBoss"]')?.focus({ preventScroll: true })
    }
    window.championBattle = {
      audible: parent.document.querySelector('#soundToggle')?.getAttribute('aria-pressed') !== 'false',
      won: () => won,
      count: () => Number(won),
      isEquipped: wearing,
      call: (args) => host.battle({ ...args, champion: champion.id }, window),
      recruit: () => {
        won = true
      },
      display: () => exit(),
      profile: () => exit(true),
      equip: async () => {
        try {
          await refresh()
          await equip()
          return true
        } catch {
          const button = frame.contentDocument.querySelector('[data-act="equip"]')
          if (button) {
            button.disabled = true
            button.textContent = 'Check your look in Collection'
          }
          return false
        }
      },
    }
    frame.addEventListener('load', () => frame.focus(), { once: true })
    dialog.append(frame)
    document.body.append(dialog)
    dialog.showModal()
  }
  return { view, challenge, wear, profile }
}
