'use strict'
// Each portrait has its own challenge. Both portraits of a champion share one collection slot.
window.createChampions = ({ champions, variants, user, host, btn, ico, render, refresh, equip }) => {
  const bosses = champions.map(base => {
    const variant = variants.find(p => p.category === base.category)
    const portraits = variant ? [base, variant] : [base]
    return {
      id: base.id, category: base.category, portraits,
      name: base.champion, topic: base.topic, icon: base.icon, scene: base.scene,
      selected: portraits.find(p => p.id === user.worn.portrait) || base,
      get quiz() { return this.selected === variant },
      get target() { return this.quiz ? 1000 : 100 },
      owned() { return user.owned.includes(this.selected.id) },
      collected: () => portraits.some(p => user.owned.includes(p.id)),
      xp: () => user.xp[base.category] || 0,
    }
  })
  const find = id => bosses.find(b => b.id === id)
  const profile = () => host.navigate('champProfile', window)
  let message = ''

  function card(b) {
    const owned = b.owned()
    const wearing = user.worn.portrait === b.selected.id
    const ready = b.xp() >= b.target
    const status = wearing ? 'Equipped' : owned ? 'Collected' : !ready ? 'Locked' : b.quiz ? 'Quiz ready' : 'Battle ready'
    const hasVariants = b.portraits.length > 1
    const hint = b.quiz
      ? !ready ? 'Reach ' + b.topic + ' Level 5 to try the ' + b.selected.name + ' quiz.'
        : owned ? b.selected.name + ' unlocked. Beat the quiz again for practice.' : 'Score at least 6/7 to unlock ' + b.selected.name + '.'
      : !ready ? 'Reach ' + b.topic + ' Level 2 to challenge ' + b.name + '.'
      : owned ? 'You defeated the ' + b.topic + ' champion.'
      : 'Defeat ' + b.name + ' to unlock ' + (b.selected.name === b.name ? 'their portrait.' : b.selected.name + '.')
    const award = !owned ? '' : wearing ? btn('tab:look', 'My Look', 'secondary')
      : btn('wearBoss:' + b.id, 'Equip ' + b.selected.name, 'primary')
    const action = !ready
      ? btn('bossMastery:' + b.category + (b.quiz ? '_5' : '_2'), 'View mastery ' + ico('next'), 'secondary')
      : host.context(window).lobby
        ? '<p>Leave your Party to play.</p>'
        : btn('duelBoss:' + b.id, '<img alt="" src="icons/navigation/duels.svg">' +
            (owned ? 'Rematch' : b.quiz ? 'Take quiz' : 'Challenge'), owned ? 'secondary' : 'primary',
            b.quiz ? (owned ? 'Replay' : 'Take') + ' ' + b.selected.name + ' quiz' : (owned ? 'Rematch ' : 'Challenge ') + b.name)
    const picker = hasVariants ? '<div class="bossStyles" role="group" aria-label="' + b.name + ' portrait">' +
      b.portraits.map(p => btn('bossStyle:' + p.id,
        '<img alt="" src="art/champions/' + (p.thumbnail || p.image) + '"><span>' + p.name +
          (p.id !== b.id ? '<small>Level 5 quiz</small>' : '<small>Level 2 battle</small>') + '</span>',
        'bossStyle', p.name + (p.id !== b.id ? ' · Level 5 quiz' : ' · Level 2 battle'), p === b.selected)).join('') + '</div>' : ''
    return `<article class="championCard" data-boss="${b.category}" aria-label="${b.name}">
      <div class="championView"${b.scene ? ' style="background-image:url(art/champions/' + b.scene + ')"' : ''}>
        <img src="art/champions/${b.selected.image}" alt="${b.name}${b.quiz || b.selected.name !== b.name ? ' · ' + b.selected.name : ''}">
        <span>${owned ? ico('check') : !ready ? ico('lock') : ''}${status}</span>
        ${picker}
      </div>
      <section>
        <div class="championBio">
          <div class="championRole"><img src="icons/categories/${b.icon}.svg" alt="">${b.topic} champion</div>
          <h2>${b.name}</h2><p>${hint}</p>
          ${ready ? '' : '<div class="championProgress"><progress aria-label="' + b.topic + ' XP" max="' + b.target + '" value="' + b.xp() + '"></progress>' + b.xp() + ' / ' + b.target + ' XP</div>'}
        </div>
        <div class="championControls">${award}${action}</div>
      </section>
    </article>`
  }

  function view() {
    const multi = bosses.length > 1
    const n = bosses.filter(b => b.collected()).length
    return `<main class="championPage">
      <div class="championGrid${bosses.length > 2 ? ' pair expanded' : multi ? ' pair' : ''}">${bosses.map(card).join('')}</div>
      ${message ? '<p role="alert">' + message + '</p>' : ''}
      ${multi ? '<div class="championTotal">Champion collection <strong>' + n + ' / ' + bosses.length + ' collected</strong></div>' : ''}
      <div class="championStats">
        ${bosses.some(b => b.quiz) ? `
        <div><strong>Level 5 quiz</strong>3 medium and 4 hard questions.</div>
        <div><strong>6 correct to win</strong>No streak bonuses. Finish all 7.</div>
        <div><strong>15 seconds each</strong>A timeout counts as a miss.</div>` : `
        <div><strong>6 boss health</strong>Two hits in a row deal bonus damage.</div>
        <div><strong>3 hearts</strong>Lose one for a miss or timeout.</div>
        <div><strong>Up to 7 questions</strong>15 seconds each. No entry fee.</div>`}
      </div>
    </main>`
  }

  function select(id) {
    const b = bosses.find(b => b.portraits.some(p => p.id === id))
    if (!b || window.championBattle) return
    b.selected = b.portraits.find(p => p.id === id)
    render()
    document.querySelector('[data-act="bossStyle:' + id + '"]')?.focus({ preventScroll: true })
  }

  async function wear(id) {
    const b = find(id)
    if (!b?.owned()) return
    try {
      await equip(b.selected.id)
      message = ''
    } catch {
      message = 'Couldn’t confirm your look. Reopen Collection to check it.'
    }
    render()
  }

  function challenge(id) {
    const b = find(id)
    if (!b || b.xp() < b.target || host.context(window).lobby || window.championBattle) return
    const portrait = b.selected
    const dialog = document.createElement('dialog')
    const frame = document.createElement('iframe')
    dialog.id = 'championArena'
    dialog.setAttribute('aria-label', b.quiz ? portrait.name + ' quiz' : b.topic + ' boss battle')
    frame.title = b.name + '’s arena'
    frame.src = 'champion-arena.html?v=5'
    dialog.addEventListener('cancel', e => e.preventDefault())
    let won = b.owned()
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
      document.querySelector('[data-act="duelBoss:' + id + '"]')?.focus({ preventScroll: true })
    }
    window.championBattle = {
      category: b.category, scene: b.scene,
      champion: b.name, name: b.quiz ? portrait.name : b.name, quiz: b.quiz, topic: b.topic, icon: b.icon, portrait: portrait.name, image: portrait.image,
      audible: parent.document.querySelector('#soundToggle')?.getAttribute('aria-pressed') !== 'false',
      won: () => won,
      count: () => bosses.filter(other => other.collected() || (other === b && won)).length,
      total: bosses.length,
      isEquipped: () => user.worn.portrait === portrait.id,
      call: args => host.battle({ ...args, champion: portrait.id }, window),
      recruit: () => { won = true },
      display: () => exit(),
      profile: () => exit(true),
      equip: async () => {
        try {
          await refresh()
          await equip(portrait.id)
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
  return { view, challenge, wear, select }
}
