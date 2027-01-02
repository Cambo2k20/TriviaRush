// Solo only links into Collection. That session rechecks the inventory and the
// arena waits for Start before requesting a timed question.
window.createSoloChampions = (rpc, open) => {
  'use strict'
  const select = document.getElementById('categorySelect')
  const row = document.getElementById('soloRival')
  if (!select || !row) return
  const roster = new Map(window.TriviaRushChampions.map(c => [c.category, c]))
  let player = null
  let snapshot = null
  let request = null

  function shortcut(champion, quiz) {
    const [id, name, image, thumbnail] = quiz ? champion.variant : champion.base
    const state = snapshot[id]
    if (!Number.isSafeInteger(state?.xp) || state.xp < 0) return
    const target = quiz ? 1000 : 100
    const locked = state.xp < target
    const action = state.owned ? 'Rematch' : 'Challenge'
    const title = quiz ? 'Level 5 quiz' : champion.champion
    const button = document.createElement('button')
    button.type = 'button'
    button.className = quiz ? 'rivalQuiz' : 'rivalDuel'
    button.dataset.locked = String(locked)
    button.setAttribute('aria-haspopup', 'dialog')
    const portrait = new Image()
    portrait.alt = ''
    portrait.src = 'art/champions/' + (thumbnail || image)
    button.append(portrait)
    function label(heading, detail, layout) {
      const copy = document.createElement('span')
      copy.className = layout
      const strong = document.createElement('strong')
      strong.textContent = heading
      const small = document.createElement('small')
      small.textContent = detail
      copy.append(strong, small)
      button.append(copy)
    }
    if (locked) {
      const level = quiz ? 5 : 2
      label(quiz ? name : title, 'Lv ' + level + ' · ' + state.xp + ' / ' + target + ' XP', 'requirement')
      button.setAttribute('aria-label', 'View requirements for ' + (quiz ? name : title) +
        ', Level ' + level + ', ' + state.xp + ' of ' + target + ' XP')
    } else if (quiz) {
      label(state.owned ? 'Replay quiz' : title, name, 'quiz')
      button.setAttribute('aria-label', (state.owned ? 'Replay ' : '') + name + ' · Level 5 quiz')
    } else {
      label(action + ' ' + title, 'Level 2 battle', 'full')
      label(action, 'Lv 2 · ' + title, 'compact')
      button.setAttribute('aria-label', action + ' ' + title + ' · Level 2 battle')
    }
    button.onclick = () => open(id)
    row.append(button)
  }

  function paint() {
    const champion = roster.get(select.value)
    const focused = document.activeElement?.closest('#soloRival button')?.className
    if (!player || !champion || row.dataset.category !== champion.category) {
      row.hidden = true
      row.replaceChildren()
    }
    if (!player || !champion) return
    if (!snapshot) {
      // Share a single read across category changes. Ignore replies from older sessions.
      if (request) return
      const pending = rpc('solo_champions')
      request = pending
      pending.then(({ data, error }) => {
        if (pending !== request) return
        request = null
        snapshot = error ? null : data
        if (snapshot) paint()
        else row.hidden = true
      }).catch(() => {
        if (pending !== request) return
        request = null
        row.hidden = true
      })
      return
    }
    row.dataset.category = champion.category
    row.replaceChildren()
    shortcut(champion, false)
    shortcut(champion, true)
    row.hidden = !row.childElementCount
    if (focused) row.querySelector('.' + focused)?.focus({ preventScroll: true })
  }

  function refresh() {
    snapshot = request = null
    paint()
  }
  select.addEventListener('change', paint)
  new MutationObserver(refresh).observe(select, { childList: true })
  window.addEventListener('trivia-rush:solo-reset', paint)
  window.addEventListener('trivia-rush:category-progression', refresh)
  window.addEventListener('trivia-rush:collection-changed', refresh)
  return {
    setPlayer(id) {
      if (player === id) return
      row.hidden = true
      row.replaceChildren()
      player = id
      refresh()
    },
  }
}
