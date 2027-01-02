// Owner-only section of the existing player profile. The server supplies every
// counter, unlock and earned date. Visitor profiles never load this inventory.
;(() => {
  'use strict'
  window.createProfileAwards = ({
    api, b, art, ico, level, catIcon, row, label, item, esc, num, profile, active, canTry, tryTitle, savePins,
  }) => {
    const root = () => document.getElementById('myAwards')
    let inventory, request, rollover, entry = {}, history = [], message = '', pending = false, direct = false
    const button = (act, text, cl = 'soft', attrs = '') => b('aw:' + act, text, cl, attrs)
    const arrow = ico('next')
    const picture = t => t.mastery ? level(item(t.id)) : art('achievements/' + t.id)
    const count = items => items.filter(t => t.unlocked).length
    const ratio = t => Math.min(1, t.current / t.target)
    const closest = items => items.filter(t => !t.unlocked).sort((a, b) => ratio(b) - ratio(a))[0]
    const meter = t => `<span class="awMeter"><progress max="${t.target}" value="${t.current}" aria-label="${esc(t.name)}"></progress><span>${num(t.current)} / ${num(t.target)}</span></span>`
    const pathFor = t => t.mastery ? 'subject:' + t.id : 'detail:' + t.id
    const line = (act, icon, title, note, right = arrow) => button(act,
      icon + `<span class="awCopy"><strong>${esc(title)}</strong><small>${esc(note)}</small></span>` + right, 'awLine')
    const head = name => row(button('back', ico('back') + (direct && history.length === 1 ? 'Collection' : 'Back')), label(esc(name)), 'awHead')
    const card = inner => `<section class="box awCard">${inner}</section>`
    const goalBoard = data => window.TriviaRushAchievements.board(data, true)
    const find = id => inventory?.items.get(id)
    function model(data) {
      const items = new Map(), topics = new Map(), modes = new Map()
      for (const value of [...data.achievements, ...data.titles]) {
        const meta = item(value.id)
        if (meta?.slot !== 'title') continue
        const mastery = !!meta.mastery
        const current = mastery ? value.currentXp : value.current
        const target = mastery ? value.requiredXp : value.target
        if (!Number.isSafeInteger(current) || current < 0 || !Number.isSafeInteger(target) ||
            target <= 0 || typeof value.unlocked !== 'boolean' || items.has(value.id)) throw Error('Invalid award')
        const t = { ...value, id: meta.id, group: meta.group, category: meta.category, level: meta.level,
          name: meta.name, mastery, current, target, goal: value.description || meta.goal }
        items.set(t.id, t)
        const groups = mastery ? topics : modes
        const key = mastery ? t.category : t.group
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push(t)
      }
      if (!topics.size || !modes.size) throw Error('Incomplete inventory')
      for (const list of topics.values()) list.sort((a, b) => a.level - b.level)
      const trophies = [...modes.values()].flat()
      const badges = [...topics.values()].flat()
      const selected = items.get(data.tracked)
      const chosen = selected && !selected.unlocked ? selected : null
      const tracked = chosen?.name || (data.tracked && !selected ? item(data.tracked)?.name || 'Character goal' : '')
      const focus = chosen || closest(trophies) || closest(badges)
      const goals = goalBoard(data.goals) ? data.goals : null
      return { items, topics, modes, trophies, badges, tracked, chosen, focus, goals,
        equipped: data.equippedId, canTrack: data.canTrack, xp: data.progress }
    }
    function selectEntry() {
      if (entry.path?.length) history = entry.path.slice()
      else if (entry.rewards?.some(k => find(k)?.unlocked)) history = ['reveal']
      else if (find(entry.id)) history = [pathFor(find(entry.id))]
      else if (entry.section) history = [entry.section === 'mastery' ? 'subjects' : 'groups']
      if (entry.changed) message = find(inventory.equipped) ? find(inventory.equipped).name + ' equipped' : 'Title removed'
      entry = { rewards: entry.rewards, lead: entry.lead, reason: entry.reason }
    }
    function tile(t, compact = false) {
      const pin = profile().featured.includes(t.id)
      const tracked = inventory.chosen === t
      const status = tracked ? 'Tracking' : t.unlocked ? 'Earned' : 'Locked'
      return button(pathFor(t),
        (pin ? '<span class="awStar" aria-label="Featured">★</span>' : '') + picture(t) +
        `<strong>${esc(t.name)}</strong>` +
        (compact ? '' : t.unlocked || tracked ? `<small>${status}</small>` : meter(t)),
        'awTile' + (t.unlocked ? '' : ' awLocked') + (tracked ? ' awTracking' : ''),
        `aria-label="${esc(t.name)}, ${status}${pin ? ', featured' : ''}"`)
    }
    function spotlight(t, compact = false) {
      if (!t) return button('list:earned', art('achievements/ach_king') +
        '<span class="awCopy"><small>Collection complete</small><strong>All awards earned</strong></span>' + arrow, 'awFocus')
      const tag = inventory.chosen ? 'Tracking' : !count(inventory.trophies) ? 'First trophy' :
        ratio(t) >= .75 ? 'Almost there' : 'Suggested'
      const hint = t.mastery ? num(t.target - t.current) + ' XP to level ' + t.level + ' in ' + t.group + '.' : t.goal
      return button(pathFor(t), picture(t) + `<span class="awCopy"><span class="awEyebrow">${compact && !inventory.chosen ? 'Next suggestion' : tag} · ${esc(t.mastery ? 'Mastery' : t.group)}</span>
        <strong>${esc(t.name)}</strong>${compact ? '' : '<span>' + esc(hint) + '</span>'}${meter(t)}</span><span class="awArrow">${arrow}</span>`, 'awFocus' + (compact ? ' awSmall' : ''))
    }
    function globalLevel(xp) {
      if (!Number.isSafeInteger(xp?.level) || !Number.isSafeInteger(xp.total_xp)) return ''
      const remaining = xp.xp_to_next_level
      return `<details class="box awLevel"><summary>Global level ${xp.level}<strong>${num(xp.total_xp)} XP</strong></summary>
        <progress aria-label="Level progress" max="100" value="${Number(xp.progress_percent) || 0}"></progress>
        <p>${remaining == null ? 'Maximum level' : num(remaining) + ' XP to level ' + (xp.level + 1)} · ${num(xp.credited_games || 0)} credited games in Timed Solo and Duels</p></details>`
    }
    function home() {
      const { trophies, badges, goals, focus, xp } = inventory
      const daily = goals?.goals
      const items = [
        ['groups', art('achievements/ach_king'), 'Achievements', count(trophies) + ' / ' + trophies.length],
        ['subjects', level(item('science_3')), 'Mastery', count(badges) + ' / ' + badges.length],
        ['goals', art('navigation/dailies'), 'Daily goals', daily ? daily.filter(g => g.status !== 'open').length + ' / ' + daily.length : 'Check again'],
      ]
      const paths = items.map(([action, icon, title, score]) =>
        button(action, icon + `<span>${title}<strong>${score}</strong></span>`, 'awJump')).join('')
      const first = !count(trophies)
      const ids = first ? ['ach_rookie', 'ach_perfect', 'ach_double'] : profile().featured
      const picks = ids.map(find).filter(Boolean)
      const extra = first ? button('groups', 'Browse all' + arrow, 'link') : b('pins', 'Choose featured' + arrow, 'link')
      const space = first ? '' : Array.from({ length: 3 - picks.length }, () => b('pins', '+ Feature', 'awTile awEmpty')).join('')
      return spotlight(focus) + '<div class="awGrid">' + paths + '</div>' +
        card(row(label(first ? 'Start here' : 'Featured trophies'), extra) +
          '<div class="awGrid awPodium">' + picks.map(t => tile(t, true)).join('') + space + '</div>') + globalLevel(xp)
    }
    function groups() {
      const { modes, trophies, chosen } = inventory
      return head('Achievements') + [...modes.entries()].map(([name, list], index) => {
        const next = list.includes(chosen) ? chosen : closest(list)
        const icon = { 'The Climb': 'modes/climb', 'Party Rush': 'modes/rush', Personal: 'categories/brain' }[name]
        return line('list:' + index, art(icon), name, next ?
          (chosen === next ? 'Tracking · ' : 'Next · ') + next.name : 'All earned',
          `<span class="awCount">${count(list)} / ${list.length}</span>` + arrow)
      }).join('') + '<div class="awActions">' + button('list:all', 'All trophies · ' + trophies.length) +
        button('list:earned', 'Earned · ' + count(trophies)) + '</div>'
    }
    function list(key) {
      const { modes, trophies, chosen } = inventory
      const [name, rows] = key === 'earned' ? ['Earned trophies', trophies.filter(t => t.unlocked)] :
        key === 'all' ? ['All trophies', trophies] : [...modes][Number(key)]
      const next = rows.includes(chosen) ? chosen : closest(rows)
      const ordered = next && key !== 'all' ? [next, ...rows.filter(t => t !== next)] : rows
      return head(name) + (ordered.length ? '<div class="awGrid awList">' + ordered.map(t => tile(t)).join('') + '</div>' :
        card('<p>Clear step 4 of The Climb for your first trophy.</p>' + button('detail:ach_rookie', 'See Rookie Climber')))
    }
    function tracking(t) {
      const { chosen, canTrack, tracked } = inventory
      if (!canTrack) return '<div class="awTrack">Goal tracking unavailable.' + button('retry', 'Retry') + '</div>'
      const same = chosen === t
      const hint = same ? 'Stop tracking to return to automatic suggestions.' :
        tracked ? 'Replace your current Collection goal, ' + esc(tracked) + ', with ' + esc(t.name) + '?' :
        'Only you can see this goal. When you earn it, Awards suggests another.'
      const text = same ? 'Stop tracking' : tracked ? 'Replace goal' : t.mastery ? 'Track ' + esc(t.name) : 'Track goal'
      return `<div class="awTrack"><small>${hint}</small>${button('track:' + t.id, text, same ? 'soft' : 'gold')}</div>`
    }
    const tryButton = t => canTry() ? button('try:' + t.id, t.id === inventory.equipped ? 'Equipped · Manage title' : 'Try in Collection', 'gold') :
      '<small>Open Collection after leaving this game to change your title.</small>'
    const featureButton = t => button('feature:' + t.id, profile().featured.includes(t.id) ? 'Remove from featured' : 'Feature on profile')
    function detail(t) {
      const facts = profile().medals[t.id]
      const info = facts ? row('<small>Earned</small>', '<strong>' + esc(facts[0]) + '</strong>', 'fact') +
        row('<small>Players who earned it</small>', '<strong>' + num(facts[1]) + '%</strong>', 'fact') : ''
      return head('Achievement') + card(`<div class="awDetail">${picture(t)}<span class="awEyebrow">${esc(t.group)} · ${t.unlocked ? 'Earned' : 'Locked'}</span>
        <h2>${esc(t.name)}</h2><p>${esc(t.goal)}</p>${t.unlocked ? info + '<div class="awActions">' + tryButton(t) + featureButton(t) + '</div>' :
          meter(t) + tracking(t)}</div>`)
    }
    function subjects() {
      return head('Category mastery') + '<div class="awGrid awList">' + [...inventory.topics.values()].map(rows => {
        const done = rows.filter(t => t.unlocked), t = rows[0]
        const target = rows.find(a => a === inventory.chosen) || rows.find(a => !a.unlocked) || rows.at(-1)
        return button(pathFor(target), (done.length ? picture(done.at(-1)) : catIcon(t.category)) +
          `<strong>${esc(t.group)}</strong><small>Lv ${Number(t.currentLevel)} · ${num(t.current)} XP</small>
          <small>${target === inventory.chosen ? 'Tracking' : done.length + ' / ' + rows.length + ' earned'}</small>`, 'awTile')
      }).join('') + `<p>${num([...inventory.topics.values()].reduce((a, list) => a + list[0].current, 0))} category XP</p>`
    }
    function subject(t) {
      const rows = inventory.topics.get(t.category)
      const next = rows.find(a => !a.unlocked)
      const status = next ? num(next.target - t.current) + ' XP to ' + esc(next.name) : 'All badges earned'
      return head(t.group) + card(`<strong>${status}</strong>${next ? meter(next) : ''}` + rows.map(a => {
        const state = a.unlocked ? (a.id === inventory.equipped ? 'Equipped' : canTry() ? 'Try title' : 'Earned') :
          a === inventory.chosen ? 'Tracking' : a === next ? 'Next' : 'Locked'
        const note = 'Level ' + a.level + ' · ' + num(a.target) + ' XP' +
          (a === t && !a.unlocked && a !== next ? ' · ' + num(a.target - a.current) + ' XP left' : '')
        const content = picture(a) + `<span class="awCopy"><strong>${esc(a.name)}</strong><small>${note}</small></span><small>${state}${a.unlocked && canTry() ? ' ›' : ''}</small>`
        const cl = 'awLine awStep' + (a === t ? ' selectedStep' : '')
        return a.unlocked && canTry() ? button('try:' + a.id, content, cl) : `<div class="${cl}">${content}</div>`
      }).join('') + (next ? tracking(next) : ''))
    }
    function reveal(id) {
      const rewards = (entry.rewards || []).map(find).filter(t => t?.unlocked)
      const t = rewards.find(t => t.id === (id || entry.lead)) || rewards[0]
      if (!t) return home()
      const title = t.id === entry.lead && entry.reason ? entry.reason : t.mastery ? 'Mastery badge earned' : 'Achievement unlocked'
      const choices = rewards.length < 2 ? '' : `<small>Earned in this game · ${rewards.length}</small><div class="awGrid">` +
        rewards.map(a => button('select:' + a.id, picture(a) + esc(a.name), 'awTile', `aria-pressed="${a === t}"`)).join('') + '</div>'
      return `<div class="box awDetail awReveal"><span class="awEyebrow">${esc(title)}</span>${picture(t)}
        <h2>${esc(t.name)}</h2><strong>${esc(t.group)}</strong><p>${esc(t.goal)}</p>${choices}
        <div class="awActions">${t.mastery ? button(pathFor(t), 'See mastery', 'gold') : featureButton(t)}${button('home', 'All awards')}</div></div>` +
        spotlight(inventory.focus, true)
    }
    function content() {
      const [screen, key] = (history.at(-1) || '').split(':')
      const t = find(key)
      if (screen === 'groups') return groups()
      if (screen === 'list') return list(key)
      if (screen === 'detail' && t) return detail(t)
      if (screen === 'subjects') return subjects()
      if (screen === 'subject' && t) return subject(t)
      if (screen === 'goals') {
        const board = goalBoard(inventory.goals)
        if (!board) return head('Daily goals') + card('Daily goals unavailable. ' + button('retry', 'Retry'))
        board.open = true
        return head("Today's goals") + card(board.outerHTML)
      }
      if (screen === 'swap' && t) return head('Choose one to replace') + card(
        `<p>Feature ${esc(t.name)} in place of</p>` + profile().featured.map(id =>
          line('replace:' + id, picture(find(id)), find(id).name, 'Currently featured')).join(''))
      if (screen === 'reveal') return reveal(key)
      return home()
    }
    function render(focus = false) {
      const el = root()
      if (!active() || !el || !inventory) return
      el.innerHTML = (message ? `<div class="awMessage" role="status">${esc(message)}</div>` : '') + content()
      if (focus) {
        const target = el.querySelector('[aria-pressed="true"]') || el.querySelector('button')
        target?.focus({ preventScroll: true })
        el.scrollIntoView({block:'start'})
      }
    }
    function clear() {
      clearTimeout(rollover)
      request = inventory = null
    }
    async function mount() {
      if (!active() || !root()) return
      if (inventory) return render()
      const ticket = request = {}
      root().innerHTML = '<div class="box empty" role="status">Loading awards…</div>'
      try {
        const data = await api.awards(window)
        if (request !== ticket || !active() || !root()) return
        inventory = model(data)
        selectEntry()
        render(history.length > 0)
        rollover = setTimeout(() => { clear(); void mount() }, 86401000 - Date.now() % 86400000)
      } catch {
        if (request !== ticket || !active() || !root()) return
        inventory = null
        root().innerHTML = card('<p role="alert">Couldn’t load awards.</p>' + button('retry', 'Try again') + b('pins', 'Choose featured', 'link'))
      }
    }
    function back() {
      if (!history.length) return false
      if (direct && history.length === 1 && !pending) {
        void api.action(window, 'close')
        return true
      }
      if (!pending) { history.pop(); message = ''; render(true) }
      return true
    }
    async function act(raw) {
      if (pending) return
      message = ''
      const [key, id] = raw.split(':')
      if (key === 'retry') { clear(); return mount() }
      if (!inventory) return
      if (key === 'back') return back()
      const t = find(id)
      if (key === 'home') { history = []; direct = false }
      else if (key === 'select') history[history.length - 1] = 'reveal:' + id
      else if (['track', 'feature', 'replace', 'try'].includes(key)) {
        if (!t) return
        const snapshot = inventory
        pending = true
        root().setAttribute('aria-busy', 'true')
        try {
          if (key === 'try') return tryTitle(t.id, history)
          if (key === 'track') {
            const target = inventory.chosen === t ? null : t.id
            await api.track(window, target)
            if (snapshot !== inventory) return
            message = target ? 'Tracking ' + t.name + ' privately' : 'Automatic suggestions restored'
            history = []
            direct = false
            clear()
            return mount()
          }
          const pins = [...profile().featured]
          if (key === 'replace') {
            const fresh = find(history.at(-1).split(':')[1])
            if (!fresh?.unlocked || !pins.includes(id)) return
            pins[pins.indexOf(id)] = fresh.id
          } else if (pins.includes(id)) pins.splice(pins.indexOf(id), 1)
          else if (pins.length < 3) pins.push(id)
          else { history.push('swap:' + id); return render(true) }
          await savePins(pins)
          if (key === 'replace') history.pop()
        } catch {
          if (key === 'track') {
            message = 'Couldn’t confirm that change. Check your current goal before trying again.'
            clear()
            return mount()
          }
          message = key === 'try' ? 'Open Collection outside an active game to change your title.' :
            'Couldn’t confirm your change. Please try again.'
        } finally {
          pending = false
          root()?.removeAttribute('aria-busy')
        }
      } else history.push(raw)
      render(true)
    }
    return {
      clear, mount, act, back,
      start(value) { entry = value; direct = !!value.section; history = []; message = ''; if (inventory) selectEntry() },
      home() { history = []; direct = false; message = ''; entry = {} },
    }
  }
})()
