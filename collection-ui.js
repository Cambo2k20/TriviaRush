// The parent owns the session and the RPC. This document only owns view state.
;(async function collection() {
  'use strict'
  const host = parent.rushWardrobe
  const {
    DB,
    ico,
    esc,
    num,
    cash,
    portrait,
    face,
    rim,
    theme,
    plate,
    illustration,
    simulateScene,
    special,
    swatch,
    groups,
    slots,
    item,
    suit,
    bySlot,
    ordered,
    people,
    titles,
    goods,
    sets,
    progress,
    setup,
  } = window.CollectionArt
  const user = {}
  const shop = [...DB.basics, ...goods, ...DB.legacy]
  const keys = Object.keys(slots)
  const nav = Object.fromEntries(
    ['account', 'alerts', 'dailies', 'duels', 'home', 'leda', 'party', 'rankings', 'shop', 'solo', 'sound'].map(
      (key) => [
        key,
        '<svg class="navIcon" aria-hidden="true" viewBox="0 0 24 24"><use href="icons/navigation/' +
          key +
          '.svg?v=2#mark"/></svg>',
      ],
    ),
  )
  function update(data) {
    if (
      !data ||
      !Array.isArray(data.owned) ||
      !data.worn ||
      !Number.isSafeInteger(data.balance) ||
      data.balance < 0
    )
      throw Error('Invalid collection')
    const worn = {}
    for (const slot of keys) {
      const id = data.worn[slot]
      if (item(id)?.slot === slot && data.owned.includes(id)) worn[slot] = id
    }
    const recent = new Set([...(user.discovered || []), ...(data.discovered || [])])
    Object.assign(user, {
      alias: data.alias || 'Player',
      balance: data.balance,
      spending: data.spending === true,
      owned: data.owned,
      worn,
      offers: data.offers || {},
      counts: data.counts || {},
      xp: data.xp || {},
      track: item(data.track)?.id || null,
      discovered: [...recent],
    })
    for (const i of shop) {
      const price = user.offers[i.id]
      i.price = Number.isSafeInteger(price) && price > 0 ? price : 0
    }
    setup(user)
  }
  async function open() {
    const landing = document.querySelector('#landing')
    landing.setAttribute('aria-busy', 'true')
    try {
      update(await host.request({}, window))
      return true
    } catch {
      landing.innerHTML =
        '<section class="opening" role="alert">Couldn’t load your collection.<button class="gold" id="retry">Try again</button><button id="return">Back to game</button></section>'
      document.querySelector('#return').onclick = () => host?.navigate('back', window)
      return false
    } finally {
      landing.removeAttribute('aria-busy')
    }
  }
  while (!(await open())) {
    if (!host) {
      document.getElementById('retry').hidden = true
      document.getElementById('return').onclick = () => location.replace('./')
      return
    }
    await new Promise((resolve) => {
      const retry = document.getElementById('retry')
      retry.focus()
      retry.onclick = resolve
    })
  }
  // Battle rules are installed only with complete private banks. A variant isn't a third boss.
  const champions = window.CollectionArt.championRoster.map(entry => entry.base[0])
    .filter(id => Object.hasOwn(user.counts, id)).map(item)
  const [champion] = champions
  const variants = window.CollectionArt.championRoster.map(entry => entry.variant[0])
    .filter(id => Object.hasOwn(user.counts, id)).map(item)
  if (champion) {
    const kept = (i) => user.owned.includes(i.id)
    const roster = [...champions, ...variants, ...people.filter(kept)]
    people.splice(0, people.length, ...roster)
    ordered.splice(0, ordered.length, ...roster)
    sets.splice(0, sets.length, ...sets.filter(s => user.owned.includes(s.portrait_id)))
    shop.splice(0, shop.length, ...shop.filter(i => !i.requires_owned_portrait || kept(i) || user.owned.includes(i.requires_owned_portrait)))
    slots.portrait = 'Portraits'
    groups.champions = 'Champions'
  }
  let busy = false,
    stale = false
  async function save(args) {
    if (busy || stale) throw Error('Collection unavailable')
    busy = true
    document.body.setAttribute('aria-busy', 'true')
    try {
      const data = await host.request(args, window)
      update(data)
      if (
        args.action === 'equip' &&
        Object.entries(args.changes).some(([slot, id]) => (user.worn[slot] || null) !== id)
      )
        throw Error('Equip not confirmed')
      if (args.action === 'buy' && !args.items.every((id) => user.owned.includes(id)))
        throw Error('Purchase not confirmed')
    } catch (error) {
      // A lost response may mean the server already committed. Never replay a write.
      const before = user.worn
      try {
        update(await host.request({}, window))
      } catch {
        stale = true
      }
      if (!stale) settleLook(before)
      throw error
    } finally {
      busy = false
      document.body.removeAttribute('aria-busy')
    }
  }
  function writeFailure(action) {
    checkout = null
    draw()
    const detail = stale
      ? 'Reopen Collection to check your items and balance before trying again.'
      : action === 'buy'
        ? 'We refreshed your items and balance. Check what you own before buying again.'
        : 'Your collection has been refreshed. Check your equipped look and tracked goal.'
    pop(
      stale ? 'Couldn’t refresh' : 'Check your collection',
      '<p>' + detail + '</p>' + (stale ? btn('back', 'Back to game', 'primary') : btn('close', 'Done', 'primary')),
    )
  }
  const names = {
    portrait: 'Character',
    frame: 'Frame',
    banner: 'Banner',
    plate: 'Nameplate',
    colour: 'Name colour',
    title: 'Title',
    answer_effect: 'Answer effect',
    entrance: 'Entrance',
    victory: 'Victory',
  }
  const sceneNames = {
    profile: 'Profile',
    lobby: 'Lobby',
    board: 'Scoreboard',
    answer: 'Answer',
    entrance: 'Entrance',
    win: 'Victory',
  }
  const slotScene = { answer_effect: 'answer', entrance: 'entrance', victory: 'win' }
  const $ = (sel) => document.querySelector(sel)
  const btn = (act, label, cl = '', tip = '', on, disabled = false) =>
    `<button type="button" data-act="${act}" class="${cl}"${tip ? ` aria-label="${esc(tip)}" title="${esc(tip)}"` : ''}${on !== undefined ? ` aria-pressed="${on}"` : ''}${disabled ? ' disabled' : ''}>${label}</button>`
  const pick = (id, label, options, selected) =>
    `<label class="chooser"><select data-key="${id}" aria-label="${label}">${Object.entries(options)
      .map(([k, v]) => `<option value="${k}" ${k === selected ? 'selected' : ''}>${v}</option>`)
      .join('')}</select>${ico('down')}</label>`
  const tool = (act, icon, label, cl = '') => btn(act, ico(icon), 'square ' + cl, label)
  const own = (i) => !!i && user.owned.includes(i.id),
    worn = (i) => !!i && user.worn[i.slot] === i.id
  const total = (list) => list.filter(own).length,
    cost = (list) => list.reduce((n, i) => n + (i?.price || 0), 0)
  const req = (i) =>
    !i || own(i)
      ? null
      : ['portrait', 'title'].includes(i.slot)
        ? i
        : i.requires_owned_portrait && !own(item(i.requires_owned_portrait))
          ? item(i.requires_owned_portrait)
          : null
  const available = (i) => !!i && !own(i) && !req(i) && i.price > 0 && user.spending && !stale
  const blocked = () => (user.spending ? 'Unavailable' : 'Purchases paused')
  const blockedButton = () => btn('unavailable', blocked(), 'secondary', '', undefined, true)
  const sky = (look) => item(look.banner)?.collection || look.banner || 'midnight'
  const tabs = { look: 'My Look', ...(champion ? { champions: 'Champions' } : {}), discover: 'Discover' }
  const small = () => innerWidth <= 760
  const ratio = (i) => {
    const [a, b] = progress(i)
    return a / b
  }
  const meter = (x, n, label) =>
    `<span class="meter" role="progressbar" aria-label="${esc(label)}" aria-valuemax="${n}" aria-valuemin="0" aria-valuenow="${x}"><i style="width:${(100 * x) / n}%"></i></span>`
  const meterText = (i) => {
    const [x, n, unit] = progress(i)
    return num(x) + ' / ' + num(n) + (unit ? ' ' + unit : '')
  }
  const tag = (n, max) => `<span class="figure">${n}<span> / ${max}</span></span>`
  const who = (look) => face(item(look.portrait), item(look.frame))
  const at = (look, key) => item(look[key])?.name
  const titleIcon = (i) =>
    `<img class="badgeArt" alt="" src="icons/${i.mastery ? 'mastery/level-' + i.level : 'achievements/' + i.id}.svg">`
  function badge(t) {
    const cat = {
      art_literature: 'palette_book',
      entertainment: 'film',
      family_guy: 'retro_tv',
      food_drink: 'utensils',
      game_of_thrones: 'dragon',
      gaming: 'gamepad',
      geography: 'globe',
      harry_potter: 'wand',
      history: 'landmark',
      marvel_cinematic_universe: 'shield',
      mythology: 'thunderbolt',
      nature_animals: 'paw',
      science: 'flask',
      sport: 'trophy',
      star_wars: 'sabres',
      technology: 'cpu',
    }
    return t.mastery
      ? '<span class="badgeArt rankArt" style="display:grid;place-items:center;background:url(icons/mastery/level-' +
          t.level +
          '.svg) no-repeat center/contain"><img alt="" style="width:46%" src="icons/categories/' +
          cat[t.category] +
          '.svg"></span>'
      : titleIcon(t)
  }
  const catalogueType = {
    all: 'All items',
    ...Object.fromEntries(keys.filter((k) => !['portrait', 'title'].includes(k)).map((k) => [k, slots[k]])),
  }
  const ui = {
    page: 'look',
    list: 'characters',
    selected: user.worn.portrait || people[0].id,
    detail: false,
    group: 'all',
    sort: 'all',
    query: '',
    finder: false,
    filter: 'all',
    slot: '',
    kind: 'all',
    draft: { ...user.worn },
    prior: [],
    scene: 'profile',
    compare: false,
    focus: null,
    trial: null,
    previous: '',
    mode: 'web',
    muted: false,
    host: true,
    viewed: new Set(),
    sy: 0,
  }
  const differences = () => keys.filter((k) => (ui.draft[k] || null) !== (user.worn[k] || null))
  const missing = () =>
    differences()
      .map((k) => item(ui.draft[k]))
      .filter((i) => i && !own(i))
  const changed = () => differences().length > 0
  const fresh = (i) => user.discovered.includes(i.id) && !ui.viewed.has(i.id)
  const leading = () => item(ui.selected)
  const currentTab = () => ui.page === 'discover' && ui.list === 'characters'
  const unlocked = () => ordered.slice().sort((x, y) => Number(own(y)) - Number(own(x)))
  const trackButton = (i) =>
    btn(
      'track:' + i.id,
      ico('pin', user.track === i.id) + (user.track === i.id ? 'Tracking' : 'Track goal'),
      'secondary',
      user.track === i.id ? 'Stop tracking ' + i.name : 'Track ' + i.name,
      user.track === i.id,
    )
  const modal = $('#modal')
  let lastSlot = 'portrait'
  const footer = () =>
    '<footer class="footerLine">' +
    btn('ref:achievements', ico('trophy') + 'Achievements', 'subLink') +
    btn('ref:mastery', ico('star') + 'Mastery', 'subLink') +
    btn('help', 'How it works', 'subLink') +
    '</footer>'
  function searchField(hint) {
    return ui.finder
      ? `<div class="searchrow">${ico('search')}<input autocomplete="off" maxlength="70" aria-label="${hint}" id="q" placeholder="${hint}" value="${esc(ui.query)}">${tool('finder', 'x', 'Close search')}</div>`
      : ''
  }
  function blank(text, action = 'filters') {
    return `<div class="emptyState">${ico('search')}<h3>${text}</h3>${btn(action, 'Show everything', 'secondary')}</div>`
  }
  function mini(i) {
    if (i.slot === 'portrait') return `<span class="miniPortrait" data-sky="${theme(i)}">${portrait(i)}</span>`
    if (i.slot === 'title') return badge(i)
    return illustration(i)
  }
  function status(i) {
    if (worn(i)) return '<span class="teal">' + ico('check') + ' Equipped</span>'
    if (own(i)) return '<span class="teal">' + (fresh(i) ? 'New' : 'Owned') + '</span>'
    if (req(i)) return `<span class="needs">${ico('lock')}${i.price ? cash(i.price) : 'Locked'}</span>`
    return available(i) ? cash(i.price) : '<span class="needs">' + blocked() + '</span>'
  }
  function announce(text) {
    const el = $('#feedback')
    clearTimeout(announce.timer)
    el.innerHTML = text
    el.classList.add('visible')
    announce.timer = setTimeout(() => el.classList.remove('visible'), 2600)
  }

  // Delegate navigation to the live shell. No account IDs, tokens or other players' data are copied.
  function header() {
    const context = host.context(window),
      look = user.worn
    document.body.classList.toggle('activity', context.activity)
    const labels = {
      home: 'Home',
      shop: 'Collection',
      alerts: 'Alerts',
      account: 'Account',
      rankings: 'Rankings',
      sound: 'Sound',
      leda: 'Leda',
    }
    const route = (k) => (k === 'home' ? 'solo' : k)
    const enabled = (k) => context.modes.includes(route(k)) || (k === 'party' && context.lobby)
    const utility = (k, dock = false) => {
      const on = k === 'shop'
      if (!on && !enabled(k)) return ''
      const tip = k === 'leda' ? 'Leda ' + (context.host ? 'on' : 'off') : labels[k]
      return btn(
        on ? 'tab:look' : 'ref:' + route(k),
        nav[k] + (dock ? labels[k] : ''),
        'navButton' + (on ? ' selected' : '') + (k === 'leda' && !context.host ? ' muted' : ''),
        tip,
        on || undefined,
      )
    }
    const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(),
    )
    const modes = ['dailies', 'solo', 'party', 'duels']
      .filter(enabled)
      .map((k) =>
        btn(
          'ref:' + k,
          nav[k] +
            k[0].toUpperCase() +
            k.slice(1) +
            (k === 'dailies' ? '<span class="day">' + date + '</span>' : ''),
          'modeButton',
        ),
      )
      .join('')
    const rank = context.level
      ? '<span class="xpBlock"><strong>' +
        esc(context.level) +
        '</strong><small>' +
        esc(context.xp) +
        '</small>' +
        (context.percent == null ? '' : meter(context.percent, 100, 'Level progress')) +
        '</span>'
      : ''
    const back = btn('back', ico('back') + '<span>Back to game</span>', 'leaveCollection', 'Back to game')
    $('#gameHeader').innerHTML = `<header class="topBand">
 <div class="topline">
 ${btn('back', '<img src="icons/trivia-rush-header-logo.png" alt=""><span>TRIVIA <em>RUSH</em></span>', 'rushLogo', 'Return to game')}
 <div class="utilities">${back}${['shop', 'alerts', 'rankings', 'account', 'sound', 'leda'].map((k) => utility(k)).join('')}</div></div>
 <div class="lowerline">
 <nav class="gameModes" aria-label="Game modes">${modes || btn('back', ico('back') + 'Back to game', 'modeButton')}</nav>
 ${btn(
   'profile',
   `<span class="heroStrip" data-sky="${sky(look)}">${who(look)}<span class="headerText rush-player-copy">${plate(look)}<small>${esc(at(look, 'title') || '')}</small></span></span>
 ${rank}<span class="balance">${cash(user.balance)}</span>`,
   'profileButton',
   'View ' + user.alias + '’s equipped profile, ' + user.balance + ' Rush Coins',
 )}
 </div></header>`
    $('#bottomNav').innerHTML =
      '<nav class="dockNav" aria-label="Main menu">' +
      ['home', 'rankings', 'shop', 'alerts', 'account'].map((k) => utility(k, true)).join('') +
      '</nav>'
  }
  function goTo(where, id) {
    if (!host.navigate(where, window, id)) {
      const reason = host.context(window).lobby
        ? 'Return to the Party lobby and leave the Party before switching modes.'
        : 'This option is unavailable in the current game.'
      pop(
        'Unavailable',
        '<p>' +
          reason +
          '</p>' +
          btn('back', 'Back to game', 'primary') +
          btn('close', 'Keep browsing', 'secondary'),
      )
    } else if (where === 'leda') header()
  }
  function topnav() {
    const count = differences().length
    const tab = (k, v) => {
      if (k !== 'look' || !count) return btn('tab:' + k, v, 'subButton', '', ui.page === k)
      const tip = count + (count === 1 ? ' pending change' : ' pending changes')
      return btn(
        'tab:look',
        v + '<span class="draftCount">' + count + '</span>',
        'subButton',
        v + ' · ' + tip,
        ui.page === 'look',
      )
    }
    return `<div class="collectionBar"><h1>Collection</h1><nav aria-label="Collection sections" class="subNav">${Object.entries(
      tabs,
    )
      .map(([k, v]) => tab(k, v))
      .join('')}</nav>${returnControl()}</div>`
  }

  const labels = { characters: 'Characters', items: 'All items', picks: 'For you' }
  let trail = []
  const catalogue = { kind: 'all', filter: 'all', query: '' }
  // Keep a newly completed set for one visit, including when bought without equipping.
  let latestSet = null,
    shownSet = false
  function leavePicks() {
    if (shownSet) {
      latestSet = null
      shownSet = false
    }
  }
  const heroSet = () => {
    const complete = (c) => c.pieces.every(own)
    const equipped = suit(user.worn.portrait)
    const unfinished = sets
      .filter((c) => own(item(c.portrait_id)) && !complete(c))
      .sort((a, b) => total(b.pieces) / b.pieces.length - total(a.pieces) / a.pieces.length)
    {
      if (latestSet) {
        shownSet = true
        return latestSet
      }
      if (equipped && !complete(equipped)) return equipped
      if (unfinished.length) return unfinished[0]
    }
    return equipped || unfinished[0] || sets.find((c) => own(item(c.portrait_id))) || null
  }
  const goalChoice = () =>
    (!own(item(user.track)) && item(user.track)) ||
    (!own(people[0]) ? people[0] : people.filter((i) => !own(i)).sort((a, b) => ratio(b) - ratio(a))[0])
  const primaryHeading = (title, extra) => `<div class="leadLine"><h2>${title}</h2>${extra}</div>`
  const openList = (k, caption = labels[k]) => btn('browse:' + k, caption + ico('next'), 'subLink')
  function routeTo(where) {
    close()
    ui.page = 'discover'
    ui.list = where
    ui.detail = false
    ui.slot = ''
    ui.focus = null
    ui.compare = false
    resetFilters()
    if (where === 'characters') ui.selected = user.worn.portrait || people[0].id
    draw(true)
  }
  function restartDiscover() {
    leavePicks()
    trail = []
    Object.assign(catalogue, { kind: 'all', filter: 'all', query: '' })
    routeTo(champion && !sets.length ? 'items' : 'picks')
  }
  function rememberRoute(opener = '') {
    if (ui.page !== 'discover' && !(ui.page === 'look' && opener)) return
    const origin =
      ui.page === 'look'
        ? {
            page: ui.page,
            slot: ui.slot,
            focus: ui.focus,
            scene: ui.scene,
            compare: ui.compare,
            filter: ui.filter,
            kind: ui.kind,
          }
        : {}
    trail.push({
      ...origin,
      opener,
      list: ui.list,
      selected: ui.selected,
      detail: ui.detail,
      sy: scrollY,
      rosterTop: $('.shelfScroll')?.scrollTop || 0,
      sort: ui.sort,
      group: ui.group,
      query: ui.query,
      finder: ui.finder,
    })
  }
  function toPrevious() {
    if (!trail.length) return restartDiscover()
    const state = trail.pop()
    const { opener, ...rest } = state
    close()
    ui.page = 'discover'
    ui.slot = ''
    ui.compare = false
    ui.focus = null
    Object.assign(ui, rest)
    draw(true)
    window.scrollTo(0, state.sy)
    if ($('.shelfScroll')) $('.shelfScroll').scrollTop = state.rosterTop
    if (opener) document.querySelector('[data-act="' + opener + '"]')?.focus({ preventScroll: true })
  }
  function returnControl() {
    if (host.context(window).awardTitle && !trail.length && ui.page === 'look')
      return btn('back', ico('back') + '<span>Awards</span>', 'subLink returnRoute', 'Back to Awards')
    if (currentTab() && ui.detail && !directSpotlight())
      return btn(
        'albumBack',
        ico('back') + '<span>Album</span>',
        'subLink returnRoute toAlbum',
        'Back to character album',
      )
    const back = trail.at(-1)
    if (!back) return ''
    const label = back.page === 'look' ? 'My Look' : back.detail ? item(back.selected)?.name : labels[back.list]
    return btn(
      'previous',
      ico('back') + '<span>' + esc(label) + '</span>',
      'subLink returnRoute',
      'Back to ' + label,
    )
  }
  function visit(i) {
    if (i.slot === 'title') {
      showGoal(i)
      return
    }
    if (ui.list !== 'characters') rememberRoute('visit:' + i.id)
    openCharacter(i)
  }

  // My Look
  function compactScene(look, where) {
    const player = (name, avatar, score, title, me) =>
      `<div class="guest ${me ? 'you' : ''}">${avatar}<span class="handle"><b style="color:${me && item(look.colour) ? swatch(item(look.colour)) : 'inherit'}">${esc(name)}</b><small>${title || ''}</small></span><strong>${where === 'board' ? score : 'Ready ' + ico('check')}</strong></div>`
    return `<div class="compactScene"><div class="miniLabel">${where === 'lobby' ? 'Party Rush · Lobby' : 'Solo · Top players'}</div>
 ${player('Willow', face(champion || item('portrait_sir_waddles'), item('royal_gold')), '2,980', 'Lab Assistant')}
 ${player(user.alias, who(look), '2,780', at(look, 'title'), true)}
 ${player('Pine', face(champion ? null : item('portrait_wee_nessie')), '2,580', 'Researcher')}</div>`
  }
  function profileScene(look, editable = true) {
    const entry = (k, label, cl) =>
      editable
        ? btn('slot:' + k, label, cl, 'Change ' + names[k].toLowerCase())
        : `<span class="${cl}">${label}</span>`
    return `<div class="liveProfile" data-sky="${sky(look)}">
 ${editable ? btn('slot:banner', '', 'backdropBtn', 'Change banner') : ''}
 ${entry('portrait', who(look), 'previewAvatar')}
 ${entry('plate', plate(look), 'previewName')}
 ${entry('title', at(look, 'title') || (editable ? 'Add a title' : ''), 'previewTitle')}
 </div>`
  }
  function scene() {
    const look = ui.compare ? user.worn : ui.draft,
      where = ui.scene
    const animated = ['entrance', 'answer', 'win'].includes(where)
    const body =
      where === 'profile'
        ? profileScene(look, !ui.compare)
        : ['lobby', 'board'].includes(where)
          ? compactScene(look, where)
          : simulateScene(look, where === 'entrance' ? 'lobby' : where)
    return `<div class="showcase">
 ${body}
 ${animated ? tool('replay', 'reset', 'Replay ' + sceneNames[where].toLowerCase(), 'replay') : ''}
 ${changed() ? `<span class="liveTag">${ui.compare ? 'Equipped' : 'Preview'}</span>` : ''}
 </div>`
  }
  function sceneBar() {
    return `<div class="contextBar">${Object.entries(sceneNames)
      .map(([k, v]) => btn('scene:' + k, v, '', 'Show ' + v.toLowerCase(), ui.scene === k))
      .join('')}</div>`
  }
  function nextSet() {
    const i = item(ui.draft.portrait),
      set = suit(i?.id)
    const target = set ? i : goalChoice()
    if (!target) return ''
    const [x, n] = set ? [total(set.pieces), set.pieces.length] : progress(target)
    return btn(
      'pinned:' + target.id,
      `<span class="nextPic" data-sky="${theme(target)}">${mini(target)}</span><span class="nextBody">
 <span>${set ? target.name + ' set' : 'Next unlock · ' + target.name}</span>${meter(x, n, target.name)}</span>${tag(x, n)}${ico('next')}`,
      'nextSet',
      'View ' + target.name + ' · ' + x + ' of ' + n,
    )
  }
  function summaryInfo() {
    const diffs = differences(),
      want = missing(),
      need = want.map(req).find(Boolean),
      price = cost(want)
    const i = (diffs.some((k) => ui.draft[k] === ui.focus) && item(ui.focus)) || item(ui.draft[diffs[0]]),
      set = suit(ui.trial)
    const trial =
      set && set.pieces.every((j) => ui.draft[j.slot] === j.id) && ui.draft.portrait === set.portrait_id
    const label = trial
      ? set.name + ' set'
      : diffs.length > 1
        ? diffs.length + ' changes'
        : i?.name || 'Remove ' + names[diffs[0]]
    if (!diffs.length) return nextSet()
    const combinedPrice =
      price > user.balance
        ? cash(price) + '<span class="missingCoins">' + num(price - user.balance) + ' short</span>'
        : want.length + ' to buy · ' + cash(price)
    const unavailable = want.some((i) => !req(i) && !available(i))
    const note = unavailable
      ? '<small>' + blocked() + '</small>'
      : need
        ? `<small>${ico('lock')} Earn ${need.name} first</small>`
        : want.length > 1
          ? `<small class="draftDue">${combinedPrice}</small>`
          : price > user.balance
            ? `<small>${num(price - user.balance)} coins short</small>`
            : price
              ? `<small>${want.length} to buy · ${num(user.balance - price)} left</small>`
              : '<small>Ready to equip</small>'
    const review = 'Review ' + diffs.length + (diffs.length === 1 ? ' change' : ' changes')
    const title = `<span>${label}</span> ${ico('down')}`
    const name = inPhoneLook()
      ? btn('changes', `<span class="selectionName">${title}</span>${note}`, 'stagedTitle reviewChanges', review)
      : `<div class="stagedTitle">${btn('changes', title, 'subLink', review)}${note}</div>`
    const picking = !need && want.length > 1
    const act = unavailable
      ? blockedButton()
      : need
        ? btn('goal:' + need.id, need.slot === 'title' ? 'View requirement' : 'Unlock goal', 'primary')
        : picking
          ? btn('buy', 'Choose items', 'primary', 'Choose which items to buy')
          : price
            ? btn(
                'buy',
                'Buy ' + cash(price),
                'primary',
                'Review purchase for ' + num(price) + ' coins',
                undefined,
                price > user.balance,
              )
            : btn('equip', diffs.length > 1 ? 'Equip look' : diffs[0] !== 'title' ? 'Equip' : i ? 'Equip title' : 'Remove title', 'primary')
    return `<div class="staging">${name}<div class="stagedActions">${tool('undo', 'reset', 'Undo last change')}${tool('discard', 'x', 'Clear preview')}${act}</div></div>`
  }
  function inPhoneLook() {
    return small() && ui.page === 'look' && ui.slot
  }
  // Keep the tapped item between the sticky preview and the real dock edge.
  // Measure after the active scene, set link and purchase controls have changed height.
  function revealPhoneItem(tile) {
    const panel = $('.phoneFitting')
    if (!tile || !panel || getComputedStyle(panel).position !== 'sticky') return
    const edge = $('.dockNav')?.getBoundingClientRect().top || innerHeight
    const area = tile.getBoundingClientRect()
    const top = panel.getBoundingClientRect().bottom + 5
    const bottom = edge - 8
    if (area.bottom > bottom) window.scrollBy(0, Math.ceil(area.bottom - bottom))
    else if (area.top < top) window.scrollBy(0, Math.floor(area.top - top))
    if (!tile.classList.contains('goodsTile')) return
    // On short screens leave whole rows of category controls above the chosen item.
    const edgeY = panel.getBoundingClientRect().bottom
    for (const key of document.querySelectorAll('.quickKey:nth-child(3n+1)')) {
      const row = key.getBoundingClientRect()
      if (row.top < edgeY && row.bottom > edgeY && tile.getBoundingClientRect().top > row.bottom + 10) {
        window.scrollBy(0, Math.ceil(row.bottom - edgeY))
        break
      }
    }
  }
  function phoneSceneChange(value) {
    const active = $('.quickEditor .goodsTile[aria-pressed="true"]')
    const bounds = active?.getBoundingClientRect()
    const dock = $('.dockNav').getBoundingClientRect().top
    const categories = $('.switchKeys')
    const keepCategories = categories.getBoundingClientRect().bottom <= dock
    const visible =
      bounds && bounds.top >= $('.phoneFitting').getBoundingClientRect().bottom && bounds.bottom <= dock
    $('.sceneValue').textContent = sceneNames[value]
    $('#demonstration').innerHTML = scene()
    if (visible) revealPhoneItem(active)
    else if (keepCategories && categories.getBoundingClientRect().bottom > dock) revealPhoneItem(categories)
  }
  function phoneFittingRoom() {
    const preview = changed(),
      showOriginal = preview && ui.compare
    const label = showOriginal ? 'Equipped in' : 'Preview in'
    const control = preview
      ? btn(
          'compare',
          ico('swap') + (showOriginal ? 'Show preview' : 'Compare'),
          'secondary compareBtn',
          showOriginal ? 'Show your preview' : 'Compare with equipped look',
          showOriginal,
        )
      : `<span class="equippedMark">${ico('check')} Equipped</span>`
    const options = Object.entries(sceneNames)
      .map(([k, v]) => `<option value="${k}" ${ui.scene === k ? 'selected' : ''}>${v}</option>`)
      .join('')
    return `<section class="fittingRoom phoneFitting${user.alias.length > 13 ? ' lengthyName' : ''}">
 <div id="demonstration">${scene()}</div>
 <div class="previewTools">
 <label class="sceneSwitch">${ico('eye')}<span>${label}</span><strong class="sceneValue">${sceneNames[ui.scene]}</strong>${ico('down')}
 <select data-key="scene" aria-label="${label}">${options}</select></label>
 ${control}</div>
 ${preview ? summaryInfo() : ''}
 </section>`
  }
  function styling() {
    if (inPhoneLook()) return phoneFittingRoom()
    return `<section class="fittingRoom">
 <div class="toolLine"><h2>${changed() ? 'Try it on' : 'Your look'}</h2>
 ${changed() ? btn('compare', ico('swap') + (ui.compare ? 'Show preview' : 'Compare'), 'secondary compareBtn', 'Compare with equipped look', ui.compare) : `<span class="equippedMark">${ico('check')} Equipped</span>`}</div>
 <div id="demonstration">${scene()}</div>
 ${sceneBar()}
 ${summaryInfo()}
 </section>`
  }
  function slotArt(k, i) {
    if (!i) {
      if (k === 'portrait') return face(null)
      if (k === 'title') return '<img class="badgeArt" alt="" src="icons/mastery/level-2.svg">'
      if (k === 'colour') return '<span class="colourSample">Aa</span>'
      return `<span class="vacant ${k}">${k === 'victory' ? nav.rankings : k === 'entrance' ? nav.party : k === 'answer_effect' ? nav.solo : ico(k)}</span>`
    }
    if (k === 'title') return badge(i)
    if (k === 'colour') return `<span class="colourSample" style="color:${swatch(i)}">Aa</span>`
    if (k === 'frame') return `<span class="frameSample">${rim(i)}</span>`
    if (k === 'portrait') return portrait(i)
    return illustration(i)
  }
  // The mark identifies the selected item even when its price still needs to be shown.
  function pickMark(equipped) {
    return (
      '<span aria-hidden="true" class="pickMark ' +
      (equipped ? 'onPlayer' : 'onTrial') +
      '">' +
      ico(equipped ? 'check' : 'eye') +
      '</span>'
    )
  }
  function renderTiles() {
    const key = ui.slot || ui.kind
    let list = (
      key === 'portrait'
        ? unlocked()
        : key === 'title'
          ? titles.slice().sort((x, y) => Number(own(y)) - Number(own(x)))
          : shop
    ).filter((i) => key === 'all' || i.slot === key)
    const search = ui.query.trim().toLowerCase()
    list = list
      .filter((i) =>
        (
          i.name +
          ' ' +
          names[i.slot] +
          ' ' +
          (i.group || '') +
          ' ' +
          (i.goal || '') +
          ' ' +
          (item(i.requires_owned_portrait)?.name || '')
        )
          .toLowerCase()
          .includes(search),
      )
      .filter((i) => {
        switch (ui.filter) {
          case 'owned':
            return own(i)
          case 'available':
            return available(i)
          case 'afford':
            return available(i) && i.price <= user.balance
          case 'locked':
          case 'near':
            return !!req(i)
          case 'new':
            return fresh(i)
          case 'mastery':
            return !!i.mastery
          case 'achievement':
            return !i.mastery
          default:
            return true
        }
      })
    if (ui.filter === 'near') list.sort((x, y) => ratio(req(y)) - ratio(req(x)))
    let html = ''
    if (ui.slot && !search && ['all', 'owned'].includes(ui.filter)) {
      html = btn(
        'remove:' + ui.slot,
        `${pickMark(!user.worn[ui.slot])}<span class="emptyArt">${ico('x')}</span><strong>${ui.slot === 'portrait' ? 'Initials' : ui.slot === 'colour' ? 'White' : 'None'}</strong><span class="tileCost">${user.worn[ui.slot] ? 'Default' : 'Equipped'}</span>`,
        'goodsTile',
        'Use default ' + names[ui.slot].toLowerCase(),
        !ui.draft[ui.slot],
      )
    }
    html += list
      .map((i) => {
        const tag = ui.kind === 'all' && !ui.slot ? names[i.slot] : item(i.requires_owned_portrait)?.name
        return btn(
          'choose:' + i.id,
          `${pickMark(worn(i))}${mini(i)}<strong>${i.name}</strong>${tag ? `<span class="itemKind">${tag}</span>` : ''}<span class="tileCost">${status(i)}</span>`,
          'goodsTile',
          i.name +
            ' · ' +
            names[i.slot] +
            ' · ' +
            (own(i)
              ? worn(i)
                ? 'Equipped'
                : 'Owned'
              : (req(i) ? 'Locked ' : '') + (i.price ? num(i.price) + ' coins' : '')) +
            (!worn(i) && ui.draft[i.slot] === i.id ? ' · Preview' : ''),
          ui.draft[i.slot] === i.id,
        )
      })
      .join('')
    return html ? `<div class="goodsTiles">${html}</div>` : blank('No matching items')
  }
  function shelf() {
    const isEarned = ui.slot === 'portrait' || ui.slot === 'title'
    const filters = {
      all: 'All',
      owned: 'Owned',
      ...(isEarned ? { near: 'Closest' } : { available: 'For sale', afford: 'Affordable' }),
      locked: 'Locked',
      ...(ui.slot === 'title'
        ? { mastery: 'Mastery', achievement: 'Achievements' }
        : ui.slot === 'portrait'
          ? { new: 'New' }
          : {}),
    }
    const v = item(ui.focus) || item(ui.draft[ui.slot])
    const issue = req(v)
    return `<section class="pieceEditor catalogue quickEditor">${slotKeys()}

 <div class="toolLine">
 <h2>${slots[ui.slot]}</h2>
 ${pick('filter', 'Filter items', filters, ui.filter)}
 ${tool('finder', ui.finder ? 'x' : 'search', ui.finder ? 'Close search' : 'Search items')}</div>
 ${searchField('Search items or characters')}
 ${v && issue ? `<div class="lockTip">${ico('lock')}<span>${issue === v ? issue.goal : 'Unlock ' + issue.name + ' to buy ' + v.name + '.'}</span>${btn('goal:' + issue.id, 'Goal', 'subLink')}</div>` : v && v.requires_owned_portrait ? btn('pinned:' + v.requires_owned_portrait, 'View ' + item(v.requires_owned_portrait).name + ' set ' + ico('next'), 'setLink') : ''}
 <div class="shelfScroll" tabindex="0">${filterShelf()}</div></section>`
  }
  function filterShelf() {
    const markup = renderTiles()
    if (!ui.slot || ui.filter !== 'all' || ui.query) return markup
    const t = document.createElement('template')
    t.innerHTML = markup
    const grid = t.content.querySelector('.goodsTiles')
    if (!grid) return markup
    const score = (el) => {
      const i = item(el.dataset.act.split(':')[1])
      if (!i) return user.worn[ui.slot] ? 2 : 0
      return worn(i) ? 0 : own(i) ? 1 : req(i) ? 5 : i.price > user.balance ? 4 : 3
    }
    const sorted = [...grid.children].sort((a, b) => score(a) - score(b))
    grid.replaceChildren(...sorted)
    return t.innerHTML
  }
  const shortLabel = { ...names, answer_effect: 'Answer', colour: 'Colour' }
  const emptyLabel = {
    portrait: 'Initials',
    frame: 'No frame',
    banner: 'No banner',
    plate: 'Plain',
    colour: 'White',
    title: 'No title',
    answer_effect: 'No effect',
    entrance: 'No entrance',
    victory: 'No victory',
  }
  const selectedLabel = (k) => at(ui.draft, k) || emptyLabel[k]
  function sampleIcon(k) {
    return `<span class="sampleBox chipArt" aria-hidden="true">${slotArt(k, item(ui.draft[k]))}</span>`
  }
  function slotKeys() {
    return `<nav aria-label="Change category" class="switchKeys">${keys.map((k) => btn('slot:' + k, sampleIcon(k) + `<span>${shortLabel[k]}</span>${differences().includes(k) ? '<i></i>' : ''}`, 'quickKey', names[k] + ' · ' + selectedLabel(k), ui.slot === k)).join('')}</nav>`
  }
  function switchKey(k) {
    lastSlot = k
    ui.slot = k
    ui.focus = null
    ui.compare = false
    ui.scene = slotScene[k] || 'profile'
    resetFilters()
    draw()
    if ($('.shelfScroll')) $('.shelfScroll').scrollTop = 0
    if (small()) $('.playPanel').scrollIntoView({ block: 'start' })
  }
  function differencesFor(look) {
    return keys.filter((k) => (look[k] || null) !== (user.worn[k] || null))
  }
  function blankLook() {
    ui.draft = { ...user.worn }
    ui.prior = []
    ui.focus = null
    ui.compare = false
    ui.trial = null
    ui.scene = 'profile'
  }
  // Completing a separate purchase must not clear work in progress in My Look.
  // Rebuild the draft and its undo history on the newly equipped appearance.
  function settleLook(before, paid = []) {
    const paidIds = new Set(paid.map((i) => i.id))
    const replaced = new Set(
      keys.filter((k) => (user.worn[k] || null) !== (before[k] || null) || paidIds.has(ui.draft[k])),
    )
    function rebase(entry) {
      const draft = { ...user.worn }
      for (const key of keys) {
        const value = entry.draft[key] || null
        if (!replaced.has(key) && !paidIds.has(value) && value !== (before[key] || null)) draft[key] = value
      }
      const focus = differencesFor(draft).some((k) => draft[k] === entry.focus) ? entry.focus : null
      return { draft, focus, scene: entry.scene, trial: entry.trial }
    }
    const next = rebase(ui)
    if (!differencesFor(next.draft).length) return blankLook()
    const same = (a, b) => keys.every((k) => (a.draft[k] || null) === (b.draft[k] || null))
    const history = []
    for (const prior of ui.prior) {
      const step = rebase(prior)
      if (!history.length || !same(step, history.at(-1))) history.push(step)
    }
    if (history.length && same(history.at(-1), next)) history.pop()
    Object.assign(ui, next, { prior: history, compare: false })
  }
  async function wear(look) {
    if (keys.some((k) => look[k] && !own(item(look[k])))) return
    const delta = Object.fromEntries(differencesFor(look).map((k) => [k, look[k] || null]))
    const restoreScene = ui.scene,
      before = { ...user.worn }
    await save({ action: 'equip', changes: delta })
    if (host.context(window).awardTitle && Object.hasOwn(delta, 'title') &&
        (user.worn.title || null) === delta.title) return host.navigate('equipped', window)
    settleLook(before)
    ui.scene = restoreScene
    close()
    draw()
    announce(ico('check') + ' Look equipped')
  }
  function resetFilters() {
    Object.assign(ui, { query: '', finder: false, filter: 'all', sort: 'all', group: 'all', kind: 'all' })
  }
  function page(page, slot = '') {
    close()
    ui.page = page
    ui.slot = slot
    ui.detail = false
    ui.compare = false
    ui.focus = null
    ui.list = 'characters'
    resetFilters()
    draw(true)
  }
  function setLook(base, c) {
    return { ...base, portrait: c.portrait_id, ...Object.fromEntries(c.pieces.map((j) => [j.slot, j.id])) }
  }
  function pushLook() {
    ui.prior.push({ draft: { ...ui.draft }, scene: ui.scene, focus: ui.focus, trial: ui.trial })
    ui.compare = false
  }
  function changedView(look, slot) {
    const diff = differencesFor(look)
    return slotScene[slot] || (!diff.some((k) => !slotScene[k]) && diff.length ? slotScene[diff[0]] : 'profile')
  }
  function putOn(i, key = i.slot, open = false) {
    pushLook()
    if (open) page('look', key)
    ui.trial = null
    ui.draft[key] = i?.id || null
    ui.focus = i?.id || null
    if (i) ui.viewed.add(i.id)
    ui.scene = slotScene[key] || 'profile'
    draw()
    if (inPhoneLook()) {
      const active = $('.quickEditor .goodsTile[aria-pressed="true"]')
      if (
        open ||
        ($('.playPanel').getBoundingClientRect().top > 10 &&
          active &&
          active.getBoundingClientRect().bottom > $('.dockNav').getBoundingClientRect().top - 8)
      )
        $('.playPanel').scrollIntoView({ block: 'start' })
      revealPhoneItem(active)
      return
    }
    if (open || (small() && $('.playPanel').getBoundingClientRect().top > 10)) {
      if (small()) $('.playPanel').scrollIntoView({ block: 'start' })
      const picked = document.querySelector('[data-act="choose:' + i?.id + '"]')
      if (open && picked) picked.scrollIntoView({ block: 'nearest' })
    }
  }
  function trySet() {
    const set = suit(ui.selected)
    pushLook()
    ui.draft = setLook(ui.draft, set)
    ui.trial = ui.selected
    ui.scene = changedView(ui.draft)
    page('look')
    if (innerHeight < 740) $('.playPanel').scrollIntoView({ block: 'start' })
  }
  function showChanges() {
    pop(
      'Your preview',
      differences()
        .map(
          (k) =>
            `<div class="changeItem">${previewRow(item(ui.draft[k]), k)}${tool('revert:' + k, 'x', 'Undo ' + names[k])}</div>`,
        )
        .join('') +
        `<div class="dialogActions">${btn('discard', 'Clear preview', 'secondary')}${btn('close', 'Keep trying', 'primary')}</div>`,
    )
  }

  // Achievement rules come from the catalogue. The live game owns each challenge.
  const firstId = 'portrait_sir_waddles',
    eclipseId = 'portrait_solar_eclipse'
  function dailyState() {
    const { server, dailyUntil } = host.context(window)
    return !server ? 'web' : dailyUntil > Date.now() ? 'played' : 'server'
  }
  function journeyMode(i) {
    if (i.source === 'battle') return ['solo', i.achievement, i.goal]
    if (i.id === firstId)
      return [
        'solo',
        'Timed Solo',
        'Submit at least 3 answers and finish the 60 seconds. Wrong answers count. Passes do not.',
      ]
    if (i.id === eclipseId) {
      if (dailyState() === 'web')
        return ['dailies', 'Discord required', 'Open Trivia Rush in a Discord server to play the server daily.']
      if (dailyState() === 'played')
        return ['dailies', 'Next chance · 00:00 UTC', 'You finished this server’s challenge today.']
      return [
        'dailies',
        'Server daily · Resets at 00:00 UTC',
        'Only your first qualifying server result each UTC day counts.',
      ]
    }
    const key = i.id.slice(9)
    if (key === 'sharky') return ['duels', 'Duels', 'Win on score in a live or turn-based duel.']
    if (['captain_quackers', 'granite_guardian', 'the_highlander', 'pure_guess', 'the_void'].includes(key))
      return [
        'party',
        'The Climb',
        key === 'pure_guess'
          ? 'Choose The Climb and play solo.'
          : key === 'captain_quackers'
            ? 'Choose The Climb with a team and take a turn as captain.'
            : 'Choose The Climb in the Party lobby.',
      ]
    if (
      ['professor_hoot', 'dj_capybara', 'chip_thief', 'fallen_angel', 'rage_quit', 'last_brain_cell'].includes(key)
    )
      return ['party', 'Party Rush', 'Choose Party Rush and play with other players.']
    if (key === 'raccoon_bandit')
      return ['solo', 'Timed Solo', 'Finish a timed round with at least 3 answers to earn coins.']
    return [
      'solo',
      'Solo',
      i.rule?.ids?.some((id) => item(id)?.mastery)
        ? 'Choose the subject in Solo and answer correctly for category XP.'
        : 'Play Solo to build category XP and work towards this achievement.',
    ]
  }
  function journeyCopy(i) {
    if (i.id === firstId)
      return 'Finish any qualifying game. In timed Solo, submit at least 3 answers and stay to the end.'
    if (i.id === eclipseId) {
      const [done, total] = progress(i),
        n = total - done
      return n === 1
        ? 'One more 5/5 on the server daily unlocks Solar Eclipse.'
        : 'Score 5/5 on ' + n + ' more server dailies. No streak needed.'
    }
    return i.goal
  }
  function goalCTA(i) {
    if (i.source === 'battle') return btn('tab:champions', 'View champion ' + ico('next'), 'primary')
    const [mode] = journeyMode(i)
    const label =
      i.id === firstId
        ? 'Open Solo'
        : i.id === eclipseId
          ? dailyState() === 'server'
            ? 'Open server daily'
            : dailyState() === 'web'
              ? 'How to play'
              : 'Daily rules'
          : 'Open ' + { solo: 'Solo', party: 'Party', duels: 'Duels' }[mode]
    return btn(
      'playGoal:' + i.id,
      nav[mode] + '<span>' + label + '</span>',
      'primary playGoal',
      label + ' · ' + i.name,
    )
  }
  function goalFeature(i) {
    const [done, target] = progress(i),
      tracked = user.track === i.id
    const title = tracked ? 'Tracked goal' : i.id === firstId ? 'First unlock · Free' : 'Next unlock'
    const info =
      i.id === eclipseId
        ? '<small class="accessNote">' +
          ico(dailyState() === 'web' ? 'lock' : 'reset') +
          journeyMode(i)[1] +
          '</small>'
        : ''
    const text =
      i.id === firstId
        ? 'Finish a 60-second Solo round with at least 3 answers. Wrong answers count.'
        : journeyCopy(i)
    const name =
      '<span class="goalImage" data-sky="' +
      theme(i) +
      '">' +
      portrait(i) +
      '</span><span class="questName"><span class="signpost">' +
      ico(tracked ? 'pin' : 'target') +
      ' ' +
      title +
      '</span><strong>' +
      esc(i.name) +
      '</strong></span>' +
      ico('next')
    return `<div class="questBox goalFeature">
 ${btn('visit:' + i.id, name, 'questIntro', 'View character · ' + i.name)}
 <p>${esc(text)}</p>
 <div class="questMeter">${meter(done, target, i.name)}<b>${meterText(i)}</b></div>
 ${info}
 <div class="pickFooter">${trackButton(i)}${goalCTA(i)}</div></div>`
  }
  function goalRequirement(i) {
    const [done, total] = progress(i)
    const play = suit(i.id) ? goalCTA(i) : ''
    return `<div class="condition goalCondition">
 <div class="splitLine"><b>${ico('target')}${esc(i.achievement)}</b><strong>${meterText(i)}</strong></div>
 ${meter(done, total, i.name)}<p>${esc(journeyCopy(i))}</p>${play}</div>`
  }
  function goalDirection(i, title) {
    const [mode, name, note] = journeyMode(i)
    if (title)
      return `<div class="noSet"><h3>Matching title</h3>${btn('piece:' + title.id, mini(title) + esc(title.name) + status(title), 'linkedTitle')}</div>`
    return `<div class="noSet goalDirection"><h3>${nav[mode]}${esc(name)}</h3><p>${esc(i.id === firstId ? 'Wrong answers count. Passes and unanswered questions don’t.' : note)}</p></div>`
  }
  function dailyConditions() {
    const base =
      'Score 5/5 on 10 different days. Only the first server daily you finish with at least 3 answers counts each UTC day.'
    return '<p>' + base + '</p><p>Daily Trivia and Give or Take do not count towards Solar Eclipse.</p>'
  }
  function goalLanding(i) {
    if (i.source === 'battle') return page('champions')
    const [mode, heading, note] = journeyMode(i)
    if (i.id !== eclipseId) return goTo(mode)
    const open = dailyState() === 'server'
    const action = open
      ? btn('ref:server', 'Open server challenge ' + ico('next'), 'primary')
      : btn('close', 'Back to Collection', 'secondary')
    pop(
      'Server daily challenge',
      '<div class="routeArt" data-sky="' +
        theme(i) +
        '">' +
        portrait(i) +
        '<div><strong>Solar Eclipse</strong><p>' +
        meterText(i) +
        '</p></div></div><div class="goalBrief"><h3>' +
        esc(heading) +
        '</h3><p>' +
        esc(note) +
        '</p>' +
        dailyConditions() +
        '</div>' +
        action,
      'routeSheet',
    )
  }
  function requirement(i) {
    const [value, target] = progress(i)
    return (
      '<div class="condition"><div class="splitLine"><b>' +
      ico(i.mastery ? 'star' : 'target') +
      esc(i.achievement || i.group || 'Unlock goal') +
      '</b><strong>' +
      meterText(i) +
      '</strong></div>' +
      meter(value, target, i.name) +
      '<p>' +
      esc(i.goal) +
      '</p></div>'
    )
  }
  function celebrateEarned(i) {
    pop(
      'Character unlocked!',
      `<div class="goalReward earnedReward" data-sky="${theme(i)}"><div aria-hidden="true" class="earnedSparks">${special(theme(i))}</div>${portrait(i)}<strong>${esc(i.name)}</strong></div>
 <div class="goalBrief"><h3>${esc(i.achievement)}</h3><p>${esc(i.goal)}</p></div>
 <div class="journeyEnd">${worn(i) ? '' : btn('wearGoal:' + i.id, 'Equip ' + esc(i.name), 'primary')}${btn('close', 'Back to Collection', 'secondary')}</div>`,
      'routeSheet goalResult',
    )
  }

  // Characters. Keep a frozen list while browsing Spotlight.
  let albumMemory = null,
    selectedExtra = ''
  const directSpotlight = () => albumMemory && !albumMemory.fromList && trail.length > 0
  function matchesGallery() {
    // Freeze the result list in Spotlight. Viewing a new character or completing a set
    // can change the live filter but should never dismiss a character being inspected.
    if (currentTab() && ui.detail && albumMemory) return albumMemory.ids.map(item).filter(Boolean)
    const q = ui.query.trim().toLowerCase()
    const rows = unlocked().filter((i) => {
      const set = suit(i.id),
        have = own(i)
      const ok = {
        all: true,
        name: true,
        owned: have,
        locked: !have,
        sets: !!set,
        near: true,
        new: fresh(i),
        started: have && set && total(set.pieces) > 0 && !set.pieces.every(own),
        complete: have && set?.pieces.every(own),
      }[ui.sort]
      return (
        ok &&
        (ui.group === 'all' || ui.group === i.collection) &&
        [
          i.name,
          i.achievement,
          groups[i.collection],
          i.goal,
          set?.theme,
          ...(set?.pieces || []).map((j) => j.name),
        ]
          .join(' ')
          .toLowerCase()
          .includes(q)
      )
    })
    if (ui.sort === 'name')
      return rows.sort((a, b) => Number(own(b)) - Number(own(a)) || a.name.localeCompare(b.name))
    return ui.sort === 'near' ? rows.sort((a, b) => Number(own(b)) - Number(own(a)) || ratio(b) - ratio(a)) : rows
  }
  function shelfTools() {
    const sort = pick(
      'sort',
      'Filter characters',
      {
        all: 'All',
        name: 'A–Z',
        owned: 'Owned',
        locked: 'Locked',
        sets: 'With sets',
        near: 'Closest',
        new: 'New',
        started: 'In progress',
        complete: 'Completed',
      },
      ui.sort,
    )
    const family = pick('group', 'Character family', { all: 'All families', ...groups }, ui.group)
    return `<div class="galleryTools${ui.group === 'all' ? '' : ' familyChosen'}"><h2>Characters ${tag(total(people), people.length)}</h2>${family}${sort}${tool('finder', ui.finder ? 'x' : 'search', ui.finder ? 'Close search' : 'Find a character')}</div>${searchField('Search characters, goals or pieces')}`
  }
  function galleryStatus(i) {
    const state = own(i) ? (worn(i) ? 'style' : 'check') : 'lock'
    return `<span class="stateMark ${worn(i) ? 'wearing' : own(i) ? '' : 'dim'}">${ico(state)}</span>${fresh(i) ? '<span class="freshBadge">NEW</span>' : i.id === user.track ? '<span class="pinBadge">' + ico('pin', true) + '</span>' : ''}`
  }
  function albumCard(i) {
    const c = suit(i.id),
      owned = own(i)
    const [count, max] = c && owned ? [total(c.pieces), c.pieces.length] : progress(i)
    const note = !owned
      ? user.track === i.id
        ? 'Tracked goal'
        : count
          ? 'In progress'
          : 'Locked'
      : c
        ? count === max
          ? 'Set complete'
          : count + ' / ' + max + ' pieces'
        : worn(i)
          ? 'Equipped'
          : 'Owned'
    const tail =
      !owned && count ? meterText(i) : owned && c && count < max ? ico('layers') : ico(owned ? 'check' : 'lock')
    return btn(
      'character:' + i.id,
      `<span class="albumArt" data-sky="${theme(i)}">${portrait(i)}${galleryStatus(i)}</span>
 <span class="albumWords"><b>${esc(i.name)}</b><span class="albumProgress"><span>${note}</span><span>${tail}</span></span>
 ${owned && !c ? '<span class="fullyOwned"></span>' : meter(count, max, i.name)}</span>`,
      'albumCard' + (owned ? '' : ' sealed'),
      i.name + ' · ' + note + (owned ? '' : ' · ' + meterText(i)),
    )
  }
  function galleryTrack(list) {
    if (list.length === 1) return ''
    const album = directSpotlight()
      ? btn('albumBack', ico('album') + '<span>Album</span>', 'openAlbum', 'Browse character album')
      : ''
    return `<div class="stripTop">${album}
 ${tool('step:-1', 'prev', 'Previous character', 'scrub')}
 <div class="stripWindow" role="group" aria-label="Choose a character">${list.map((i) => btn('character:' + i.id, `<span class="railImage" data-sky="${theme(i)}">${portrait(i)}${galleryStatus(i)}</span>`, 'railFace', i.name + ' · ' + (worn(i) ? 'Equipped' : own(i) ? 'Owned' : 'Locked'), ui.selected === i.id)).join('')}</div>
 ${tool('step:1', 'next', 'Next character', 'scrub')}</div>`
  }
  function galleryHero(i, c) {
    const extra = item(selectedExtra)
    const preview = extra && c?.pieces.includes(extra)
    if (preview) {
      const previewLook = { ...user.worn, [extra.slot]: extra.id }
      const key = slotScene[extra.slot]
      const scene = key
        ? simulateScene(previewLook, key === 'entrance' ? 'lobby' : key)
        : profileScene(previewLook, false)
      return `<div class="inlinePreview"><div class="effectHeader">${btn('galleryClear', ico('back') + esc(i.name), 'subLink', 'Back to ' + i.name)}${key ? tool('galleryReplay', 'reset', 'Replay effect') : ''}</div>${scene}<div class="inlineCaption"><strong>${esc(extra.name)}</strong>${btn('piece:' + extra.id, 'Try in My Look ' + ico('next'), 'subLink')}</div></div>`
    }
    return `<div class="characterHero" data-sky="${theme(i)}">${portrait(i, 'heroArt')}
  <div class="heroTop"><span class="family">${ico('mountain')} ${esc(c?.theme || groups[i.collection])}</span><span class="rarity ${i.rarity}">${ico('star', true)} ${i.rarity}</span></div>
  <div class="heroCaption"><h2>${esc(i.name)}</h2><span class="heroStatus">${ico(worn(i) ? 'style' : own(i) ? 'check' : 'lock')} ${worn(i) ? 'Equipped' : own(i) ? 'Owned' : 'Locked'}</span></div></div>`
  }
  function partsPanel(c) {
    const list = c.pieces
    const remainder = list.filter((i) => !own(i))
    const totalLeft =
      remainder.every(available) && own(item(c.portrait_id)) && remainder.length > 1
        ? `<span class="setDue">${cash(cost(remainder))} to finish</span>`
        : ''
    const cell = (j) => {
      const label = j.slot === 'answer_effect' ? 'Answer' : names[j.slot]
      const action = 'galleryExtra:' + j.id
      return btn(
        action,
        `${mini(j)}<span class="partWords"><strong>${esc(j.name)}</strong><small>${label}</small></span>
    <span class="partCost">${status(j)}</span>${ico('play')}`,
        'partCell',
        'Preview ' +
          j.name +
          ' · ' +
          (own(j)
            ? worn(j)
              ? 'Equipped'
              : 'Owned'
            : available(j)
              ? j.price + ' coins'
              : req(j)
                ? 'Locked'
                : blocked()),
        selectedExtra === j.id,
      )
    }
    const count = tag(total(list), list.length) + ' owned'
    return `<div class="kitTitle"><h3>Matching set</h3><span>${totalLeft ? '<span class="kitCount">' + count + '</span>' + totalLeft : count}</span></div>
 <div class="namedParts" style="--pieces:${list.length}">${list.map(cell).join('')}</div>`
  }
  function featuredPerson(i) {
    const c = suit(i.id),
      have = own(i),
      rest = c?.pieces.filter((j) => !own(j)) || []
    const trial = btn('tryCharacter', ico('style') + 'Try on', 'secondary')
    const setTry = c ? btn('trySet', ico('layers') + 'Try set', 'secondary') : ''
    const allWorn = worn(i) && (!c || c.pieces.every(worn))
    const action = !have
      ? trackButton(i)
      : rest.some((j) => !available(j))
        ? blockedButton()
        : rest.length
          ? btn(
              'finish',
              rest.length > 1 ? 'Choose pieces' : 'Finish set ' + cash(cost(rest)),
              'primary',
              'Review ' + rest.length + ' missing pieces for ' + cost(rest) + ' coins',
            )
          : allWorn
            ? btn('tab:look', 'Edit look', 'primary')
            : btn(c ? 'wearSet' : 'wearCharacter', c ? 'Equip set' : 'Equip', 'primary')
    const summary = have
      ? `<div class="earnedLine">${ico('check')}<strong>${esc(i.achievement)}</strong>${btn('goal:' + i.id, 'How you earned it ' + ico('next'), 'subLink')}</div>`
      : goalRequirement(i)
    const t = i.rule?.ids?.length === 1 ? item(i.rule.ids[0]) : null
    const standard = `<div class="noSet"><h3>${t ? 'Matching title' : 'Make it yours'}</h3>${t ? btn('piece:' + t.id, mini(t) + esc(t.name) + status(t), 'linkedTitle') : '<p>Pair ' + esc(i.name) + ' with any frame or banner in My Look.</p>'}</div>`
    return `<div class="featureWrap"><div class="featuredArt">${galleryHero(i, c)}${summary}</div>
 <div class="kitColumn">${c ? partsPanel(c) : !have ? goalDirection(i, t) : standard}
 <div class="charActions">${trial}${setTry}${action}${!have && !c ? goalCTA(i) : ''}</div></div></div>`
  }
  function galleryContents() {
    const list = matchesGallery()
    if (!list.length) return blank('No characters match')
    if (!list.some((i) => i.id === ui.selected)) {
      ui.selected = list[0].id
      selectedExtra = ''
    }
    if (!ui.detail) return `<div class="albumGrid">${list.map(albumCard).join('')}</div>`
    const head = galleryTrack(list)
    return head + featuredPerson(leading())
  }
  function showThumb() {
    const strip = $('.stripWindow'),
      active = strip?.querySelector('[aria-pressed="true"]')
    if (!active) return
    strip.scrollLeft = Math.max(0, active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2)
  }
  function renderGallery() {
    const content = $('#galleryContents')
    if (!content) return
    content.innerHTML = galleryContents()
    showThumb()
  }
  function showCharacter(i) {
    close()
    if (!currentTab()) {
      resetFilters()
      ui.page = 'discover'
      ui.list = 'characters'
      ui.slot = ''
    }
    if (!matchesGallery().some((j) => j.id === i.id)) resetFilters()
    const arriving = !ui.detail
    if (arriving || !albumMemory) {
      const card = document.querySelector('.albumGrid [data-act="character:' + i.id + '"]')
      albumMemory = {
        ids: matchesGallery().map((j) => j.id),
        opener: i.id,
        fromList: !!card,
        scroll: card ? scrollY : 0,
        offset: card?.getBoundingClientRect().top || 0,
        width: innerWidth,
        filters: { sort: ui.sort, group: ui.group, finder: ui.finder, query: ui.query },
      }
    }
    ui.selected = i.id
    ui.viewed.add(i.id)
    ui.detail = true
    selectedExtra = ''
    draw(arriving)
    if (small()) fitFeature()
  }
  function fitFeature() {
    const main = $('.playPanel'),
      actions = $('.charActions')
    if (!main || !actions || !actions.offsetHeight) return
    const cutoff = actions.getBoundingClientRect().bottom - innerHeight + ($('.dockNav')?.offsetHeight || 0) + 9
    if (cutoff > 0) window.scrollBy(0, Math.max(0, Math.min(cutoff, main.getBoundingClientRect().top - 4)))
  }
  window.addEventListener('resize', () => {
    if (currentTab()) showThumb()
  })
  function galleryReturn() {
    selectedExtra = ''
    ui.detail = false
    if (albumMemory) {
      const saved = albumMemory
      const focusId = !saved.fromList ? ui.selected : saved.opener
      albumMemory = null
      Object.assign(ui, saved.filters, { selected: focusId })
      draw()
      const target = document.querySelector('.albumGrid [data-act="character:' + focusId + '"]')
      const resized = target && saved.fromList && innerWidth !== saved.width
      const top = resized
        ? target.getBoundingClientRect().top + scrollY - Math.min(saved.offset, innerHeight * 0.58)
        : saved.scroll
      window.scrollTo(0, Math.max(0, top))
      const focus = target || document.querySelector('.galleryMain .emptyState button,.galleryMain .albumCard')
      if (!saved.fromList && target) target.scrollIntoView({ block: 'center' })
      focus?.focus({ preventScroll: true })
      return
    }
    draw()
  }
  {
    document.addEventListener('keydown', (e) => {
      if (modal.open || !currentTab() || !ui.detail || !e.target.closest('.stripTop')) return
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      const list = matchesGallery(),
        idx = list.findIndex((i) => i.id === ui.selected)
      if (list.length < 2) return
      openCharacter(list[(idx + list.length + (e.key === 'ArrowRight' ? 1 : -1)) % list.length])
      $('.stripWindow [aria-pressed="true"]')?.focus({ preventScroll: true })
    })
  }

  // Discover
  function cardForCharacter(i) {
    const locked = !own(i),
      mark = fresh(i) ? '<span class="freshBadge">NEW</span>' : ''
    return btn(
      'visit:' + i.id,
      `<span class="illustrated" data-sky="${theme(i)}">${portrait(i)}${mark}
 <span class="stateMark ${worn(i) ? 'wearing' : locked ? 'dim' : ''}">${ico(locked ? 'lock' : worn(i) ? 'style' : 'check')}</span></span>
 <span class="charName">${i.name}</span>`,
      'charTile',
      i.name + ' · ' + (locked ? 'Locked' : worn(i) ? 'Equipped' : 'Owned'),
    )
  }
  function itemCard(i, dense = false) {
    const source = item(i.requires_owned_portrait)
    const cause = req(i)
    return btn(
      'inspectDiscovery:' + i.id,
      `${dense ? pickMark(worn(i)) : ''}${mini(i)}
 <strong>${esc(i.name)}</strong>
 ${dense ? '' : `<span class="what">${names[i.slot]}${source ? ' · ' + source.name : ''}</span>`}
 <span class="tileCost">${status(i)}</span>`,
      'marketItem' + (dense ? ' tightItem' : ''),
      i.name +
        ' · ' +
        names[i.slot] +
        ' · ' +
        (worn(i)
          ? 'Equipped'
          : own(i)
            ? 'Owned'
            : cause
              ? 'Unlock ' + cause.name
              : available(i)
                ? i.price + ' coins'
                : blocked()),
    )
  }
  // Interleave categories so that a 61-item catalogue doesn't start with a wall of identical items.
  function variedItems() {
    const rank = (i) => (own(i) ? 3 : !available(i) ? 4 : i.price > user.balance ? 2 : 1)
    const featured = [
      'banner_midnight_frequency',
      'frame_jaws_of_fame',
      'answer_effect_tartan_stamp',
      'mint',
      'entrance_off_the_lead',
      'plate_wanted',
      'victory_main_stage',
    ]
    const order = ['banner', 'frame', 'answer_effect', 'colour', 'entrance', 'plate', 'victory']
    const groups = order.map((k) =>
      shop
        .filter((i) => i.slot === k)
        .sort((a, b) => Number(featured.includes(b.id)) - Number(featured.includes(a.id))),
    )
    const all = Array.from({ length: Math.max(...groups.map((g) => g.length)) }, (_, n) => groups.map((g) => g[n]))
      .flat()
      .filter(Boolean)
    return all.sort((a, b) => rank(a) - rank(b))
  }
  function marketMatches() {
    const { kind, filter, query } = catalogue
    const q = query.trim().toLowerCase()
    return variedItems().filter((i) => {
      const c = item(i.requires_owned_portrait)
      const inScope = kind === 'all' || i.slot === kind
      const matches =
        filter === 'all' ||
        (filter === 'available' && available(i)) ||
        (filter === 'afford' && available(i) && i.price <= user.balance) ||
        (filter === 'owned' && own(i)) ||
        (filter === 'locked' && req(i))
      return (
        inScope &&
        matches &&
        (i.name + ' ' + names[i.slot] + ' ' + slots[i.slot] + ' ' + (c?.name || '')).toLowerCase().includes(q)
      )
    })
  }
  function completeCard(c) {
    const i = item(c.portrait_id),
      missingList = c.pieces.filter((j) => !own(j)),
      price = cost(missingList),
      count = total(c.pieces)
    const forSale = missingList.every(available)
    const note = missingList.length ? 'Finish your set' : 'Set complete'
    const allWorn = worn(i) && c.pieces.every(worn)
    const summary =
      missingList.length && missingList.length <= 2
        ? '<span class="piecesLeft">' + missingList.map((j) => esc(j.name)).join(' + ') + '</span>'
        : ''
    const tryAction = btn('previewSet:' + i.id, ico('style') + 'Try set', 'secondary')
    const earnedAction = allWorn
      ? '<span class="equippedMark">' + ico('check') + ' Equipped</span>'
      : btn('equipPick:' + i.id, 'Equip set', 'primary')
    const totalLeft =
      forSale && missingList.length > 1 ? `<span class="setDue">${cash(price)} to finish</span>` : ''
    const pieces = `<div class="setSavings">${meter(count, c.pieces.length, c.name + ' set progress')}<b>${count} / ${c.pieces.length} owned</b>${totalLeft}</div>`
    const prompt = !forSale
      ? blockedButton()
      : missingList.length > 1
        ? btn(
            'finishPick:' + i.id,
            'Choose pieces',
            'primary',
            'Choose pieces from ' + i.name + ' · ' + price + ' coins to finish',
          )
        : price
          ? user.balance >= price
            ? btn('finishPick:' + i.id, 'Finish set ' + cash(price), 'primary')
            : btn('visit:' + i.id, 'View set ' + cash(price), 'secondary')
          : btn('visit:' + i.id, 'View set ' + ico('next'), 'secondary')
    return `<div class="spotlightBox">
 <div class="landscape" data-sky="${theme(i)}">${portrait(i)}
 <div class="landscapeText"><span class="signpost">${ico('layers')} ${note}</span><h2>${i.name}</h2>${pieces}${summary}</div></div>
 <div class="pickFooter">${btn('visit:' + i.id, 'View set ' + ico('next'), 'subLink', 'View ' + i.name + ' set')}<div>${missingList.length ? tryAction + prompt : (allWorn ? '' : tryAction) + earnedAction}</div></div>
 </div>`
  }
  function goalCard(i) {
    if (!i)
      return (
        '<div class="questBox"><h2>All characters earned!</h2>' + openList('characters', 'View album') + '</div>'
      )
    if (i.slot === 'portrait') return goalFeature(i)
    const [done, target] = progress(i)
    return `<div class="questBox"><div class="questIntro"><span class="goalImage">${mini(i)}</span>
 <div><span class="signpost">Tracked title</span><h2>${esc(i.name)}</h2></div></div>
 <p>${esc(i.goal)}</p><div class="questMeter">${meter(done, target, i.name)}<b>${meterText(i)}</b></div>
 <div class="pickFooter">${btn('goal:' + i.id, 'View title ' + ico('next'), 'subLink')}${trackButton(i)}</div></div>`
  }
  function forYou() {
    const c = heroSet(),
      target = goalChoice(),
      pool = variedItems().filter((i) => available(i) && i.price <= user.balance)
    const starterSets = sets.filter((s) => s.portrait_id !== target?.id).slice(0, 3)
    const picks = pool
      .filter((i) => !c || i.collection !== c.id)
      .concat(pool.filter((i) => c && i.collection === c.id))
      .slice(0, 6)
    const collection = sets
      .filter((s) => s.portrait_id !== target?.id && s !== c && (c || !starterSets.includes(s)))
      .slice(0, 6)
    return `<main class="playPanel discoverySheet curated">
 ${primaryHeading('For you', `<nav class="browseLinks">${openList('characters')}${openList('items')}</nav>`)}
 <div class="forPair ${c ? '' : 'newPair'}">${c ? completeCard(c) : goalCard(target)}
 ${
   c
     ? goalCard(target)
     : `<div class="startAlbum"><span class="signpost">${ico('album')} Character sets</span><h2>Find a favourite</h2>
 <div class="sampleRoster">${starterSets.map((c) => cardForCharacter(item(c.portrait_id))).join('')}</div>
 <p>Try any look for free. Earn the character to buy matching items.</p></div>`
 }</div>
 <div class="moreToTry"><h3>${picks.length ? 'Within your balance' : 'Looks to try'}</h3>${picks.length ? cash(user.balance) : openList('characters', 'View all')}</div>
 ${picks.length ? `<div class="marketGrid fewItems">${picks.map((i) => itemCard(i, false)).join('')}</div>` : `<div class="sampleRoster freeLooks">${collection.map((c) => cardForCharacter(item(c.portrait_id))).join('')}</div>`}
 </main>`
  }

  // All items
  let featuredItem = '',
    lastGroup = null,
    extraOffsets = {},
    lastShelfPosition = 0
  const typeSequence = ['banner', 'frame', 'answer_effect', 'entrance', 'plate', 'colour', 'victory']
  let filtersShown = false,
    comparingItem = false
  const inItems = () => ui.page === 'discover' && ui.list === 'items'
  function itemScene(i, original = false) {
    const look = original ? user.worn : { ...user.worn, [i.slot]: i.id }
    const key = slotScene[i.slot]
    return key ? simulateScene(look, key === 'entrance' ? 'lobby' : key) : profileScene(look, false)
  }
  function itemActions(i) {
    const need = req(i)
    const canEquip = own(i) && !worn(i)
    const staged = !worn(i) && ui.draft[i.slot] === i.id
    const tryLabel = staged || worn(i) ? 'View My Look' : 'Try in My Look'
    const primary = need
      ? btn('goal:' + need.id, 'Unlock goal', 'primary')
      : canEquip
        ? btn('wearOne:' + i.id, 'Equip', 'primary')
        : worn(i)
          ? ''
          : !available(i)
            ? blockedButton()
            : i.price > user.balance
              ? ''
              : btn(
                  'buyOne:' + i.id,
                  'Buy ' + cash(i.price),
                  'primary',
                  'Review purchase for ' + i.price + ' coins',
                )
    return `<div class="oneActions">${btn('takeOne:' + i.id, ico('style') + tryLabel, 'secondary')}${primary}</div>`
  }
  function itemPreview(i, popup = false) {
    const source = item(i.requires_owned_portrait),
      need = req(i)
    const staged = !worn(i) && ui.draft[i.slot] === i.id
    const previewMark = '<span class="previewMark">' + ico('eye') + (staged ? 'In My Look' : 'Preview') + '</span>'
    const label = need
      ? 'Earn ' + need.name + ' first'
      : !own(i) && i.price > user.balance
        ? num(i.price - user.balance) + ' more coins needed'
        : names[i.slot] + (source ? ' · ' + source.name : '')
    return `<div class="itemWindow">${itemScene(i)}${slotScene[i.slot] ? tool('againOne:' + i.id, 'reset', 'Replay effect', 'oneReplay') : ''}</div>
 <div class="itemFacts" aria-live="polite" aria-atomic="true"><div>${popup ? '' : '<h3>' + esc(i.name) + '</h3>'}<span>${esc(label)}</span></div>${own(i) || need || !available(i) || i.price > user.balance ? status(i) : previewMark}</div>
 ${itemActions(i)}`
  }
  // The catalogue has three states. Browsing shows the equipped profile. A selection
  // previews a single slot and comparison shows that same slot as currently worn.
  function equippedIntro() {
    return `<div class="itemWindow${user.alias.length > 13 ? ' lengthyName' : ''}">${profileScene(user.worn, false)}</div>
 <div class="itemWelcome">
 <div><h3>Your look</h3><span>${ico('eye')}<span class="tapHint">Tap an item to preview it</span><span class="clickHint">Select an item to preview it here.</span></span></div>
 <span class="equippedMark">${ico('check')} Equipped</span>
 </div>`
  }
  function displayItem(i) {
    const active = item(user.worn[i.slot])
    const original = comparingItem || worn(i)
    const shown = comparingItem ? active : i
    const need = req(i),
      staged = !worn(i) && ui.draft[i.slot] === i.id
    const motion = slotScene[i.slot]
    const name = shown?.name || emptyLabel[i.slot]
    const source = item(shown?.requires_owned_portrait)
    const family = names[i.slot] + (source ? ' · ' + source.name : '')
    let info = esc(family)
    if (!original) {
      if (need) info = 'Earn ' + esc(need.name) + ' first'
      else if (own(i)) info = esc(names[i.slot]) + ' · Owned'
      else if (!available(i)) info = blocked()
      else if (i.price > user.balance) info = cash(i.price) + ' · ' + num(i.price - user.balance) + ' more needed'
      else if (staged) info = esc(names[i.slot]) + ' · In My Look'
    }
    const flag = original ? ico('check') + 'Equipped' : ico('eye') + 'Preview'
    const toggle = worn(i)
      ? btn('clearOne', 'Done', 'secondary doneViewing', 'Return to your equipped profile')
      : btn(
          'compareOne',
          ico('swap') + (comparingItem ? 'Preview' : 'Compare'),
          'secondary compareItem',
          comparingItem
            ? 'Preview ' + i.name
            : 'Compare ' + i.name + ' with your equipped ' + names[i.slot].toLowerCase(),
          comparingItem,
        )
    const compareBar = `<div class="comparisonLine"><span>Comparing with <strong>${esc(i.name)}</strong></span>${btn('clearOne', 'Clear', 'subLink', 'Clear preview')}</div>`
    return `<div class="itemWindow${motion ? ' playsEffect' : ''}${user.alias.length > 13 ? ' lengthyName' : ''}">${itemScene(i, original)}
 <span class="viewFlag${original ? ' wearingNow' : ''}">${flag}</span>
 ${motion ? tool('againOne:' + i.id, 'reset', 'Replay effect', 'oneReplay') : ''}</div>
 <div class="itemFacts" aria-live="polite" aria-atomic="true"><div><h3>${esc(name)}</h3><span>${info}</span></div>${toggle}</div>
 ${comparingItem ? compareBar : itemActions(i)}`
  }
  // Start with affordable pieces. Keep the order during the visit, including after a purchase.
  const initialRank = new Map(variedItems().map((i, n) => [i.id, n]))
  const pairedRows = (list) => catalogue.kind === 'all' && !catalogue.query.trim() && list.length > 6
  function itemResults() {
    const list = marketMatches()
    const group = pairedRows(list)
    return list.sort(
      (a, b) =>
        (group ? typeSequence.indexOf(a.slot) - typeSequence.indexOf(b.slot) : 0) ||
        initialRank.get(a.id) - initialRank.get(b.id),
    )
  }
  const safeItem = (list = itemResults()) => list.find((i) => i.id === featuredItem) || null
  function choice(i, active) {
    const card = itemCard(i, true)
    return card.replace('class="marketItem', 'aria-pressed="' + (i.id === active?.id) + '" class="marketItem')
  }
  function shelfButtons(k) {
    const arrow = (dir, icon, label) =>
      tool('slideRow:' + dir + '_' + k, icon, label + ' ' + slots[k].toLowerCase(), 'rowStep')
    return `<div class="rowSteps">${arrow('prev', 'prev', 'Previous')}${arrow('next', 'next', 'More')}</div>`
  }
  function groupShelf(k, rows, active = null) {
    const all = catalogue.kind === 'all'
    const control =
      all && rows.length <= 2
        ? ''
        : all
          ? btn('seeType:' + k, 'See all ' + ico('next'), 'subLink', 'See all ' + slots[k].toLowerCase())
          : btn('seeType:all', ico('back') + 'All types', 'subLink')
    return `<div class="typeShelf" role="group" aria-label="${slots[k]}">
  <div class="shelfTitle"><h3>${slots[k]} <span>${rows.length}</span></h3>${all ? shelfButtons(k) : ''}${control}</div>
  <div class="${all ? 'scroller' : 'marketGrid'}" data-shelf="${k}">${rows.map((i) => choice(i, active)).join('')}</div></div>`
  }
  function rowState(row) {
    if (!row) return
    const arrows = row.previousElementSibling?.querySelector('.rowSteps')
    if (!arrows) return
    const end = row.scrollWidth - row.clientWidth
    arrows.hidden = end < 2
    arrows.firstElementChild.disabled = row.scrollLeft < 2
    arrows.lastElementChild.disabled = row.scrollLeft > end - 2
  }
  function checkRows() {
    if (!inItems()) return
    document.querySelectorAll('.scroller[data-shelf]').forEach(rowState)
  }
  function slideRow(value) {
    const dir = value.startsWith('prev_') ? -1 : 1,
      key = value.slice(5)
    const row = document.querySelector('.scroller[data-shelf="' + key + '"]')
    if (!row) return
    const step = row.children[1].offsetLeft - row.children[0].offsetLeft
    const count = Math.max(1, Math.floor((row.clientWidth + 12) / step) - 1)
    row.scrollBy({
      left: dir * count * step,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  {
    document.addEventListener(
      'scroll',
      (e) => {
        if (e.target.matches?.('.scroller[data-shelf]')) rowState(e.target)
      },
      true,
    )
    window.addEventListener('resize', () => requestAnimationFrame(checkRows))
    document.addEventListener('keydown', (e) => {
      if (modal.open || !inItems() || !['ArrowRight', 'ArrowLeft'].includes(e.key)) return
      const button = e.target.closest('.scroller .marketItem')
      if (!button) return
      e.preventDefault()
      const next = e.key === 'ArrowRight' ? button.nextElementSibling : button.previousElementSibling
      if (next) {
        next.focus({ preventScroll: true })
        next.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        next.click()
      }
    })
  }
  function marketContent() {
    const list = itemResults()
    if (!list.length) return blank('No matching items', 'clearMarket')
    const focus = safeItem(list)
    if (pairedRows(list) || catalogue.kind !== 'all') {
      return typeSequence
        .map((k) => {
          const group = list.filter((i) => i.slot === k)
          return group.length ? groupShelf(k, group, focus) : ''
        })
        .join('')
    }
    return `<div class="resultText"><strong>${lineCount(list.length)}</strong><span>Tap to preview</span></div>
 <div class="marketGrid previewChoices">${list.map((i) => choice(i, focus)).join('')}</div>`
  }
  const filterSummary = () =>
    [catalogue.kind !== 'all', catalogue.filter !== 'all', catalogue.query.trim()].filter(Boolean).length || ''
  function controlsHtml() {
    const choose = (id, label, opts) => pick(id, label, opts, catalogue[id]).replace('data-key', 'data-market')
    return `<div id="itemTools" class="shopTools"><label class="marketSearch">${ico('search')}<input type="search" id="itemQuery" autocomplete="off" maxlength="70" aria-label="Search items or characters" placeholder="Search items or characters" value="${esc(catalogue.query)}"></label>
 ${choose('kind', 'Item type', { ...catalogueType, all: 'All types' })}
 ${choose('filter', 'Availability', { all: 'Any status', available: 'For sale', afford: 'Affordable', owned: 'Owned', locked: 'Locked' })}</div>`
  }
  function marketView() {
    const results = itemResults(),
      i = safeItem(results)
    const expanded = filtersShown || !results.length
    const filters =
      '<button type="button" data-act="liveFilters" aria-controls="itemTools" aria-expanded="' +
      expanded +
      '" class="subLink liveFilterToggle">' +
      ico('search') +
      'Filters<span>' +
      filterSummary() +
      '</span></button>'
    return `<main class="playPanel liveMarket byCategory">
 <section id="itemStage" aria-label="Item preview" ${!results.length ? 'hidden' : ''}>${stageContent(i, results.length)}</section>
 <section class="liveGoods">${primaryHeading('All items', '<nav class="browseLinks">' + filters + openList('characters') + '</nav>')}${controlsHtml()}
 <div id="catalogueResults">${marketContent()}</div></section></main>`
  }
  function saveShelves() {
    if (!inItems()) return
    lastShelfPosition = $('#catalogueResults')?.scrollTop || 0
    if (catalogue.kind === 'all')
      document
        .querySelectorAll('.scroller[data-shelf]')
        .forEach((row) => (extraOffsets[row.dataset.shelf] = row.scrollLeft))
  }
  function resumeShelves() {
    if (!inItems()) return
    $('#catalogueResults').scrollTop = lastShelfPosition
    if (catalogue.kind === 'all')
      document
        .querySelectorAll('.scroller[data-shelf]')
        .forEach((row) => (row.scrollLeft = extraOffsets[row.dataset.shelf] || 0))
    checkRows()
  }
  function anchorChoice(el, previousTop) {
    const rect = el.getBoundingClientRect()
    const row = el.closest('.scroller')
    if (row) {
      const bounds = row.getBoundingClientRect()
      if (rect.left < bounds.left) row.scrollLeft -= Math.ceil(bounds.left - rect.left)
      else if (rect.right > bounds.right) row.scrollLeft += Math.ceil(rect.right - bounds.right)
    }
    if (!small()) {
      const results = $('#catalogueResults'),
        view = results.getBoundingClientRect()
      if (rect.top < view.top) results.scrollTop -= Math.ceil(view.top - rect.top + 3)
      else if (rect.bottom > view.bottom) results.scrollTop += Math.ceil(rect.bottom - view.bottom + 3)
      return
    }
    if (innerHeight < 466) return
    const delta = rect.top - previousTop
    if (scrollY && delta) window.scrollBy(0, delta)
    const current = el.getBoundingClientRect()
    const top = $('#itemStage').getBoundingClientRect().bottom + 6
    const bottom = $('.dockNav').getBoundingClientRect().top - 8
    if (current.top < top) window.scrollBy(0, Math.floor(current.top - top))
    else if (current.bottom > bottom) window.scrollBy(0, Math.ceil(current.bottom - bottom))
  }
  function fitFirstRow() {
    if (!inItems() || scrollY || !small() || innerHeight < 466) return
    const row = $('.liveGoods .marketItem')
    if (!row) return
    const cutoff = row.getBoundingClientRect().bottom - innerHeight + ($('.dockNav')?.offsetHeight || 0) + 8
    if (cutoff > 0) {
      const top = document.querySelector('.collectionBar').getBoundingClientRect().top
      const max = $('.liveMarket').getBoundingClientRect().top - 4
      const player = $('.profileButton')?.getBoundingClientRect().top - 3
      if (!featuredItem && player >= cutoff) {
        window.scrollBy(0, player)
        return
      }
      window.scrollBy(0, Math.max(0, Math.min(max, cutoff < top ? top : cutoff)))
    }
  }
  window.addEventListener('resize', () => requestAnimationFrame(fitFirstRow))
  function stageContent(i, count) {
    if (!count) return ''
    return i ? displayItem(i) : equippedIntro()
  }
  function changeFeatured(i, count = itemResults().length) {
    const stage = $('#itemStage')
    if (!stage) return
    stage.hidden = !count
    stage.innerHTML = stageContent(i, count)
    for (const button of document.querySelectorAll('.liveGoods .marketItem'))
      button.setAttribute('aria-pressed', button.dataset.act === 'inspectDiscovery:' + i?.id)
  }
  function updateMarket() {
    comparingItem = false
    featuredItem = ''
    lastGroup = null
    extraOffsets = {}
    lastShelfPosition = 0
    if ($('#catalogueResults')) $('#catalogueResults').innerHTML = marketContent()
    if (inItems()) {
      $('.liveFilterToggle span').textContent = filterSummary()
      const rows = itemResults()
      changeFeatured(safeItem(rows), rows.length)
      $('#catalogueResults').scrollTop = 0
      checkRows()
    }
  }
  function chooseShelf(value) {
    const up = value === 'all'
    saveShelves()
    if (!up) lastGroup = { id: value, y: scrollY, list: lastShelfPosition }
    const old = up ? lastGroup : null
    catalogue.kind = value
    lastShelfPosition = old?.list || 0
    const rows = itemResults()
    if (!rows.some((i) => i.id === featuredItem)) {
      featuredItem = ''
      comparingItem = false
    }
    draw(true)
    if (up) {
      window.scrollTo(0, old?.y || 0)
      lastGroup = null
    } else if (small()) {
      $('.liveMarket').scrollIntoView({ block: 'start' })
    }
    const focus = up
      ? document.querySelector('[data-act="seeType:' + old?.id + '"]')
      : document.querySelector('[data-act="seeType:all"]')
    focus?.focus({ preventScroll: true })
  }
  document.addEventListener('input', (e) => {
    if (e.target.id === 'itemQuery') {
      catalogue.query = e.target.value
      updateMarket()
    }
  })
  document.addEventListener('change', (e) => {
    if (e.target.dataset.market) {
      catalogue[e.target.dataset.market] = e.target.value
      updateMarket()
    }
  })

  // Purchase confirmation. A write returns a complete account snapshot.
  // Equipping is a separate operation and can be retried without buying again.
  let checkout = null
  function focusPurchaseTitle() {
    const title = modal.querySelector('#dialogHeading')
    if (title) {
      title.tabIndex = -1
      title.focus({ preventScroll: true })
    }
  }
  const lineCount = (n) => n + ' ' + (n === 1 ? 'item' : 'items')
  const payItems = () => checkout.list.filter((i) => checkout.included.has(i.id))
  const estimate = () => cost(payItems())
  function payableLook() {
    // A partial purchase only changes the selected slots. It never swaps in a different character.
    if (checkout.included.size < checkout.list.length) {
      return { ...checkout.before, ...Object.fromEntries(payItems().map((i) => [i.slot, i.id])) }
    }
    const look = { ...checkout.look }
    for (const i of checkout.list) if (!checkout.included.has(i.id)) look[i.slot] = checkout.before[i.slot] || null
    return look
  }
  function lookChanges() {
    const result = payableLook()
    const extra = keys.filter(
      (k) => (result[k] || null) !== (checkout.before[k] || null) && !checkout.list.some((i) => i.slot === k),
    )
    return extra
      .map((k) => (result[k] ? item(result[k])?.name : 'Default ' + names[k].toLowerCase()))
      .filter(Boolean)
  }
  function titleFor(list) {
    const id = list[0]?.collection
    if (list.length === 1) return list[0].name
    if (id && list.every((i) => i.collection === id)) return sets.find((c) => c.id === id)?.name || 'Matching set'
    return 'Your new look'
  }
  function receiptHeading() {
    const { list } = checkout
    const match =
      list[0]?.collection &&
      sets.find((c) => c.id === list[0].collection && list.every((i) => i.collection === c.id))
    if (match) return match
    return null
  }
  function identityBand(result = false) {
    const view = payableLook(),
      source = receiptHeading(),
      list = result ? checkout.paid : checkout.list
    // A single piece or partial order should show the actual character and frame.
    const wearingSet =
      source && view.portrait === source.portrait_id && source.pieces.every((i) => view[i.slot] === i.id)
    const c = wearingSet ? source : null
    const avatar = c ? item(c.portrait_id) : item(view.portrait)
    const id = avatar?.id === view.portrait ? item(view.frame) : null
    const name = c ? c.name : titleFor(checkout.list)
    const note = c
      ? total(c.pieces) + ' / ' + c.pieces.length + ' pieces owned'
      : list.length === 1
        ? names[list[0].slot]
        : lineCount(payItems().length) + ' selected'
    const banner = c?.id || sky(view)
    const showPlayer = !c
    const caption = showPlayer
      ? plate(view) + '<span>' + esc(at(view, 'title') || '') + '</span>'
      : '<b>' + esc(name) + '</b><span>' + note + '</span>'
    return `<div class="payHero${!c ? ' payLook' : ''}" data-sky="${banner}">${avatar && c ? portrait(avatar) : face(avatar, id)}
 <span class="payCaption${showPlayer ? ' payPlayer' : ''}">${caption}</span>
 ${result ? '' : btn('watch', '' + ico('play', true) + 'Preview', 'miniPlay', 'Preview selected items', undefined, !payItems().length)}</div>`
  }
  function renderRows() {
    const canPick = checkout.list.length > 1 && !checkout.list.some((i) => req(i))
    return `<div class="purchaseRows">${checkout.list
      .map((i) => {
        const checked = checkout.included.has(i.id)
        const content = `${canPick ? `<span class="selectedBox">${checked ? ico('check') : ''}</span>` : ''}${mini(i)}
  <span class="transactionName"><b>${esc(i.name)}</b><small>${names[i.slot]}</small></span>${cash(i.price)}`
        return canPick
          ? btn(
              'include:' + i.id,
              content,
              'payRow checkRow',
              (checked ? 'Remove ' : 'Include ') + i.name + ' · ' + i.price + ' coins',
              checked,
            )
          : `<div class="payRow">${content}</div>`
      })
      .join('')}</div>`
  }
  function paymentSummary() {
    const due = estimate(),
      left = user.balance - due
    return `<div class="balanceSteps">
 <div><small>Balance</small>${cash(user.balance)}</div>
 ${ico('arrow')}
 <div><small>${left < 0 ? 'Short by' : 'After<span> purchase</span>'}</small><span class="${left < 0 ? 'deficit' : 'remainder'}">${cash(Math.abs(left))}</span></div>
 </div>`
  }
  function showCheckout(focusKey = '') {
    const tx = checkout,
      n = estimate(),
      count = payItems().length,
      blocked = !count || n > user.balance || tx.list.some((i) => !!req(i))
    if (tx.done || tx.pending) return
    const before = modal.open ? modal.scrollTop : 0
    const rowsOffset = modal.open ? modal.querySelector('.purchaseRows')?.scrollTop || 0 : 0
    const pieces = tx.list.length > 1 && !tx.list.some((i) => req(i))
    const extra = lookChanges()
    const unpaid = tx.list.map(req).find(Boolean)
    const heading = unpaid
      ? 'Character locked'
      : pieces
        ? 'Choose your pieces'
        : n > user.balance
          ? 'More coins needed'
          : 'Review purchase'
    let actions = ''
    if (unpaid) actions = btn('targetUnlock:' + unpaid.id, 'View unlock goal', 'primary')
    else if (n > user.balance && !pieces) actions = btn('cancelPay', 'Keep browsing', 'secondary')
    else {
      const amount = count ? ' ' + cash(n) : ''
      actions =
        btn(
          'pay:equip',
          'Buy & equip' + amount,
          'primary',
          'Buy and equip for ' + n + ' coins',
          undefined,
          blocked,
        ) + btn('pay:store', 'Buy only' + amount, 'secondary', 'Buy only for ' + n + ' coins', undefined, blocked)
    }

    const select = pieces
      ? `<div class="chooseLine"><span>${count} of ${tx.list.length} selected</span>${btn('selectAll', count === tx.list.length ? 'Clear all' : 'Select all', 'subLink')}</div>`
      : ''
    let copy = unpaid || n > user.balance || extra.length ? '' : 'Choose “Buy only” to keep your current look.'
    if (pieces) {
      if (!count) copy = 'Select at least one item to continue.'
      else if (n > user.balance) copy = 'Remove items to fit your balance.'
      else if (count < tx.list.length) {
        const part = count === 1 ? 'your ' + names[payItems()[0].slot].toLowerCase() : 'the selected items'
        copy = 'Buy & equip changes only ' + part + '. Buy only keeps your current look.'
      } else if (!extra.length) copy = '“Buy only” keeps your current look.'
    }
    const alert = unpaid ? 'Earn ' + unpaid.name + ' to unlock these items.' : ''
    const applyCopy =
      extra.length === 1 && extra[0] === at(tx.look, 'portrait')
        ? '“Buy & equip” also switches to ' + extra[0] + '.'
        : 'Equipping also applies ' + extra.join(', ') + '.'
    const info = `${copy ? `<p class="paymentHint">${copy}</p>` : ''}${extra.length && count && !unpaid && n <= user.balance ? `<p class="alsoWorn">${esc(applyCopy)}</p>` : ''}
 ${alert ? `<p class="payAlert">${esc(alert)}</p>` : ''}`
    pop(
      heading,
      `<div class="paySheet">${identityBand()}${select}${renderRows()}${unpaid ? '<div class="payGoal"><strong>' + esc(unpaid.achievement || unpaid.name) + '</strong><span>' + esc(unpaid.goal || '') + '</span></div>' : paymentSummary()}${info}
 <div class="paymentButtons">${actions}</div></div>`,
      'purchaseDialog',
    )
    if (pieces) {
      const region = modal.querySelector('.chooseLine span')
      region.setAttribute('aria-live', 'polite')
      region.setAttribute('aria-atomic', 'true')
      region.setAttribute(
        'aria-label',
        count +
          ' of ' +
          tx.list.length +
          ' selected, ' +
          n +
          ' coins. ' +
          (user.balance >= n ? user.balance - n + ' remaining.' : n - user.balance + ' more needed.'),
      )
    }
    modal.scrollTop = before
    if (rowsOffset) modal.querySelector('.purchaseRows').scrollTop = rowsOffset
    if (!focusKey) focusPurchaseTitle()
    if (focusKey) {
      const control = modal.querySelector('[data-act="' + focusKey + '"]')
      control?.focus({ preventScroll: true })
      if (focusKey.startsWith('include:')) control?.scrollIntoView({ block: 'nearest' })
    }
  }
  function confirmBuy(look, pieces) {
    if (checkout?.pending) return
    const list = Array.from(new Set(pieces.map((i) => i.id)))
      .map(item)
      .filter((i) => i?.price && !own(i))
    if (list.some((i) => !available(i)) || pieces.some((i) => !own(i) && !available(i))) {
      announce(blocked())
      return
    }
    if (!list.length) {
      announce('You already own these items')
      return
    }
    checkout = {
      look: { ...look },
      before: { ...user.worn },
      list,
      included: new Set(list.map((i) => i.id)),
      done: false,
      pending: false,
    }
    showCheckout()
  }
  function demoSlide(selected) {
    const tx = checkout,
      plan = payableLook()
    const fields = keys.filter((k) => (plan[k] || null) !== (tx.before[k] || null))
    const available = [...new Set(fields.map((k) => slotScene[k] || 'profile'))]
    if (!available.length) available.push('profile')
    const key = available.includes(selected) ? selected : available[0]
    tx.demo = key
    const title =
      key === 'profile'
        ? titleFor(tx.list)
        : at(plan, key === 'win' ? 'victory' : key === 'answer' ? 'answer_effect' : 'entrance')
    const art =
      key === 'profile' ? profileScene(plan, false) : simulateScene(plan, key === 'entrance' ? 'lobby' : key)
    const back = tx.done ? 'Back to receipt' : 'Back to purchase'
    pop(
      esc(title),
      `<div class="tryWrap">${art}</div>
 <div class="miniScenes">${available.map((k) => btn('slide:' + k, sceneNames[k], '', 'Show ' + sceneNames[k], key === k)).join('')}${key === 'profile' ? '' : tool('slide:' + key, 'reset', 'Replay')}</div>
 <div class="paymentButtons singleButton">${btn('resumePay', ico('back') + back, 'secondary')}</div>`,
      'purchaseDialog payDemo',
    )
    focusPurchaseTitle()
  }
  function ordinaryReceipt() {
    const { paid, n, applied } = checkout
    const label = paid.length === 1 ? paid[0].name : lineCount(paid.length)
    const extra = lookChanges()
    const c = receiptHeading()
    const completed = c && c.pieces.every(own)
    const text = applied
      ? 'Your new look is equipped.'
      : extra.length
        ? 'Equip this look to also apply ' + extra.join(', ') + '.'
        : 'Your current look is unchanged.'
    const headline = completed
      ? 'Set complete!'
      : applied
        ? 'Look equipped'
        : completed
          ? 'Set complete!'
          : 'Added to collection'
    const purchased = paid
      .map(
        (i) =>
          `<div class="payRow">${mini(i)}<span class="transactionName"><b>${i.name}</b><small>${names[i.slot]}</small></span><span class="confirmedMark">${ico('check')} ${worn(i) ? 'Equipped' : 'Owned'}</span></div>`,
      )
      .join('')
    const actions = applied
      ? btn('watch', ico('play', true) + 'Preview', 'secondary') + btn('finishPay', 'Done', 'primary')
      : btn('finishPay', 'Keep browsing', 'secondary') +
        btn('applyPaid', extra.length ? 'Equip look' : 'Equip now', 'primary')
    pop(
      headline,
      `<div class="paySheet">
 ${identityBand(true)}
 <div class="outcomeLine">${ico('check')}<span>${label} purchased</span>${cash(n)}</div>
 <div class="purchaseRows">${purchased}</div>
 <div class="leftLine"><span>Remaining balance</span>${cash(user.balance)}</div>
 <p class="paymentHint">${esc(text)}</p>
 <div class="paymentButtons">${actions}</div></div>`,
      'purchaseDialog received',
    )
    focusPurchaseTitle()
  }
  async function equipPurchase() {
    const tx = checkout
    const look = payableLook()
    const delta = differencesFor(look)
    if (!tx.done || tx.applied || delta.some((k) => look[k] && !own(item(look[k])))) return
    await save({ action: 'equip', changes: Object.fromEntries(delta.map((k) => [k, look[k] || null])) })
    tx.applied = true
  }
  function redrawAfterCheckout() {
    const tx = checkout
    const effect = tx.paid.find((i) => slotScene[i.slot])
    {
      const complete = finishedSets()[0]
      if (complete) {
        latestSet = complete
        shownSet = false
      }
    }
    settleLook(tx.before, tx.paid)
    if (tx.applied && effect && !changed()) ui.scene = slotScene[effect.slot]
    draw()
    receipt()
  }
  async function completePayment(equip) {
    const tx = checkout
    if (!tx || tx.done || tx.pending) return
    const paid = payItems(),
      n = cost(paid)
    if (!paid.length || n > user.balance || paid.some((i) => !available(i) || user.offers[i.id] !== i.price))
      return
    tx.pending = true
    modal.querySelectorAll('button').forEach((b) => (b.disabled = true))
    try {
      await save({
        action: 'buy',
        items: paid.map((i) => i.id),
        total: n,
        prices: Object.fromEntries(paid.map((i) => [i.id, i.price])),
      })
      Object.assign(tx, { done: true, paid, n, applied: false })
      if (equip) await equipPurchase()
      redrawAfterCheckout()
    } catch {
      if (tx.done) {
        if (stale) {
          writeFailure('equip')
          return
        }
        tx.applied = differencesFor(payableLook()).length === 0
        tx.equipFailed = !tx.applied
        redrawAfterCheckout()
      } else writeFailure('buy')
    } finally {
      tx.pending = false
    }
  }
  // A mixed purchase may include the last piece of a set and an unrelated item.
  function finishedSets() {
    return sets.filter(
      (c) => c.pieces.every(own) && c.pieces.some((i) => checkout.paid.some((j) => j.id === i.id)),
    )
  }
  const sceneOptions = (c) => ['entrance', 'answer_effect', 'victory'].filter((k) => bySlot(c, k))
  function rewardDetails(c) {
    const tx = checkout
    const status = tx.applied ? 'Equipped' : 'Owned'
    const other = tx.paid.filter((i) => !c.pieces.includes(i)).map((i) => i.name)
    return `<div class="costLine"><span>Spent ${cash(tx.n)}</span><span>Balance ${cash(user.balance)}</span></div>
 <div class="setState">${ico('check')} ${tx.paid.length} new ${tx.paid.length === 1 ? 'item' : 'items'} · ${status}</div>
 ${other.length ? '<p class="paymentHint">Also purchased ' + esc(other.join(', ')) + '.</p>' : ''}`
  }
  function reveal(c) {
    const length = c.pieces.length
    const purchased = new Set(checkout.paid.map((i) => i.id))
    const cells = c.pieces
      .map((i, j) => {
        const added = purchased.has(i.id)
        return `<div title="${esc(i.name)}" class="setCell${added ? ' acquired' : ''}" style="--step:${j}">${mini(i)}<i>${added ? 'New' : ico('check')}</i><span>${i.slot === 'answer_effect' ? 'Answer' : names[i.slot]}</span></div>`
      })
      .join('')
    return `<div class="revealArt" data-sky="${c.id}">
 <div aria-hidden="true" class="rewardSparks">${special(c.id)}</div>${face(item(c.portrait_id), bySlot(c, 'frame'))}
 <h3>${esc(c.name)}</h3></div>
 <div class="filledSet"><strong>${ico('layers')} Matching set</strong><span>${length} / ${length} collected</span></div>
 <div class="setCells" style="--count:${length}">${cells}</div>`
  }
  function tryReward(c, slot) {
    const scenes = sceneOptions(c)
    const current = scenes.includes(slot) ? slot : scenes[0]
    const example = bySlot(c, current)
    const key = { entrance: 'lobby', answer_effect: 'answer', victory: 'win' }[current] || 'profile'
    const model = setLook(checkout.before, c)
    return `<div class="sceneBox">${simulateScene(model, key)}</div>
 <div class="nowPlaying"><span>${mini(example)}<span><b>${esc(example.name)}</b><small>${esc(c.name)} · ${names[current]}</small></span></span>
 ${btn('clip:' + current, ico('reset') + 'Replay', 'replayClip', 'Replay ' + example.name)}</div>
 <div class="effectTabs">${scenes.map((k) => btn('clip:' + k, k === 'answer_effect' ? 'Answer' : names[k], '', 'Show ' + names[k], k === current)).join('')}</div>`
  }
  function rewardCard(c, slot = '', focus = '') {
    const film = !!slot
    checkout.revealSet = c
    const done = finishedSets()
    const tabs =
      done.length > 1
        ? '<div class="effectTabs">' +
          done
            .map((other) =>
              btn('showSet:' + other.id, esc(other.name), '', 'View completed ' + other.name, c === other),
            )
            .join('') +
          '</div>'
        : ''
    const visuals = tabs + (film ? tryReward(c, slot) : reveal(c))
    const plan = payableLook()
    const equipLabel = checkout.paid.some((i) => !c.pieces.includes(i))
      ? 'Equip look'
      : plan.portrait === c.portrait_id && c.pieces.every((i) => plan[i.slot] === i.id)
        ? 'Equip set'
        : lookChanges().length
          ? 'Equip look'
          : 'Equip now'
    let controls = ''
    if (!checkout.applied)
      controls = btn('finishPay', 'Keep browsing', 'secondary') + btn('applyPaid', equipLabel, 'primary')
    else {
      if (!film && sceneOptions(c).length)
        controls = btn('clip:' + sceneOptions(c)[0], ico('play', true) + 'See in action', 'secondary')
      if (film) controls = btn('returnSet', ico('back') + 'View set', 'secondary')
      controls += btn('finishPay', 'Done', 'primary')
    }
    pop(
      'Set complete!',
      `<div class="completionBody">${visuals}${rewardDetails(c)}
 <div class="paymentButtons">${controls}</div></div>`,
      'purchaseDialog received endCard ' + (film ? 'sceneEnd' : 'revealEnd'),
    )
    if (focus && modal.querySelector(focus)) modal.querySelector(focus).focus({ preventScroll: true })
    else focusPurchaseTitle()
  }
  function receipt() {
    const c = checkout.revealSet || finishedSets()[0]
    if (!c) ordinaryReceipt()
    else rewardCard(c)
    if (checkout.equipFailed && !checkout.applied)
      modal
        .querySelector('.paymentButtons')
        .insertAdjacentHTML(
          'beforebegin',
          '<p class="payAlert" role="alert">Purchase saved. Couldn’t equip this look. Try equipping again.</p>',
        )
  }
  function close() {
    if (busy || checkout?.pending) return
    checkout = null
    if (modal.open) modal.close()
  }
  modal.addEventListener('cancel', (e) => {
    e.preventDefault()
    if (busy || checkout?.pending) return
    if (checkout && modal.classList.contains('payDemo')) return checkout.done ? receipt() : showCheckout()
    close()
  })

  const arena = champion && window.createChampions({
    champions, variants, user, host, btn, ico, render: () => draw(),
    refresh: async () => {
      const before = user.worn
      update(await host.request({}, window))
      settleLook(before)
    },
    equip: async id => {
      const before = user.worn
      await save({ action: 'equip', changes: { portrait: id } })
      settleLook(before)
    },
  })
  function draw(scroll = false) {
    const previous = $('.shelfScroll')?.scrollTop || 0
    if (inItems() && $('#catalogueResults') && !scroll) saveShelves()
    if (ui.page !== 'discover' || ui.list !== 'picks') leavePicks()
    if (ui.page === 'look') {
      if (!ui.slot) ui.slot = lastSlot
      lastSlot = ui.slot
    }
    document.body.dataset.galleryActive = currentTab() ? 'yes' : 'no'
    document.body.dataset.entry = ui.page === 'discover' ? ui.list : ui.page
    header()
    let main
    if (ui.page === 'champions') {
      main = arena.view()
    } else if (ui.page === 'look') {
      main = '<main class="playPanel lookPane inSlot">' + styling() + shelf() + '</main>' + footer()
    } else if (currentTab()) {
      const shape = ui.detail ? 'spotlightOpen' : 'albumOpen'
      main =
        '<main class="playPanel galleryMain ' +
        shape +
        '">' +
        (ui.detail ? '' : shelfTools()) +
        '<div id="galleryContents">' +
        galleryContents() +
        '</div></main>' +
        footer()
    } else main = inItems() ? marketView() : forYou()
    $('#landing').innerHTML = topnav() + main
    const title = $('.fittingRoom>.toolLine h2')
    if (title && !changed()) title.textContent = at(ui.draft, 'portrait') || user.alias
    if (scroll) window.scrollTo(0, 0)
    else if ($('.shelfScroll')) $('.shelfScroll').scrollTop = previous
    if (currentTab()) showThumb()
    resumeShelves()
    if (scroll && inItems()) requestAnimationFrame(fitFirstRow)
  }
  function search() {
    if (currentTab()) return renderGallery()
    const list = $('.shelfScroll')
    if (list) {
      list.innerHTML = filterShelf()
      list.scrollTop = 0
    }
  }
  function pop(title, body, cl = '') {
    modal.className = 'popSheet ' + cl
    modal.innerHTML = `<div class="dialogHead"><h2 id="dialogHeading">${title}</h2>${tool('close', 'x', 'Close dialog')}</div>${body}`
    if (!modal.open) modal.showModal()
    modal.scrollTop = 0
  }
  function showGoal(i) {
    if (i.source === 'battle') return page('champions')
    if (i.slot === 'title') return goTo(i.mastery ? 'mastery' : 'achievements', i.id)
    const earned = own(i)
    pop(
      i.name,
      `<div class="goalArt">${mini(i)}<div><b>${i.rarity || i.group}</b><span>${earned ? 'Earned' : 'Locked'} · ${names[i.slot]}</span></div></div>
 ${!earned && i.slot === 'portrait' ? goalRequirement(i) + (!suit(i.id) ? goalCTA(i) : '') : requirement(i)}
 <div class="dialogActions">${earned ? btn('close', 'Done', 'secondary') : trackButton(i)}
 ${btn('ref:' + (i.mastery || i.rule?.ids?.some((t) => item(t)?.mastery) ? 'mastery' : 'achievements'), 'View ' + (i.mastery || i.rule?.ids?.some((t) => item(t)?.mastery) ? 'Mastery' : 'Achievements'), 'secondary')}</div>`,
    )
  }
  function previewRow(i, removeKey = '') {
    return `<div class="receiptRow">${i ? mini(i) : ico('x')}<div><strong>${i?.name || 'Default'}</strong><small>${names[i?.slot || removeKey]}</small></div>${i ? status(i) : ''}</div>`
  }

  function goBack() {
    if (busy) return
    if (ui.finder) {
      ui.finder = false
      ui.query = ''
      return draw()
    }
    if (currentTab() && selectedExtra) {
      selectedExtra = ''
      return draw()
    }
    if (currentTab() && ui.detail) return directSpotlight() ? toPrevious() : galleryReturn()
    if (inItems()) {
      if (comparingItem) {
        comparingItem = false
        changeFeatured(safeItem())
        return
      }
      if (featuredItem && !$('#itemQuery')?.matches(':focus')) return act('clearOne')
      if (catalogue.kind !== 'all' && lastGroup) return chooseShelf('all')
      saveShelves()
    }
    if (trail.length) return toPrevious()
    if (ui.page === 'discover') return page('look')
    return goTo('back')
  }
  async function route(key, value, el) {
    if (busy || checkout?.pending) return
    if (arena && key === 'duelBoss') return arena.challenge(value)
    if (arena && key === 'wearBoss') return arena.wear(value)
    if (arena && key === 'bossStyle') return arena.select(value)
    if (arena && key === 'bossMastery') return goTo('mastery', value)
    if (arena && key === 'browse' && value === 'characters' && !sets.length) return page('champions')
    if (arena && key === 'tab' && value === 'champions') {
      trail = []
      return page('champions')
    }
    if (key === 'back') return goTo('back')
    if (key === 'ref') return goTo(value)
    if (key === 'close' && !checkout) return close()
    if (checkout?.done && modal.open && modal.classList.contains('endCard')) {
      const c = checkout.revealSet
      if (key === 'showSet') {
        const chosen = finishedSets().find((s) => s.id === value)
        return chosen && rewardCard(chosen)
      }
      if (key === 'clip' && sceneOptions(c).includes(value))
        return rewardCard(
          c,
          value,
          el.classList.contains('replayClip')
            ? '.replayClip'
            : el.closest('.effectTabs')
              ? '.effectTabs button[aria-pressed="true"]'
              : '',
        )
      if (key === 'returnSet') return rewardCard(c)
    }
    const tx = checkout
    if (tx && modal.open && modal.classList.contains('purchaseDialog')) {
      if (tx.pending) return
      if (key === 'watch') return demoSlide()
      if (key === 'slide') return demoSlide(value)
      if (key === 'resumePay' || (key === 'close' && modal.classList.contains('payDemo')))
        return tx.done ? receipt() : showCheckout()
      if (key === 'cancelPay' || key === 'finishPay' || key === 'close') return close()
      if (key === 'targetUnlock') {
        close()
        return showGoal(item(value))
      }
      if (key === 'applyPaid' && tx.done && !tx.applied) {
        tx.pending = true
        try {
          await equipPurchase()
          redrawAfterCheckout()
        } catch {
          if (stale) return writeFailure('equip')
          tx.equipFailed = true
          receipt()
        } finally {
          tx.pending = false
        }
        return
      }
      if (tx.done) return
      if (key === 'pay') return completePayment(value === 'equip')
      {
        if (key === 'include' && tx.list.some((i) => i.id === value)) {
          if (tx.included.has(value)) tx.included.delete(value)
          else tx.included.add(value)
          return showCheckout('include:' + value)
        }
        if (key === 'selectAll') {
          tx.included = tx.included.size === tx.list.length ? new Set() : new Set(tx.list.map((i) => i.id))
          return showCheckout('selectAll')
        }
      }
    }
    if (key === 'liveFilters') {
      filtersShown = el.getAttribute('aria-expanded') !== 'true'
      el.setAttribute('aria-expanded', String(filtersShown))
      if (filtersShown && small() && $('.liveMarket').getBoundingClientRect().top > 0)
        $('.liveMarket').scrollIntoView({ block: 'start' })
      return
    }
    if (
      key === 'clearMarket' ||
      (key === 'tab' && value === 'discover') ||
      (key === 'browse' && value === 'items' && trail.at(-1)?.list !== 'items')
    ) {
      comparingItem = false
      filtersShown = false
      featuredItem = ''
      lastGroup = null
      extraOffsets = {}
      lastShelfPosition = 0
    }
    const fromPicks = ui.page === 'discover' && ui.list === 'picks'
    if (fromPicks && key === 'inspectDiscovery') {
      const i = item(value)
      pop(esc(i.name), itemPreview(i, true), 'quickItem')
      return
    }
    if (inItems() || (fromPicks && modal.open && modal.classList.contains('quickItem'))) {
      if (inItems() && (key === 'compareOne' || key === 'clearOne')) {
        const i = safeItem()
        if (!i) return
        const selected = document.querySelector('.marketItem[aria-pressed=true]')
        const before = selected?.getBoundingClientRect().top
        if (key === 'clearOne') featuredItem = ''
        comparingItem = key === 'compareOne' && !comparingItem
        changeFeatured(key === 'clearOne' ? null : i)
        if (selected) anchorChoice(selected, before)
        const next = key === 'clearOne' ? selected : $('#itemStage .compareItem')
        next?.focus({ preventScroll: true })
        return
      }
      if (key === 'slideRow') return slideRow(value)
      if (key === 'seeType') return chooseShelf(value)
      if (key === 'inspectDiscovery') {
        const i = item(value)
        comparingItem = false
        featuredItem = i.id
        const previousTop = el.getBoundingClientRect().top
        changeFeatured(i)
        return anchorChoice(el, previousTop)
      }
      if (key === 'againOne') {
        const target = el.closest('.itemWindow')
        target.querySelector('.stage').outerHTML = itemScene(item(value), inItems() && comparingItem)
        const selected = inItems() && $('.marketItem[aria-pressed=true]')
        if (selected) anchorChoice(selected, selected.getBoundingClientRect().top)
        return
      }
      if (key === 'takeOne' || key === 'buyOne' || key === 'wearOne') {
        const i = item(value),
          look = { ...user.worn, [i.slot]: i.id }
        saveShelves()
        if (key === 'buyOne') return confirmBuy(look, [i])
        if (key === 'wearOne') return wear(look)
        close()
        rememberRoute()
        if (worn(i) || ui.draft[i.slot] === i.id) {
          ui.scene = slotScene[i.slot] || 'profile'
          page('look', i.slot)
          if (small()) $('.playPanel').scrollIntoView({ block: 'start' })
          return
        }
        return putOn(i, i.slot, true)
      }
      if (key === 'browse' || key === 'previous' || key === 'pinned') saveShelves()
    }
    if (key === 'browse' || key === 'home' || key === 'tab' || key === 'visit' || key === 'pinned') {
      selectedExtra = ''
      albumMemory = null
    }
    if (currentTab()) {
      if (ui.detail && key === 'step' && matchesGallery().length < 2) return
      if (key === 'albumBack') return galleryReturn()
      if (key === 'step') {
        const list = matchesGallery()
        if (list.length)
          return openCharacter(
            list[(list.findIndex((i) => i.id === ui.selected) + Number(value) + list.length) % list.length],
          )
      }
      if (key === 'galleryExtra' || key === 'galleryReplay' || key === 'galleryClear') {
        if (key === 'galleryExtra') selectedExtra = selectedExtra === value ? '' : value
        if (key === 'galleryClear') selectedExtra = ''
        const node = $('.featuredArt')
        const current = node.querySelector('.inlinePreview,.characterHero')
        current.outerHTML = galleryHero(leading(), suit(ui.selected))
        document
          .querySelectorAll('[data-act^="galleryExtra:"]')
          .forEach((button) =>
            button.setAttribute('aria-pressed', button.dataset.act === 'galleryExtra:' + selectedExtra),
          )
        if (small() && node.getBoundingClientRect().top < 0) node.scrollIntoView({ block: 'start' })
        if (small() && key === 'galleryExtra') fitFeature()
        return
      }
    }
    if (key === 'previous') return toPrevious()
    if (key === 'tab') {
      if (value === 'discover') return restartDiscover()
      trail = []
      ui.scene = slotScene[lastSlot] || 'profile'
      return page('look')
    }
    if (key === 'browse') {
      if (value === trail.at(-1)?.list) return toPrevious()
      rememberRoute()
      routeTo(value)
      return
    }
    if (key === 'clearMarket') {
      Object.assign(catalogue, { kind: 'all', filter: 'all', query: '' })
      return draw(true)
    }
    if (key === 'visit') return visit(item(value))
    if (key === 'equipPick') return wear(setLook(user.worn, suit(value)))
    if (key === 'finishPick') {
      const set = suit(value)
      return confirmBuy(setLook(user.worn, set), set.pieces)
    }
    if (key === 'previewSet') {
      rememberRoute()
      ui.selected = value
      return trySet()
    }
    if (key === 'pinned' && !currentTab() && item(value)?.slot === 'portrait') rememberRoute('pinned:' + value)
    if (['tryCharacter', 'trySet', 'piece'].includes(key) && ui.page === 'discover') rememberRoute()
    const i = item(value)
    switch (key) {
      case 'slot':
        return switchKey(value)
      case 'playGoal':
        return goalLanding(i)
      case 'wearGoal':
        return wear({ ...user.worn, portrait: i.id })
      case 'viewPublic':
        if (!parent.RushProfiles?.fromCollection(window)) return pop('Player profile','<p>Return to the lobby to view your profile.</p>')
        return
      case 'profile':
        return pop(
          esc(user.alias),
          profileScene(user.worn, false) +
            `<div class="walletRow">Rush Coins ${cash(user.balance)}</div>${btn('viewPublic', ico('eye')+' View as another player', 'secondary')}<div class="dialogActions">${btn('ref:account', 'Account', 'secondary')}${btn('tab:look', 'Edit look', 'primary')}</div>`,
        )
      case 'help':
        return pop(
          'How it works',
          '<p>Earn characters and titles in games. Try on any look for free, even if it’s locked.</p><p>Spend Rush Coins on individual items or buy only what’s missing from a set. Matching items need their character first. Once you own an item, equip it whenever you like.</p><p>Preview your look in each scene. Compare it with what you’re wearing, then equip it when you’re ready.</p>' +
            btn('close', 'Got it', 'primary'),
        )
      case 'finder':
        ui.finder = !ui.finder
        ui.query = ''
        draw()
        $('#q')?.focus()
        return
      case 'filters':
        resetFilters()
        return draw()
      case 'pinned':
        if (i.slot === 'title') return showGoal(i)
        resetFilters()
        return openCharacter(i)
      case 'character':
        return openCharacter(i)
      case 'goal':
        return showGoal(i)
      case 'track':
        await save({ action: 'track', item: user.track === value ? null : value })
        close()
        draw()
        return announce((user.track ? 'Tracking ' : 'Stopped tracking ') + i.name)
      case 'tryCharacter':
        return putOn(leading(), 'portrait', true)
      case 'wearCharacter':
        return wear({ ...user.worn, portrait: ui.selected })
      case 'wearSet':
        return wear(setLook(user.worn, suit(ui.selected)))
      case 'trySet':
        return trySet()
      case 'finish': {
        const c = suit(ui.selected)
        return confirmBuy(setLook(user.worn, c), c.pieces)
      }
      case 'piece':
        return putOn(i, i.slot, true)
      case 'choose':
        return putOn(i)
      case 'remove':
        return putOn(null, value)
      case 'scene':
        ui.scene = value
        return draw()
      case 'replay':
        $('#demonstration').innerHTML = scene()
        return
      case 'compare':
        ui.compare = !ui.compare
        return draw()
      case 'changes':
        return showChanges()
      case 'revert':
        pushLook()
        ui.draft[value] = user.worn[value] || null
        ui.focus = null
        ui.trial = null
        draw()
        return changed() ? showChanges() : close()
      case 'undo':
        if (ui.prior.length) Object.assign(ui, ui.prior.pop())
        else blankLook()
        ui.compare = false
        return draw()
      case 'discard':
        blankLook()
        close()
        return draw()
      case 'buy':
        return confirmBuy(ui.draft, missing())
      case 'equip':
        return wear(ui.draft)
    }
  }
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]')
    if (!el || el.disabled || busy) return
    const action = el.dataset.act
    const [key, value] = action.split(':')
    try {
      await act(key, value, el)
    } catch (error) {
      if (!['wearGoal', 'wearOne', 'wearCharacter', 'wearSet', 'equipPick', 'equip', 'track'].includes(key))
        throw error
      return writeFailure(key)
    }
    if (!e.detail && !modal.open && !el.isConnected && !$('#q') && document.activeElement === document.body) {
      const fallback = $('.stripWindow [aria-pressed=true]') || $('.subNav [aria-pressed=true]')
      const next = document.querySelector('[data-act="' + action + '"]') || fallback
      next?.focus({ preventScroll: true })
    }
  })
  modal.addEventListener('click', (e) => {
    if (e.target !== modal) return
    const r = modal.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
  })
  document.addEventListener('input', (e) => {
    if (e.target.id === 'q') {
      ui.query = e.target.value
      search()
    }
  })
  document.addEventListener('change', (e) => {
    const k = e.target.dataset.key
    if (!k) return
    ui[k] = e.target.value
    if (k === 'scene' && inPhoneLook()) {
      return phoneSceneChange(ui.scene)
    }
    if (k === 'kind') {
      ui.filter = 'all'
      ui.focus = null
    }
    if (k === 'sort' || k === 'group') ui.detail = false
    draw()
    search()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.open) {
      e.preventDefault()
      goBack()
    }
  })
  matchMedia('(max-width:760px)').addEventListener('change', () => draw())

  // Leave header, navigation, scroll anchors and hit targets in place.
  // Respond to intent once. Rendering a search result or changing the viewport stays quiet.
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const pending = new Set()
  const ease = 'cubic-bezier(.18,.76,.25,1)'
  const spring = 'cubic-bezier(.17,.85,.26,1.2)'
  function play(target, frames, duration = 180, easing = ease) {
    const node = typeof target === 'string' ? document.querySelector(target) : target
    if (!node || !node.animate || reduced.matches) return
    const animation = node.animate(frames, { duration, easing })
    pending.add(animation)
    const release = () => pending.delete(animation)
    animation.onfinish = animation.oncancel = release
  }
  reduced.addEventListener('change', () => {
    if (reduced.matches) for (const a of pending) a.cancel()
  })
  function fade(target) {
    play(target, [{ opacity: 0.62 }, { opacity: 1 }], 155)
  }
  function popIn(target) {
    play(
      target,
      [
        { scale: '.86', opacity: 0.55 },
        { scale: '1', opacity: 1 },
      ],
      225,
      spring,
    )
  }
  function profile(slot, scope = '#demonstration') {
    const part = { portrait: 'Avatar', frame: 'Avatar', plate: 'Name', colour: 'Name', title: 'Title' }[slot]
    if (part)
      popIn(scope + ' .preview' + part + ' > :first-child, ' + scope + ' .preview' + part + ':not(:has(*))')
    else if (slot === 'banner') fade(scope + ' .liveProfile')
  }
  function section() {
    if (ui.page === 'champions') return 'champions'
    return ui.page === 'look' ? 'look' : ui.list === 'characters' && ui.detail ? 'spotlight' : ui.list
  }
  async function act(key, value, el) {
    const before = section(),
      previous = ui.slot
    const back = key === 'previous' || key === 'albumBack' || key === 'backGallery'
    const opening = modal.open,
      wasComplete = opening && modal.classList.contains('endCard')
    await route(key, value, el)
    if (opening && wasComplete && !modal.open && section() === 'picks') {
      const spotlight = document.querySelector('.spotlightBox')
      if (spotlight?.getBoundingClientRect().top < 0) spotlight.scrollIntoView({ block: 'center' })
      spotlight?.querySelector('.subLink')?.focus({ preventScroll: true })
    }
    if (reduced.matches) return
    if (modal.open) {
      if (key === 'include' || key === 'selectAll') {
        if (key === 'include') popIn(modal.querySelector('[data-act="include:' + value + '"] .selectedBox'))
        fade(modal.querySelector('.payHero'))
      }
      return
    }
    const after = section()
    if (before !== after) {
      const travel = back ? -7 : 7
      // Avoid transforming the panel itself. It owns mobile sticky children.
      const target = {
        picks: '.forPair',
        characters: '.albumGrid',
        items: '#catalogueResults',
        look: '.switchKeys',
      }[after]
      if (target)
        play(
          target,
          [
            { translate: travel + 'px 0', opacity: 0.76 },
            { translate: '0 0', opacity: 1 },
          ],
          185,
        )
      if (key === 'tab') popIn('.subNav [aria-pressed=true]')
    }
    if (after === 'look') {
      if (previous !== ui.slot) fade('.quickEditor .shelfScroll')
      if (
        [
          'choose',
          'remove',
          'undo',
          'discard',
          'compare',
          'scene',
          'tryCharacter',
          'trySet',
          'previewSet',
          'takeOne',
        ].includes(key)
      ) {
        if (key === 'choose' || key === 'remove') {
          profile(ui.slot)
          popIn('.quickEditor .goodsTile[aria-pressed=true] .pickMark')
          popIn('.quickKey[aria-pressed=true] .chipArt')
        } else fade('#demonstration .liveProfile, #demonstration .compactScene')
      }
    }
    if (after === 'items' && ['inspectDiscovery', 'compareOne', 'clearOne'].includes(key)) {
      fade('#itemStage .itemWindow .liveProfile')
      popIn('#itemStage .viewFlag')
      if (key === 'inspectDiscovery') popIn('.liveGoods [aria-pressed=true] .pickMark')
    }
    if (['wearOne', 'equip', 'wearSet', 'wearCharacter', 'equipPick', 'wearGoal'].includes(key)) {
      popIn('.profileButton .heroStrip .face')
      popIn('.fittingRoom .equippedMark')
    }
    if (key === 'track') popIn('[data-act="track:' + value + '"] .ic')
    if (opening && wasComplete && after === 'picks') popIn('.spotlightBox .equippedMark')
  }
  function openCharacter(i) {
    const prior = ui.detail ? ui.selected : null
    const result = showCharacter(i)
    if (prior !== i.id) {
      const list = albumMemory?.ids || []
      const from = list.indexOf(prior),
        to = list.indexOf(i.id)
      const dir = from < 0 ? 0 : (to - from + list.length) % list.length <= list.length / 2 ? 1 : -1
      play(
        '.characterHero .heroArt',
        [
          { opacity: 0.56, translate: dir * 13 + 'px 4px', scale: '.97' },
          { opacity: 1, translate: '0 0', scale: '1' },
        ],
        225,
      )
    }
    return result
  }
  // Default to the player's identity. A first visit starts with a free goal.

  window.addEventListener('trivia-rush:award-update', ({ detail }) => {
    if (busy || stale) return
    if (Object.hasOwn(detail, 'track')) {
      user.track = item(detail.track)?.id || null
      draw()
    }
    const title = item(detail.title)
    if (title?.slot === 'title' && own(title)) putOn(title, 'title', true)
  })
  const entry = location.hash.slice(1)
  const previewTitle = item(host.context(window).awardTitle)
  if (previewTitle?.slot === 'title' && own(previewTitle)) {
    putOn(previewTitle, 'title', true)
  } else if (arena && (entry === 'champions' || entry === 'characters' || (entry === 'look' && champions.some(i => !own(i))))) {
    page('champions')
  } else if (['characters', 'items', 'shop'].includes(entry)) {
    ui.page = 'discover'
    ui.list = 'picks'
    rememberRoute()
    routeTo(entry === 'characters' ? 'characters' : 'items')
  } else if (!user.owned.length && entry !== 'style') restartDiscover()
  else draw(true)
  // Solo links are scoped to this opening and resolved against a fresh collection.
  const target = host.context(window).championTarget
  if (arena && target) {
    const portrait = [...champions, ...variants].find(p => p.id === target)
    const base = portrait && champions.find(p => p.category === portrait.category)
    if (base) {
      arena.select(portrait.id)
      document.querySelector('[data-boss="' + base.category + '"]')?.scrollIntoView({ block: 'center' })
      // A locked portrait stays on its card with the XP requirement and mastery link.
      arena.challenge(base.id)
      return
    }
  }
  const earned =
    people.find((i) => fresh(i) && own(i) && i.id === user.track) || people.find((i) => fresh(i) && own(i))
  if (earned) celebrateEarned(earned)
})()
