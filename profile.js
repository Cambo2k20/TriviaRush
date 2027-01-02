;(() => {
  'use strict'
  const { item, face, plate, setup, ico, esc, num } = window.CollectionArt
  const api = parent.RushProfiles
  const $ = (s) => document.querySelector(s)
  const art = (key, cl = 'art') => `<img class="${cl}" alt="" src="icons/${key}.svg">`
  const nav = (k) => art('navigation/' + k, 'navIcon')
  const b = (act, inner, cl = '', attr = '') =>
    `<button type="button" data-act="${act}" class="${cl}" ${attr}>${inner}</button>`
  const iconBtn = (act, icon, label, cl = 'square') =>
    b(act, ico(icon), cl, `aria-label="${label}" title="${label}"`)
  const editIcon =
    '<svg class="ic" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="2" stroke-linejoin="round"><path d="M4 16 16 4a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3L8 20l-5 1ZM14 6l4 4"/></svg>'
  const subjects = {
    nature_animals: 'paw',
    science: 'flask',
    geography: 'globe',
    history: 'landmark',
    gaming: 'gamepad',
    technology: 'cpu',
    sport: 'trophy',
    food_drink: 'utensils',
    entertainment: 'film',
    art_literature: 'palette_book',
    mythology: 'thunderbolt',
    game_of_thrones: 'dragon',
    marvel_cinematic_universe: 'shield',
    harry_potter: 'wand',
    star_wars: 'sabres',
    family_guy: 'retro_tv',
  }
  const modes = {
    rush: 'Party Rush',
    solo: 'Solo',
    duels: 'Duels',
    climb: 'The Climb',
    estimate: 'Give or Take',
    trivia: 'Daily Trivia',
  }
  const modeIcon = (k) => (['solo', 'duels'].includes(k) ? nav(k) : art('modes/' + k))
  const catName = (k) => item(k + '_3').group
  const catIcon = (k) => art('categories/' + subjects[k])
  const level = (k) =>
    `<span class="masteryBadge">${art('mastery/level-' + k.level)}${catIcon(k.category)}</span>`
  const mottos = [
    'Every question is a new adventure.',
    'One more round?',
    'Cool under pressure.',
    'Never count me out.',
    'Here for the fun of it.',
    'Trust the first guess.',
    'Always chasing a perfect round.',
    '',
  ]
  const tabs = { overview: 'Overview', career: 'Career', awards: 'Awards', rivalry: 'Rivalry' }
  const originNames = {
    home: 'Back',
    account: 'Account',
    solo: 'Solo rankings',
    duels: 'Duel rankings',
    friends: 'Friends',
    party: 'Party lobby',
    collection: 'My Look',
    results: 'Results',
  }
  const access = { all: 'Everyone signed in', friends: 'Friends only', private: 'Only me' }
  let P,
    session,
    owner,
    me,
    other,
    draft,
    overlay = '',
    tab = 'overview',
    quick = false,
    busy = false,
    restore
  const closeProfile = () => api?.action(window, 'close')
  function avatar(p, cl = '') {
    setup({ alias: p.n, owned: [], counts: {}, xp: {} })
    return face(item(p.look.portrait), item(p.look.frame), cl)
  }
  function sky(p) {
    return item(p.look.banner)?.collection || item(p.look.banner)?.id || 'midnight'
  }
  const alias = (p) => plate(p.look, p.n)
  const titleText = (p) => item(p.title)?.name || ''
  const profileTitle = (p) =>
    item(p.title)
      ? `<span class="worn">${item(p.title)?.mastery ? level(item(p.title)) : art('achievements/' + p.title)}${titleText(p)}</span>`
      : ''
  const motto = (p) => (mottos[p.motto] ? `<p class="motto">“${mottos[p.motto]}”</p>` : '')
  const lettering = (p) =>
    `<div class="letters"><span class="minor">#${p.number} <i></i> Level ${p.lv}</span>${alias(p)}${profileTitle(p)}${motto(p)}</div>`
  const smallID = (p, sub = titleText(p)) =>
    `<span class="smallID">${avatar(p)}<span>${alias(p)}${sub ? `<small>${sub}</small>` : ''}</span></span>`
  const asButton = () => b('view-as', ico('eye') + 'View as', 'soft')
  const editButton = () => b('edit', editIcon + 'Edit profile', 'gold')
  const row = (left, right = '', cl = '') => `<div class="row ${cl}">${left}${right}</div>`
  const label = (txt, k = '') => `<h3>${k ? ico(k) : ''}${txt}</h3>`
  const link = (act, s) => b(act, s + ico('next'), 'link')
  const pct = (p) => {
    const games = p.duels[0] + p.duels[1] + p.duels[2]
    return games >= 5 ? Math.round((1000 * p.duels[0]) / games) / 10 + '%' : 'Provisional'
  }
  const stats = (a, cl = '') =>
    `<div class="stats ${cl}" style="--n:${a.length}">${a.map(([value, key]) => `<div><strong>${value}</strong><small>${key}</small></div>`).join('')}</div>`
  const signatureList = (p) => ({
    solo: [num(p.solo[0]), 'Solo high score', 'solo'],
    streak: [p.solo[2], 'Best Solo streak', 'solo'],
    wins: [p.duels[0], 'Duel wins', 'duels'],
    party: [p.party[0], 'Party Rush wins', 'rush'],
    accuracy: [p.solo[1] + '%', 'Solo accuracy', 'solo'],
  })
  function trophy(id, cl = '', act = 'award:' + id) {
    const t = item(id)
    return b(
      act,
      `<span class="trophyArt" style="--mask:url('icons/achievements/${id}.svg')">${art('achievements/' + id)}</span><span>${t.name}</span>`,
      'trophy ' + cl,
      `title="${esc(t.name)}" aria-label="${esc(t.name)}"`,
    )
  }
  function favourites(p = P) {
    const arr = []
    if (p.category)
      arr.push([catIcon(p.category), 'Favourite category', catName(p.category), 'favourite:category'])
    if (p.mode) arr.push([modeIcon(p.mode), 'Favourite mode', modes[p.mode], 'favourite:mode'])
    if (p.badge) arr.push([level(item(p.badge)), 'Mastery badge', item(p.badge).name, 'badge:' + p.badge])
    if (!arr.length) return ''
    return `<div class="picks">${arr.map(([ic, l, v, a]) => b(a, ic + `<span><small>${l}</small><strong>${v}</strong></span>` + ico('next'), 'pick')).join('')}</div>`
  }
  const tabbar = () =>
    `<nav class="tabs" aria-label="Profile sections">${Object.keys(tabs)
      .map((k) => b('tab:' + k, tabs[k], '', `aria-pressed="${tab === k}"`))
      .join('')}</nav>`
  const hero = (cl = '') =>
    `<div class="banner ${cl}" data-sky="${sky(P)}"><div class="bio">${avatar(P)}${lettering(P)}</div><div class="actions">${actions()}</div></div>`
  const compact = () =>
    `<div class="compact" data-sky="${sky(P)}">${smallID(P)}<div class="actions">${actions()}</div></div>`
  function locked(heading, note) {
    return `<div class="empty locked">${ico('lock')}<h2>${heading}</h2><p>${note}</p></div>`
  }
  function career() {
    if (!P.solo) return locked('Career is private', 'Detailed stats are hidden from this view.')
    const p = P,
      [s, acc, st, g] = p.solo,
      [w, l, d, score] = p.duels,
      [wins, games, best, streak] = p.party
    const groups = [
      [
        'solo',
        'Solo',
        [
          [num(s), 'High score'],
          [acc + '%', 'Accuracy'],
          [st, 'Best streak'],
          [g, 'Games'],
        ],
      ],
      [
        'duels',
        'Duels',
        [
          [w, 'Wins'],
          [pct(p), 'Win rate'],
          [num(score), 'Total score'],
          [w + l + d, 'Duels'],
        ],
      ],
      [
        'rush',
        'Party Rush',
        [
          [wins, 'Wins'],
          [num(best), 'Best score'],
          [streak, 'Best streak'],
          [games, 'Matches'],
        ],
      ],
    ]
    return `<div class="career box">${row(label('Career stats'), '<span class="muted">All time</span>')}${groups.map(([ic, t, a]) => `<section class="modeStats"><h3>${modeIcon(ic)}${t}</h3>${+a.at(-1)[0] ? stats(a) : '<small>No games played yet.</small>'}</section>`).join('')}</div>`
  }
  const field = (key, label, options, val) =>
    `<label class="field">${label}<select data-key="${key}">${Object.entries(options)
      .map(([k, v]) => `<option value="${k}" ${val == k ? 'selected' : ''}>${esc(v)}</option>`)
      .join('')}</select></label>`

  const requestText = () =>
    ({ incoming: 'Accept request', outgoing: 'Request sent', friends: 'Friends' })[P.relationship] ||
    ico('plus') + 'Add friend'
  const social = (cl) => b('social', requestText(), cl)
  const challenge = (p) =>
    session.lobby && owner ? '' : b('challenge:' + p.number, nav('duels') + 'Challenge', 'gold')
  function actions() {
    if (P.view) return session.preview ? b('close', 'Back to My Look', 'soft') : b('exit', 'Done', 'soft')
    if (owner) return asButton() + editButton()
    return social('soft') + challenge(P) + b('options', '•••', 'dots', 'aria-label="Player options"')
  }
  function header() {
    if (P.view || session.lobby) return ''
    const control = (key, txt, act = key) => b(act, nav(key), 'iconBtn', `aria-label="${txt}" title="${txt}"`)
    const h = session.header
    const modes = [
      ['dailies', 'Dailies'],
      ['solo', 'Solo'],
      ['party', 'Party'],
      ['duels', 'Duels'],
    ]
    return `<header class="topBand">
   ${row(b('home', '<img class="art" alt="" src="icons/trivia-rush-header-logo.png"><span>TRIVIA <em>RUSH</em></span>', 'brand'), `<nav class="utilities">${control('shop', 'Collection', 'collection')}${control('alerts', 'Notifications')}${control('rankings', 'Rankings')}${control('account', 'Account')}${control('sound', 'Sound')}${control('leda', 'Leda')}</nav>`)}
   <div class="lower"><nav class="modebar">${modes.map(([i, t]) => b(i, nav(i) + t)).join('')}</nav>
   <div class="playerbar">${b('mine', `<span class="strip" data-sky="${sky(me)}">${smallID(me)}</span><span class="xp">${esc(h.level)}<small>${esc(h.xp)}</small><i style="--progress:${Math.min(100, Number(h.percent) || 0)}%"></i></span>`, 'myProfile', 'aria-label="My profile"')}${b('wallet', '<span class="rush-coin-mark">ϟ</span> ' + esc(h.balance), 'wallet', 'aria-label="My Rush Coins"')}</div></div></header>`
  }
  const dock = () =>
    P.view || session.lobby
      ? ''
      : `<nav class="dock">${[
          ['home', 'Home'],
          ['rankings', 'Rankings'],
          ['shop', 'Collection'],
          ['alerts', 'Alerts'],
          ['account', 'Account'],
        ]
          .map(([i, l]) => b(i === 'shop' ? 'collection' : i, nav(i) + l))
          .join('')}</nav>`
  function featured() {
    const more = owner
      ? link('pins', 'Choose featured')
      : !quick && P.allAwards
        ? link('tab:awards', 'All awards')
        : ''
    const gallery = P.featured.length
      ? `<div class="trophies">${P.featured.map((id) => trophy(id)).join('')}</div>`
      : `<div class="empty">${ico('trophy')}<strong>${owner ? 'Choose up to three earned achievements' : 'No featured achievements yet'}</strong></div>`
    return `<section class="box medals">${row(label('Featured achievements'), more)}${gallery}</section>`
  }
  const signatures = {
    solo: ['Solo high score', 'solo'],
    streak: ['Best Solo streak', 'solo'],
    accuracy: ['Solo accuracy', 'solo'],
    wins: ['Duel wins', 'duels'],
    party: ['Party Rush wins', 'rush'],
  }
  function signature() {
    if (!P.signature)
      return owner
        ? b(
            'edit',
            `<span><small>Signature stat</small><strong>Choose a stat</strong></span>${ico('plus')}`,
            'pick addStat',
          )
        : ''
    const [key, mode] = signatures[P.signature]
    return `<div class="signature"><div><span class="kicker">Signature stat</span><strong>${num(P.value)}${P.signature === 'accuracy' ? '%' : ''}</strong><small>${key}</small></div>${modeIcon(mode)}</div>`
  }
  function overview() {
    return `<div class="bOver ${!owner && !P.signature ? 'noStat' : ''}">${featured()}${signature()}${favourites()}</div>`
  }
  const awardsPage = window.createProfileAwards({
    api, b, art, ico, level, catIcon, row, label, item, esc, num,
    profile: () => P,
    active: () => owner && !quick && tab === 'awards',
    canTry: () => !session.inGameResult,
    tryTitle: (id, path) => api.tryTitle(window, id, path),
    savePins: async featured => {
      busy = true
      try {
        await read({ settings: { ...settings(), featured }, revision: P.revision })
      } catch (error) {
        if (error.message === 'PT409') modal('conflict')
        else throw error
      } finally {
        busy = false
      }
    },
  })
  function awards() {
    if (owner) return '<div id="myAwards"></div>'
    const mastery = P.badges.map(item).filter(Boolean)
    return `<div class="box awards">${row(label(P.allAwards ? 'Earned awards' : 'On display'), owner ? b('pins', 'Choose featured', 'link') : '')}
    ${P.allAwards ? '' : '<p>Only the featured awards are visible to you.</p>'}
    <div class="gallery">${
      Object.keys(P.medals)
        .map((k) => trophy(k, P.featured.includes(k) ? 'pinned' : ''))
        .join('') || '<p>No awards to display yet.</p>'
    }</div>
    ${mastery.length ? label('Category mastery') + `<div class="gallery">${mastery.map((t) => b('badge:' + t.id, level(t) + `<strong>${t.name}</strong><small>${t.group} · Lv ${t.level}</small>`, 'badgeTile')).join('')}</div>` : ''}</div>`
  }
  function battle() {
    const [a, z] = other.record
    const side = (p, tag) =>
      `<div class="side" data-sky="${sky(p)}">${avatar(p)}<div class="versusName">${alias(p)}${profileTitle(p)}<small>${tag} · Lv ${p.lv}</small></div></div>`
    return `<div class="battle">${side(me, 'You')}<div class="versus"><i>VS</i><div class="score">${a}<span>–</span>${z}</div><small>Duel wins</small></div>${side(other, '#' + other.number)}</div>`
  }
  function rivalry() {
    if (P.view)
      return locked('Just between two players', 'Other players see only the duels they played with you.')
    if (!other)
      return `<div class="box empty">${ico('users')}<h2>No duels ${owner ? '' : 'together '}yet</h2><p>Finish a duel to see your head-to-head record here.</p>${owner && !session.lobby ? b('duels', 'Go to Duels', 'gold') : challenge(P)}</div>`
    const [won, lost, draws] = other.record
    const total = won + lost + draws
    const selector = owner
      ? field(
          'opponent',
          'Compare with',
          Object.fromEntries(P.rivals.map((p) => [p.number, p.n + ' · #' + p.number])),
          other.number,
        )
      : label('Head to head')
    const matches = other.recent
      .map(([kind, a, z, outcome]) =>
        row(
          `<span class="${outcome === 'win' ? 'won' : outcome === 'draw' ? 'draw' : 'lost'}">${outcome === 'win' ? 'W' : outcome === 'draw' ? 'D' : 'L'}</span><span>${kind === 'live' ? 'Live duel' : 'Take turns'}${outcome === 'forfeit' ? ' · Forfeit' : ''}</span>`,
          `<strong>${num(a)} <i>–</i> ${num(z)}</strong>`,
          'gameRow',
        ),
      )
      .join('')
    return `<div class="rivalBox box">${row(selector, challenge(other), 'rivalHead')}${battle()}
   <div class="versusDetails"><section class="box matches">${label('Recent duels')}${matches}<small>Scores shown with yours first</small></section><section class="box">${label('Duel record')}${stats(
     [
       [total, 'Played'],
       [won, 'You won'],
       [lost, 'They won'],
       [draws, 'Draws'],
     ],
   )}<div class="bar"><i style="width:${(100 * won) / total}%"></i></div></section></div></div>`
  }
  function quickCard() {
    const k = session.origin,
      c = session.contextual
    const [wins, losses, draws] = other?.record || [0, 0, 0]
    const values = {
      solo: c && [
        [num(c.score), 'High score'],
        [c.accuracy != null ? Number(c.accuracy) + '%' : '—', 'Accuracy'],
        [c.streak ?? '—', 'Best streak'],
      ],
      duels: c && [
        [num(c.wins), 'Wins'],
        [c.rate != null ? Number(c.rate) + '%' : '—', 'Win rate'],
        [num(c.score), 'Total score'],
      ],
      party: [...(P.party ? [[P.party[0], 'Party wins']] : []), [modes[P.mode] || '—', 'Favourite mode']],
      friends: [
        [wins, 'Your wins'],
        [losses, 'Their wins'],
        [wins + losses + draws, 'Duels'],
      ],
    }[k]
    return `<div class="veil"><div class="surface quick"><div class="quickWrap">
     ${row(label(session.preview ? 'Public preview' : originNames[k]), iconBtn('close', 'x', 'Close player card'), 'cardHeading')}
     <div class="banner miniBio" data-sky="${sky(P)}"><div class="bio">${avatar(P)}${lettering(P)}</div></div>${featured()}
     ${values ? `<section class="context">${label(k === 'friends' ? 'Head to head' : originNames[k])}${stats(values)}</section>` : signature()}
     <div class="quickActions">${b('expand', ico('portrait') + 'View full profile', 'soft')}${session.preview ? b('close', 'My Look', 'gold') : challenge(P)}</div>
     ${session.preview ? '' : social('link socialLink')}</div></div></div>`
  }
  function profile() {
    const back = session.quick ? 'Player card' : originNames[session.origin]
    const preview = P.view
      ? `<div class="viewer">${ico('eye')} Viewing as ${P.view === 'friend' ? 'a friend' : 'a visitor'} ${session.preview ? '' : b('view-as', 'Switch', 'link') + b('exit', 'Exit', 'soft')}</div>`
      : ''
    const title = row(
      `<h1>${owner ? 'My profile' : 'Player profile'}</h1>`,
      b('back', ico('back') + back, 'back'),
      'pageTitle',
    )
    return (
      header() +
      `<div class="profileBody ${tab === 'overview' ? 'overview' : 'detail'}">${title}${preview}${tab === 'overview' ? hero() : compact()}${tabbar()}${{ overview, career, awards, rivalry }[tab]()}</div>` +
      dock()
    )
  }

  const choices = (items, none = 'None') => ({ '': none, ...items })
  function settings() {
    const { motto, category, mode, badge, featured, signature } = P
    return { motto, category, mode, badge, featured: [...featured], signature, ...P.privacy }
  }
  function sheet(key) {
    const [name, id] = key.split(':')
    const next = (txt, act = 'dismiss') => b(act, txt, 'gold wideButton')
    const person = smallID(P)
    if (name === 'award') {
      const t = item(id),
        [date, rate] = P.medals[id]
      return [
        'Achievement',
        `<div class="awardInfo">${art('achievements/' + id)}<span class="kicker">${t.group}</span><h2>${t.name}</h2><p>${esc(t.goal)}</p></div>
       ${row('<small>Earned</small>', '<strong>' + esc(date) + '</strong>', 'fact')}
       ${row('<small>Players who earned it</small>', '<strong>' + num(rate) + '%</strong>', 'fact')}
       ${owner ? next('View in Awards', 'inspect:' + id) + b('pins', 'Choose featured achievements', 'link') : next('Done')}`,
      ]
    }
    if (name === 'badge') {
      const t = item(id)
      return [
        'Mastery badge',
        `<div class="awardInfo">${level(t)}<span class="kicker">${t.group} · Level ${t.level}</span><h2>${t.name}</h2><p>${esc(t.goal)}</p></div>` +
          (owner ? next('View in Awards', 'inspect:' + id) : next('Done')),
      ]
    }
    if (name === 'favourite') {
      const mode = id === 'mode'
      return [
        mode ? 'Favourite mode' : 'Favourite category',
        `<div class="awardInfo">${mode ? modeIcon(P.mode) : catIcon(P.category)}<h2>${mode ? modes[P.mode] : catName(P.category)}</h2><p>Chosen by ${esc(P.n)}</p></div>` +
          (owner ? next('Edit profile', 'edit') : next('Done')),
      ]
    }
    if (name === 'view-as')
      return [
        'View as another player',
        `<p>See which stats and awards other players can view.</p>` +
          b('view:visitor', ico('portrait') + 'Signed-in visitor' + ico('next'), 'option') +
          b('view:friend', ico('users') + 'Friend' + ico('next'), 'option') +
          next('Back to my profile', 'exit'),
      ]
    if (name === 'edit') {
      const cats = Object.fromEntries(Object.keys(subjects).map((k) => [k, catName(k)]))
      const badges = Object.fromEntries(
        P.badges
          .map(item)
          .filter(Boolean)
          .map((i) => [i.id, i.name + ' · ' + i.group]),
      )
      const highlights = Object.fromEntries(
        Object.entries(signatureList(P)).map(([k, [v, label]]) => [k, label + ' · ' + v]),
      )
      return [
        'Edit profile',
        `<div class="snap" data-sky="${sky(P)}">${person}${motto(draft)}</div><div class="editGrid">` +
          field(
            'motto',
            'Motto',
            mottos.map((m) => m || 'No motto'),
            draft.motto,
          ) +
          field('category', 'Favourite category', choices(cats), draft.category) +
          field('mode', 'Favourite mode', choices(modes), draft.mode) +
          field('badge', 'Mastery badge', choices(badges), draft.badge) +
          field('signature', 'Signature stat', choices(highlights), draft.signature) +
          '</div>' +
          b(
            'pins:edit',
            'Featured achievements' +
              `<span class="miniBadges">${draft.featured.map((k) => art('achievements/' + k)).join('')}</span>` +
              ico('next'),
            'option',
          ) +
          b('privacy', ico('lock') + 'Profile privacy' + ico('next'), 'option') +
          (session.lobby ? '' : b('look', nav('shop') + 'Edit look in Collection' + ico('next'), 'option')) +
          '<p class="fine">Signed-in players can see the picks above and your featured achievements.</p>' +
          next('Save profile', 'save'),
      ]
    }
    if (name === 'look')
      return [
        'Open Collection?',
        `<p>Your equipped character, title, banner and frame come from My Look. Save your edits before leaving this screen.</p>` +
          next('Save and open Collection', 'save:collection') +
          b('return-edit', 'Keep editing', 'soft wideButton'),
      ]
    if (name === 'pins') {
      const earned = Object.keys(P.medals)
      return [
        'Featured achievements',
        earned.length
          ? `<p>Choose up to three. Tap a selected achievement to remove it.</p>${row('<strong>' + draft.featured.length + ' / 3 selected</strong>', b('clear', 'Clear', 'link'))}<div class="gallery pins">${earned.map((k) => trophy(k, draft.featured.includes(k) ? 'chosen' : '', 'toggle:' + k)).join('')}</div>` +
            next(id === 'edit' ? 'Done' : 'Save selection', id === 'edit' ? 'return-edit' : 'save')
          : '<p>Earn your first achievement to feature it here.</p>' + next('Done'),
      ]
    }
    if (name === 'privacy')
      return [
        'Profile privacy',
        '<p>These settings control the extra details on your profile. Rankings and your selected highlights stay visible.</p>' +
          field('career', 'Detailed career stats', access, draft.career) +
          field('awards', 'All earned awards', access, draft.awards) +
          '<p>Only the two players involved can see their rivalry. Your coins, inventory and XP breakdown stay private.</p>' +
          next('Done', 'return-edit'),
      ]
    if (name === 'social') {
      if (P.relationship === 'friends') return ['Friends', person + '<p>You are friends.</p>' + next('Done')]
      if (P.relationship === 'outgoing')
        return ['Friend request', person + '<p>Your request is pending.</p>' + next('Done')]
      return [
        'Friend request',
        person + next(P.relationship === 'incoming' ? 'Accept request' : 'Send request', 'friend'),
      ]
    }
    if (name === 'options')
      return [
        'Player options',
        person +
          '<p>Blocking removes your friendship and cancels pending challenges. It hides your profiles from each other and stops direct challenges. Public rankings stay visible. You can unblock them in Account.</p>' +
          b('block', 'Block ' + esc(P.n), 'soft wideButton'),
      ]
    if (name === 'challenge') {
      const opponent = P.rivals.find((p) => p.number === Number(id)) || P
      return [
        'Challenge ' + esc(opponent.n),
        smallID(opponent) +
          '<p>Choose a format to set up your duel.</p>' +
          b('live:' + id, nav('duels') + 'Live duel' + ico('next'), 'option') +
          b('turn_based:' + id, ico('clock') + 'Take turns' + ico('next'), 'option'),
      ]
    }
    if (name === 'conflict')
      return [
        'Profile updated elsewhere',
        '<p>Reload the latest profile before editing again.</p>' + next('Reload profile', 'reload'),
      ]
    return ['Profile unavailable', '<p>Please try again shortly.</p>' + next('Close profile', 'close')]
  }
  const dialog = $('#sheet')
  function modal(key) {
    const scroll = key === overlay ? dialog.scrollTop : 0
    if (!overlay) restore = document.activeElement
    overlay = key
    if (!key) {
      dialog.close()
      dialog.innerHTML = ''
      if (restore?.isConnected) restore.focus({ preventScroll: true })
      return
    }
    const [title, inner] = sheet(key)
    dialog.innerHTML =
      row(`<h2 id="dialogTitle">${title}</h2>`, iconBtn('dismiss', 'x', 'Close'), 'sheetHeading') +
      `<div class="sheetBody">${inner}<p role="alert" class="warn"></p></div>`
    dialog.setAttribute('aria-labelledby', 'dialogTitle')
    if (!dialog.open) dialog.showModal()
    else dialog.querySelector('button').focus({ preventScroll: true })
    dialog.scrollTop = scroll
  }
  function warn(message) {
    if (!overlay) return modal('unavailable')
    const notice = $('.sheetBody [role=alert]')
    notice.textContent = message
    notice.scrollIntoView({ block: 'nearest' })
  }
  function paint() {
    const currentAction = document.activeElement?.dataset.act
    if (overlay) modal('')
    document.documentElement.classList.toggle('floating', quick)
    $('#screen').innerHTML = quick ? quickCard() : profile()
    if (currentAction?.startsWith('tab:'))
      document.querySelector('.tabs [aria-pressed=true]')?.focus({ preventScroll: true })
    else document.querySelector('.cardHeading button,.pageTitle button')?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
    awardsPage.mount()
  }
  async function read(args = {}) {
    const first = !session
    session = await api.request(window, args)
    P = session.data
    owner = P.self && !P.view
    me = P.viewer || P
    other = P.rivals[0]
    if (first) quick = session.quick
    if (first && owner && session.awards) {
      tab = 'awards'
      awardsPage.start(session.awards)
    }
    if (!owner || (!first && !args.settings)) awardsPage.clear()
    paint()
  }
  function dismiss() {
    if (['pins:edit', 'privacy', 'look'].includes(overlay)) return modal('edit')
    if (overlay === 'unavailable' && !P) return closeProfile()
    modal('')
  }
  async function act(raw) {
    const [key, v] = raw.split(':')
    if (busy) return
    if (key === 'aw' && owner && tab === 'awards') return awardsPage.act(raw.slice(3))
    if (key === 'close' || (key === 'back' && (quick || !session.quick))) return closeProfile()
    if (key === 'back' || key === 'expand') {
      quick = key === 'back'
      tab = 'overview'
      return paint()
    }
    if (key === 'tab') {
      tab = v
      if (v === 'awards') awardsPage.home()
      return paint()
    }
    if (key === 'dismiss') return dismiss()
    if (key === 'return-edit') return modal('edit')
    if (key === 'edit' || key === 'pins') {
      if (!owner) return
      if (!v) draft = settings()
      return modal(raw)
    }
    if (key === 'clear') {
      draft.featured = []
      return modal(overlay)
    }
    if (owner && key === 'inspect') {
      tab = 'awards'
      awardsPage.start({ id: v })
      return paint()
    }
    if (key === 'toggle') {
      const index = draft.featured.indexOf(v)
      if (index >= 0) draft.featured.splice(index, 1)
      else if (draft.featured.length >= 3) return warn('Remove a selected achievement first.')
      else draft.featured.push(v)
      const scroll = dialog.scrollTop
      modal(overlay)
      dialog.querySelector(`[data-act="toggle:${v}"]`)?.focus({ preventScroll: true })
      dialog.scrollTop = scroll
      return
    }
    if (
      ['award', 'badge', 'favourite', 'social', 'options', 'privacy', 'look', 'view-as'].includes(key) ||
      (key === 'challenge' && !session.lobby)
    )
      return modal(raw)
    busy = true
    document.body.setAttribute('aria-busy', 'true')
    try {
      if (key === 'save') {
        await read({ settings: draft, revision: P.revision })
        if (v === 'collection') await api.action(window, 'collection')
      } else if (key === 'view' || key === 'exit' || key === 'reload') await read({ view: v || '' })
      else if (key === 'mine' && owner) {
        tab = 'overview'
        paint()
      } else {
        await api.action(window, key, v ? Number(v) : P.number)
        if (key === 'friend') await read()
      }
    } catch (error) {
      if (error.message === 'PT409') modal('conflict')
      else warn('Couldn’t confirm the change. Check your connection and try again.')
    } finally {
      document.body.removeAttribute('aria-busy')
      busy = false
    }
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-act]')
    if (button) void act(button.dataset.act)
    else if (event.target.matches('.veil')) void act('close')
    else if (event.target === dialog && !busy) {
      const rect = dialog.getBoundingClientRect()
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        dismiss()
    }
  })
  document.addEventListener('change', (event) => {
    const key = event.target.dataset.key
    const value = event.target.value
    if (key === 'opponent') {
      other = P.rivals.find((p) => p.number === Number(value))
      paint()
      $('[data-key="opponent"]').focus({ preventScroll: true })
    } else if (key && draft && !busy) {
      draft[key] = key === 'motto' ? Number(value) : value
      if (key === 'motto') {
        modal(overlay)
        $('[data-key="motto"]').focus({ preventScroll: true })
      }
    }
  })
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault()
    if (!busy) dismiss()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !overlay && !event.target.matches('select')) {
      event.preventDefault()
      if (!owner || tab !== 'awards' || !awardsPage.back()) void act('back')
    }
  })
  if (!api)
    $('#screen').innerHTML = '<div class="empty"><a href="./">Open your profile in Trivia Rush</a></div>'
  else read().catch(() => modal('unavailable'))
})()
