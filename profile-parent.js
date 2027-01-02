// A single on-demand frame, scoped to the initiating player and current screen.
;(() => {
  'use strict'
  const url = new URL('profile.html?v=3', document.currentScript?.src || location.href)
  const byId = (id) => document.getElementById(id)
  const forbidden = view =>
    document.documentElement.dataset.discordLayout === 'pip' ||
    (byId('dailyServerDialog')?.open && !(view?.origin === 'results' && byId('dailyResult')?.hidden === false)) ||
    document.querySelector(
      '#gameScreen.active,#countdownScreen.active,#duelGameScreen.active,#duelWaitingScreen.active',
    )
  window.createPlayerShowcase = ({ player, rpc, prepare, refreshSocial }) => {
    let current
    function close() {
      const view = current
      if (!view) return
      current = null
      view.dialog.close()
      view.dialog.remove()
      if (view.trigger?.isConnected) view.trigger.focus({ preventScroll: true })
    }
    const valid = (view) =>
      view &&
      view === current &&
      view.owner === player()?.id &&
      !forbidden(view) &&
      (!view.allowed || view.allowed()) &&
      (!view.lobby || byId('partyDialog')?.open)
    function sync() {
      if (!valid(current)) close()
    }
    function open(options = {}) {
      const account = player()
      if (current || !account?.number || forbidden(options) || (options.allowed && !options.allowed())) return false
      const owner = account.id
      const dialog = document.createElement('dialog')
      const frame = document.createElement('iframe')
      const own = !options.party && (!options.account || +options.account === account.number)
      const view = (current = {
        ...options,
        owner,
        dialog,
        frame,
        own,
        trigger: document.activeElement,
        lobby: !!byId('partyDialog')?.open,
      })
      dialog.id = 'playerShowcase'
      dialog.setAttribute('aria-label', own ? 'My profile' : 'Player profile')
      frame.title = dialog.getAttribute('aria-label')
      frame.src = url.href
      dialog.append(frame)
      document.body.append(dialog)
      dialog.oncancel = (e) => {
        e.preventDefault()
        close()
      }
      dialog.showModal()
      return true
    }
    function bind(node, options) {
      if (!node || !player()?.number || (!options.party && !(Number(options.account) > 0))) return
      node.classList.add('profileTarget')
      node.tabIndex = 0
      node.setAttribute('role', 'button')
      node.setAttribute('aria-haspopup', 'dialog')
      node.setAttribute('aria-label', 'View profile for ' + options.name)
      node.onclick = () => open(options)
      node.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          node.click()
        }
      }
    }
    function verify(source) {
      if (!current || source !== current.frame.contentWindow) throw Error('Profile closed')
      if (!valid(current)) { close(); throw Error('Profile closed') }
      return current
    }
    async function request(source, args = {}) {
      const view = verify(source)
      const viewer = player().number
      const params = { viewer, view: args.view || '' }
      if (view.party) params.party = view.party
      else if (!view.own) params.account = +view.account
      if (args.settings && view.own && !view.preview) {
        params.settings = args.settings
        params.revision = args.revision
      }
      if (view.preview) params.view = 'visitor'
      const { data, error } = await rpc('player_showcase', { p_args: params })
      if (!valid(view) || error || !data) throw Error(error?.code || 'unavailable')
      view.target = data.number
      view.privateAwards = view.own && !view.preview && data.self && !data.view && !params.view
      if (!view.privateAwards) view.inventory = null
      view.rivals = data.rivals.map((item) => item.number)
      const level = byId('globalPlayerLevel')
      return {
        data,
        origin: view.origin || 'home',
        awards: view.privateAwards ? view.awards : null,
        quick: !view.own || !!view.preview,
        contextual: view.contextual,
        lobby: view.lobby || !!byId('dailyServerDialog')?.open,
        inGameResult: !!byId('dailyServerDialog')?.open || (view.lobby && byId('partyDialog')?.dataset.phase !== 'lobby'),
        preview: !!view.preview,
        header: {
          name: player().name,
          level: level?.firstChild?.textContent,
          xp: level?.querySelector('span')?.textContent,
          balance: byId('globalPlayerCoins')?.textContent,
          percent: byId('globalPlayerProgress')?.querySelector('progress')?.value,
        },
      }
    }
    function ownerView(source) {
      const view = verify(source)
      if (!view.privateAwards) throw Error('Owner only')
      return view
    }
    // Share the private Collection goal without consuming character discoveries.
    async function awards(source) {
      const view = ownerView(source)
      const [titles, progress, goals] = await Promise.all([
        rpc('get_my_titles'),
        rpc('get_my_global_progression'),
        rpc('my_tracked_award', { p_change: null }),
      ])
      if (view !== ownerView(source) || titles.error || !Array.isArray(titles.data?.achievements) ||
          !Array.isArray(titles.data?.titles)) throw Error('Awards unavailable')
      view.inventory = [...titles.data.achievements, ...titles.data.titles]
      view.tracked = goals.data?.track
      return {
        ...titles.data, progress: progress.data, tracked: view.tracked,
        canTrack: !goals.error && !!goals.data && Object.hasOwn(goals.data, 'track'),
      }
    }
    async function track(source, id) {
      const view = ownerView(source)
      if (id !== null && !view.inventory?.some(t => t.id === id && !t.unlocked)) throw Error('Unavailable')
      const { data, error } = await rpc('my_tracked_award', { p_change: { expected: view.tracked, title: id } })
      if (view !== ownerView(source) || error || data?.track !== id) throw Error('Unconfirmed')
      view.tracked = id
      if (view.origin === 'collection') window.rushWardrobe?.awardUpdate({ track: id })
    }
    function tryTitle(source, id, path) {
      const view = ownerView(source)
      if (!view.inventory?.some(t => t.id === id && t.unlocked)) throw Error('Unavailable')
      if (view.origin === 'collection') {
        close()
        return window.rushWardrobe.awardUpdate({ title: id })
      }
      const lobby = view.lobby && byId('partyDialog')
      if (lobby && lobby.dataset.phase !== 'lobby') throw Error('Finish the party first')
      const allowed = () => player()?.id === view.owner && !forbidden(view) &&
        (!view.allowed || view.allowed()) && (!lobby || (lobby.open && lobby.dataset.phase === 'lobby'))
      close()
      window.rushWardrobe.open(lobby || null, () => {}, 'style', allowed, {
        title: id,
        resume: changed => {
          if (allowed()) open({ origin: view.origin, awards: { ...view.awards, path, changed }, allowed })
        },
      })
    }
    async function action(source, kind, number) {
      const view = verify(source)
      if (kind === 'close') return close()
      if (view.preview) return
      if (
        kind === 'account' ||
        kind === 'collection' ||
        kind === 'home' ||
        kind === 'rankings' ||
        kind === 'solo' ||
        kind === 'duels' ||
        kind === 'party' ||
        kind === 'dailies' ||
        kind === 'alerts' ||
        kind === 'sound' ||
        kind === 'leda' ||
        kind === 'wallet'
      ) {
        if (view.lobby || byId('dailyServerDialog')?.open) return
        const dest = {
          home: 'homeButton',
          rankings: 'leaderboardButton',
          collection: 'globalShopButton',
          account: 'accountButton',
          solo: 'soloModeButton',
          duels: 'duelButton',
          party: 'partyModeButton',
          dailies: 'dailyHubModeButton',
          alerts: 'notificationButton',
          sound: 'soundToggle',
          leda: 'hostToggle',
          wallet: 'globalPlayerWallet',
        }[kind]
        const target = byId(dest)
        if (!target || target.disabled) throw Error('unavailable')
        close()
        if (byId('accountDialog')?.open && kind !== 'account') byId('closeAccountDialogButton')?.click()
        if (kind !== 'account' || !byId('accountDialog')?.open) target.click()
        return
      }
      if (kind === 'mine') {
        close()
        open()
        return
      }
      if (!number || number === player().number || (number !== view.target && !view.rivals.includes(number)))
        throw Error('unavailable')
      if (kind === 'challenge' || kind === 'live' || kind === 'turn_based') {
        if (view.lobby && !view.challenge) return
        close()
        if (view.challenge) view.challenge()
        else prepare(number, kind)
        return
      }
      if (kind !== 'friend' && kind !== 'block') throw Error('unavailable')
      const { error } =
        kind === 'friend'
          ? await rpc('send_friend_request', { p_account_number: number })
          : await rpc('set_player_block', { p_number: number, p_block: true })
      if (error || !valid(view)) throw Error('unavailable')
      refreshSocial(kind)
      if (kind === 'block') {
        close()
        window.RushPlayerIdentity?.changed()
      }
    }
    new MutationObserver(sync).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-discord-layout'],
    })
    return {
      open,
      bind,
      request,
      awards,
      track,
      tryTitle,
      collectionAwards(source, entry) {
        const allowed = () => window.rushWardrobe?.isOpen() &&
          byId('rushCollection')?.querySelector('iframe')?.contentWindow === source
        return open({ origin: 'collection', awards: entry, allowed })
      },
      action,
      sync,
      close,
      closeLobby: () => {
        if (current?.lobby) close()
      },
      fromCollection: (source) =>
        open({
          origin: 'collection',
          preview: true,
          allowed: () =>
            window.rushWardrobe?.isOpen() &&
            byId('rushCollection')?.querySelector('iframe')?.contentWindow === source,
        }),
    }
  }
})()
