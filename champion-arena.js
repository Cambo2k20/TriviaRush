'use strict'
;(() => {
  const el = (id) => document.getElementById(id)
  const root = el('arena'),
    panel = el('panel'),
    stage = el('stage'),
    boss = el('face'),
    modal = el('modal'),
    roster = parent.championBattle
  if (!roster) {
    location.replace('./')
    return
  }
  const { name, topic, portrait, total, quiz } = roster
  const medusa = topic === 'Mythology'
  const characters = {
    entertainment: {
      intro: quiz ? 'Let’s see if you can keep up with the encore.' : 'Soundcheck’s over. You’re up.',
      win: 'You stole the show.', loss: 'Time for a remix.',
      miss: ['Off beat.', 'Missed the drop.', 'Rewind that one.'],
      hurt: 'My headphones are rattling!', double: 'Double time!',
      hit: ['Right on cue.', 'In the groove.', 'The crowd loves it.'],
    },
    sport: {
      intro: quiz ? 'Let’s find out who can hold their nerve.' : 'Think you can go the distance?',
      win: 'A victory worth a song!', loss: 'Back to the training ground.',
      miss: ['A wee stumble.', 'Out of bounds.', 'Just wide!'],
      hurt: 'You’ve got me on the ropes.', double: 'Twice the force!',
      hit: ['A fine strike!', 'Right on target.', 'Good form.'],
    },
    gaming: {
      intro: quiz ? 'I’ve been saving my sharpest teeth for you.' : 'Go on. Open the chest.',
      win: 'You found the real treasure.', loss: 'Better luck next chest.',
      miss: ['Mind the teeth.', 'That was a trap.', 'Wrong key.'],
      hurt: 'My lock is breaking!', double: 'A critical hit!',
      hit: ['A weak spot!', 'You cracked the lock.', 'There goes a gem.'],
    },
    food_drink: {
      intro: quiz ? 'Seven questions. No free samples.' : 'I saw those chips first.',
      win: 'Fine. The last chip is yours.', loss: 'I’m keeping the lot.',
      miss: ['Missed a crumb.', 'Too salty.', 'Back to the fryer.'],
      hurt: 'Oi! My chips!', double: 'Two in one go?',
      hit: ['One less chip.', 'Fresh out of the fryer.', 'Good catch!'],
    },
    art_literature: {
      intro: quiz ? 'Every good mystery hides a clue in plain sight.' : 'I do love a good plot twist.',
      win: 'A perfect ending. Sign my copy?',
      loss: 'A cliffhanger! Come back for chapter two.',
      miss: ['Read between the lines.', 'Lost your place?', 'That was a red herring.'],
      hurt: 'My pages are curling.',
      double: 'Two twists in one chapter!',
      hit: ['A fine detail.', 'You read me well.', 'Nicely drawn.'],
    },
    technology: {
      intro: quiz ? 'Let’s see how fast you really are.' : 'Your move. I’ve calculated mine.',
      win: 'I didn’t predict that. Well played.',
      loss: 'Training complete. Ready to reboot?',
      miss: ['Signal lost.', 'Try a different input.', 'I saw that coming.'],
      hurt: 'Running hot.',
      double: 'Two strikes through my guard!',
      hit: ['Precise.', 'Fast reflexes.', 'Clean strike.'],
    },
    history: {
      intro: quiz ? 'I found the vault. You’ll have to crack the code.' : 'History has a habit of repeating itself.',
      win: 'This discovery has your name on it.',
      loss: 'The vault keeps its secrets for now.',
      miss: ['Wrong century?', 'Another dead end.', 'A convincing decoy.'],
      hurt: 'The seal is cracking.',
      double: 'Two clues in a row!',
      hit: ['Good find.', 'You know your sources.', 'Right on time.'],
    },
    science: {
      intro: quiz ? 'I’ve changed the formula. Care to test it?' : 'A little curiosity never hurt anyone.',
      win: 'Excellent work. I’ll put your name on the paper.',
      loss: 'A useful result. Let’s repeat the experiment.',
      miss: ['Check your notes.', 'An unexpected reaction.', 'Back to the lab.'],
      hurt: 'My formula is unstable.',
      double: 'A chain reaction!',
      hit: ['Sound reasoning.', 'Exactly as predicted.', 'Good observation.'],
    },
  }
  const voice = characters[roster.category] || (medusa ? {
    intro: quiz ? 'A single slip, I can forgive.' : 'Go on. Look me in the eye.',
    win: 'You didn’t blink. Impressive.',
    loss: 'I have just the spot for a new statue.',
    miss: ['Don’t look away.', 'Feeling a little stiff?', 'My garden could use another statue.'],
    hurt: 'You’re making me crack.',
    double: 'Two hits? My snakes are rattled.',
    hit: ['A clever answer.', 'A solid hit.', 'You saw through me.'],
  } : {
    intro: quiz ? 'I made the islands. Can you name them?' : 'Back in my day, we only had one continent.',
    win: 'You’ve moved mountains. I respect that.',
    loss: 'Perhaps you should consult an atlas.',
    miss: ['Lost already?', 'Taken a wrong turn?', 'I could lend you a compass.'],
    hurt: 'I’m starting to feel the pressure.',
    double: 'That shook the foundations.',
    hit: ['You know your way around.', 'A solid hit.', 'You found a fault line.'],
  })
  const still = Boolean(roster.scene || medusa || quiz)
  if (roster.scene) {
    document.body.classList.add('illustrated')
    el('land').style.backgroundImage = 'url(art/champions/' + roster.scene + ')'
  }
  document.title = name + ' · ' + topic + (quiz ? ' Quiz' : ' Boss Battle') + ' · Trivia Rush'
  document.querySelector('.theatre').setAttribute('aria-label', name + '’s arena')
  document.querySelector('.biome img').src = 'icons/categories/' + roster.icon + '.svg'
  el('topic').textContent = el('categoryName').textContent = topic
  el('bossName').textContent = quiz ? 'Score' : name
  if (quiz) {
    document.querySelector('.biome span').textContent = 'Lv 5'
    document.querySelector('.bread').lastChild.textContent = 'Variant quiz'
    document.body.classList.add('quiz')
    el('pause').setAttribute('aria-label', 'Leave quiz')
    document.querySelector('.lives .statHead').firstChild.textContent = 'Target '
    el('lifeLabel').textContent = '6/7'
    el('hearts').className = 'segments target'
    el('hearts').innerHTML = segments(6, 7)
  }
  boss.setAttribute('aria-label', medusa && !quiz ? name + ' · ' + portrait : name)
  if (medusa) document.body.classList.add('temple')
  if (still) {
    boss.style.backgroundImage = 'url(art/champions/' + roster.image + ')'
  } else {
    const reactions = new Image()
    reactions.src = 'art/champions/reactions.webp'
  }
  let waiting = false
  async function request(type, extra = {}) {
    if (waiting) return
    waiting = true
    try {
      return await roster.call({ type, key: g?.card?.key, ...extra })
    } catch {
      stopTimer()
      paused = true
      phase = 'disconnected'
      if (modal.open) modal.close()
      modal.innerHTML =
        '<h2 id="modalTitle">Challenge interrupted</h2><p>Open Champions to check your progress and try again.</p>' +
        btn('home', 'View champions')
      modal.showModal()
    } finally {
      waiting = false
    }
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const paths = {
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    sound: 'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 4q7 8 0 16',
    mute: 'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',
    lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
    pause: 'M8 5v14m8-14v14',
    check: 'M4 12l5 5 11-11',
    x: 'M5 5l14 14M19 5 5 19',
    help: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2M12 17v.1',
    heart: 'M12 21 3 12Q-1 7 4 4q4-2 8 2 4-4 8-2 5 3 1 8Z',
    timer: 'M20.5 14a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0M9 2h6M12 14l4-4M18 7l2-2',
    clash:
      'M4 3l4 1 11 11-3 3L5 7zm10 17 7-7m-4 4 4 4M13.5 6.5l2.6-2.6L20 3l-1 4-2.5 2.5M8 12l-3 3 3 3 3-3M3 13l7 7m-4-3-4 4',
    bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
    arrow: 'M4 12h16m-7-7 7 7-7 7',
    gem: 'M12 2 22 12 12 22 2 12Z M12 2v20m-10-10h20',
    again: 'M4 12a8 8 0 1 1 2 6M4 6v6h6',
    user: 'M5 20v-2c0-6 14-6 14 0v2zM16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  }
  const icon = (id, size = 20) =>
    '<svg width="' +
    size +
    '" height="' +
    size +
    '" aria-hidden="true" viewBox="0 0 24 24" fill="' +
    (['heart', 'bolt'].includes(id) ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="' +
    (id === 'pause' ? 4 : 2.12) +
    '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    paths[id] +
    '"/></svg>'
  document.querySelectorAll('[data-icon]').forEach((n) => {
    n.innerHTML = icon(n.dataset.icon, n.dataset.icon === 'lock' ? 14 : 20)
  })
  const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const btn = (action, label, cl = 'primary') =>
    '<button class="' + cl + '" data-act="' + action + '">' + label + '</button>'
  const pick = (a) => a[Math.floor(Math.random() * a.length)]
  const get = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback
    } catch {
      return fallback
    }
  }
  const save = (key, val) => {
    try {
      localStorage.setItem(key, JSON.stringify(val))
    } catch {}
  }
  const clock = () => performance.now()
  let phase = 'intro',
    g = null,
    paused = false,
    interval = 0,
    speechTimer,
    endTimer,
    animTimer,
    fightId = 0,
    impactId = 0
  let audible = get('champion-sound', roster.audible)
  const sounds = {}
  for (const [name, v] of Object.entries({
    correct: 0.32,
    lock: 0.25,
    miss: 0.33,
    granite: 0.68,
    recruit: 0.6,
    streak: 0.26,
    checkpoint: 0.28,
  })) {
    const a = new Audio('audio/match/' + ({ granite: 'miss', recruit: 'checkpoint' }[name] || name) + '.mp3')
    a.preload = 'auto'
    a.volume = v
    sounds[name] = a
  }
  function play(name, rate = 1) {
    const a = sounds[name]
    if (!audible || !a || document.hidden) return
    a.currentTime = 0
    a.playbackRate = rate
    a.play().catch(() => {})
  }
  function stopAudio() {
    Object.values(sounds).forEach((a) => a.pause())
  }
  function soundUI() {
    el('audio').setAttribute('aria-pressed', String(audible))
    el('audio').setAttribute('aria-label', audible ? 'Mute sound' : 'Enable sound')
    el('audio').innerHTML = icon(audible ? 'sound' : 'mute')
  }
  function contours() {
    let lines = ''
    for (let k = 0; k < 28; k++) {
      let d = ''
      for (let j = 0; j <= 180; j++) {
        const t = (j * Math.PI) / 90,
          r =
            (26 + k * 18) *
            (1 +
              0.15 * Math.sin(3 * t + 0.5) +
              0.08 * Math.sin(5 * t + 0.01 * k) +
              0.08 * Math.cos(2 * t + 0.1 * k))
        d += (j ? ' L' : 'M') + (Math.cos(t) * r).toFixed(1) + ',' + (Math.sin(t) * r * 1.24).toFixed(1)
      }
      lines += '<path d="' + d + 'Z"/>'
    }
    document.querySelector('.contours').innerHTML =
      '<svg aria-hidden="true" viewBox="0 0 1400 900" preserveAspectRatio="xMidYMid slice" fill="none" stroke="#324975" stroke-width="1"><defs><g id="terrain">' +
      lines +
      '</g></defs><use href="#terrain" transform="translate(-32 235) rotate(23)"/><use href="#terrain" transform="translate(1430 700) rotate(160)"/></svg>'
  }
  contours()
  soundUI()
  const canvas = el('dust'),
    ctx = canvas.getContext('2d')
  let W,
    H,
    dpr,
    particles = [],
    prev = clock()
  function resize() {
    const b = stage.getBoundingClientRect()
    if (!b.width) return
    W = b.width
    H = b.height
    dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.floor(W * dpr)
    canvas.height = Math.floor(H * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }
  new ResizeObserver(resize).observe(stage)
  resize()
  function emit(kind) {
    if (reduced.matches) return
    const good = kind === 'victory',
      miss = kind === 'miss',
      double = kind === 'double',
      cnt = good ? 125 : miss ? 13 : double ? 56 : 31
    for (let k = 0; k < cnt; k++) {
      const t = Math.random() * Math.PI * 2,
        speed = H * (0.45 + Math.random() * 1.05),
        life = good ? 1.7 + Math.random() * 0.8 : 0.5 + Math.random() * 0.35
      const side = k % 2 ? 1 : -1
      particles.push({
        kind,
        x: W * (good ? 0.5 + 0.35 * side : miss ? 0.88 : 0.5) + Math.cos(t) * H * 0.05,
        y: H * (good ? 0.94 : miss ? 0.2 : 0.51),
        vx: good ? (-side * (0.12 + Math.random() * 0.25) + Math.random() * 0.16 - 0.08) * W : Math.cos(t) * speed,
        vy: good ? -H * (1.7 + Math.random() * 1.65) : Math.sin(t) * speed - H * 0.55,
        acc: H * (good ? 4.3 : 3.9),
        colour: pick(
          good
            ? ['#ffda54', '#ff9d35', '#3ee7db', '#fff7cc']
            : miss
              ? ['#ff6577', '#ff95ad']
              : double
                ? ['#ffe570', '#ffd54a', '#fff7bd', '#ec9947']
                : ['#ffd379', '#ffe5b5', '#bd622f', '#ffeab5'],
        ),
        r: Math.min(W / 90, 11) * (0.3 + Math.random() * 0.68),
        rot: t,
        spin: Math.random() * 12 - 6,
        life,
        total: life,
      })
    }
  }
  function draw(now) {
    const dt = Math.min(0.045, (now - prev) / 1000)
    prev = now
    if (W && !root.hidden && !document.hidden && !reduced.matches) {
      ctx.clearRect(0, 0, W, H)
      if (!paused) {
        const time = now / 1000
        for (let i = 0; i < 36; i++) {
          const t = (i * 0.618 + time * (0.13 + (i % 6) * 0.012)) % 1
          const x =
            (i % 2 ? 0.895 : 0.136) * W + Math.cos(i * 14 + t * 2) * W * 0.03 + t * (i % 2 ? -1 : 1) * W * 0.046
          const y = (0.73 - 0.14 * t + 0.014 * Math.sin(i * 2)) * H
          ctx.globalAlpha = Math.sin(t * Math.PI) * 0.55
          ctx.fillStyle = '#edffff'
          ctx.beginPath()
          ctx.arc(x, y, 0.7 + (i % 4) * 0.4, 0, 6.29)
          ctx.fill()
        }
        ctx.globalAlpha = 1
        for (const p of particles) {
          p.vy += p.acc * dt
          p.x += p.vx * dt
          p.y += p.vy * dt
          p.rot += p.spin * dt
          p.life -= dt
          ctx.save()
          ctx.translate(p.x, p.y)
          ctx.rotate(p.rot)
          ctx.globalAlpha = Math.min(1, Math.max(0, p.life * 3))
          ctx.fillStyle = p.colour
          if (p.kind === 'victory') {
            ctx.scale(Math.sin(p.life * 9), 1)
            ctx.fillRect(-p.r * 0.45, -p.r, p.r * 0.9, p.r * 1.9)
          } else {
            ctx.beginPath()
            ctx.moveTo(0, -p.r)
            ctx.lineTo(p.r * 0.78, 0)
            ctx.lineTo(0, p.r * 0.56)
            ctx.lineTo(-p.r * 0.66, -p.r * 0.35)
            ctx.fill()
          }
          ctx.restore()
        }
        particles = particles.filter((p) => p.life > 0 && p.y < H + 36)
      }
    }
    requestAnimationFrame(draw)
  }
  requestAnimationFrame(draw)
  function move(element, frames, ms, ease = 'ease-out') {
    if (reduced.matches) return
    return element.animate(frames, { duration: ms, easing: ease })
  }
  function say(line) {
    const node = el('speech')
    node.textContent = line ? '“' + line + '”' : ''
    if (line)
      move(
        node,
        [
          { opacity: 0, transform: 'translateY(5px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        170,
      )
  }
  function mood(key) {
    if (still) boss.dataset.mood = key
    else boss.dataset.face = key
  }
  function impact(hit, damage, finished) {
    clearTimeout(animTimer)
    const id = ++impactId,
      token = fightId
    const bubble = el('impact')
    const strike = (power, first) => {
      if (id !== impactId || token !== fightId || phase !== 'feedback') return
      bubble.textContent = hit ? (damage === 2 && first ? '×2' : '−' + Math.min(power, g.lastDamage)) : '−1 ♥'
      bubble.className = hit ? '' : 'missed'
      move(
        bubble,
        [
          { transform: 'translate(0,10px) rotate(-10deg)', opacity: 0 },
          { offset: 0.2, opacity: 1, transform: 'translate(5px,-3px) rotate(8deg)' },
          { offset: 0.7, opacity: 1 },
          { transform: 'translate(12px,-28px)', opacity: 0 },
        ],
        690,
      )
      setTimeout(() => {
        if (id === impactId && (!first || damage !== 2)) bubble.textContent = ''
      }, 675)
      if (hit) {
        play('granite', power === 2 ? 0.86 : 1.07)
        emit(power === 2 ? 'double' : 'hit')
        move(
          el('champ'),
          [
            { transform: 'translate(0,0)' },
            { transform: 'translate(9px,-9px) rotate(4deg)', offset: 0.18 },
            { transform: 'translate(-3px,1px) rotate(-2deg)' },
            { transform: 'none' },
          ],
          340,
        )
        move(
          el('land'),
          [
            { transform: 'translate(0,0)' },
            { transform: 'translate(-4px,3px)' },
            { transform: 'translate(3px,-2px)' },
            { transform: 'translate(-2px,1px)' },
            { transform: 'none' },
          ],
          240,
        )
      } else {
        play('miss')
        emit('miss')
        move(
          el('hearts'),
          [
            { transform: 'translateX(0)' },
            { transform: 'translateX(-7px)' },
            { transform: 'translateX(5px)' },
            { transform: 'translateX(-3px)' },
            { transform: 'none' },
          ],
          270,
        )
      }
    }
    mood(hit ? 'shock' : 'laugh')
    strike(1, true)
    if (damage === 2) setTimeout(() => strike(2, false), 225)
    if (hit) {
      setTimeout(
        () => {
          if (id === impactId && token === fightId && phase === 'feedback')
            play(damage === 2 ? 'streak' : 'correct')
        },
        damage === 2 ? 300 : 95,
      )
      animTimer = setTimeout(
        () => {
          if (id === impactId && phase === 'feedback') mood(finished ? 'respect' : g.hp <= 3 ? 'grit' : 'base')
        },
        damage === 2 ? 740 : 510,
      )
    }
  }
  const counts = (n, m, cl = 'segments') =>
    '<div class="' +
    cl +
    '">' +
    Array.from({ length: m }, (_, i) => '<i class="' + (i < n ? 'on' : '') + '"></i>').join('') +
    '</div>'
  const tutorial = quiz ? [
    ['gem', '7 questions', 'Play all seven questions from ' + roster.champion + '’s bank. Three are medium and four are hard.'],
    ['check', '6 correct to win', 'One point per correct answer. No streak bonuses. You can retry for free.'],
    ['timer', '15 seconds each', 'A timeout counts as a miss. The clock stops between questions.'],
  ] : [
    ['clash', '6 boss health', 'Two correct answers in a row deal 1 damage, then 2. Each new pair starts at 1.'],
    ['heart', '3 hearts', 'A miss or timeout costs a heart and resets your streak. You can always retry.'],
    ['timer', '7 questions maximum', 'You have 15 seconds per answer. The clock stops between questions.'],
  ]
  function setPhase(p) {
    phase = p
    root.dataset.phase = p
    const fighting = ['playing', 'feedback'].includes(p)
    el('pause').hidden = p !== 'playing'
    el('how').hidden = fighting
    el('collection').hidden = fighting
    el('goals').hidden = fighting
    el('goals').innerHTML = icon('grid', 15) + '<b>' + roster.count() + ' / ' + total + '</b> collected'
    el('goals').setAttribute('aria-label', 'Collection progress, ' + roster.count() + ' of ' + total + ' collected')
    el('key').innerHTML = fighting
      ? p === 'playing'
        ? '<kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> Answer &nbsp; <kbd>Esc</kbd> Leave'
        : '<kbd>Enter</kbd> Continue'
      : p === 'intro'
        ? '<kbd>Enter</kbd> ' + (roster.won() ? 'Rematch' : quiz ? 'Start quiz' : 'Start battle')
        : ''
    el('impact').textContent = ''
    if (!fighting) stage.classList.remove('pressure')
    say('')
  }
  function intro() {
    fightId++
    stopTimer()
    paused = false
    g = null
    particles = []
    root.hidden = false
    setPhase('intro')
    mood('base')
    const owned = roster.won()
    panel.innerHTML =
      '<div class="introRow"><div><div class="eyebrow"><img alt="" src="icons/navigation/duels.svg">' + topic + (quiz ? ' · Level 5 quiz' : ' champion') + '</div><h1>' + name + '</h1><blockquote>“' + voice.intro + '”</blockquote></div>' +
      '<div class="invite">' +
      btn('start', icon('clash', 26) + (owned ? 'Start rematch' : quiz ? 'Start quiz' : 'Start battle')) +
      '<p>' +
      (owned ? 'Portrait collected · Practice round' : quiz ? 'Score 6/7 to unlock ' + portrait : medusa ? 'Win to unlock Jade Viper' : 'Win to unlock ' + name + '’s portrait') +
      '</p></div></div>' +
      '<div class="basics">' +
      tutorial
        .map(
          ([ic, title], i) =>
            '<div>' +
            icon(ic, 31) +
            '<div><strong>' +
            title +
            '</strong><small>' +
            (quiz ? ['3 medium and 4 hard', 'No streak bonuses', 'Timeouts count as misses']
              : ['Hit twice in a row for bonus damage', 'Miss an answer and lose a heart', '15 seconds per question'])[i] +
            '</small></div></div>',
        )
        .join('') +
      '</div>'
    move(
      el('champ'),
      [
        { transform: 'translateY(18px)', opacity: 0.6 },
        { transform: 'translateY(0)', opacity: 1 },
      ],
      400,
    )
    resize()
  }
  function collection() {
    fightId++
    stopTimer()
    paused = false
    g = null
    particles = []
    stopAudio()
    root.hidden = true
    roster.display()
    window.scrollTo(0, 0)
  }

  function segments(value, length) {
    return Array.from({ length }, (_, i) => '<i class="' + (i < value ? 'on' : '') + '"></i>').join('')
  }
  function hud() {
    if (quiz) {
      el('hpLabel').textContent = g.correct + '/7'
      el('hp').innerHTML = segments(g.correct, 7)
      return
    }
    el('hpLabel').textContent = g.hp + '/6'
    el('lifeLabel').textContent = g.hearts + '/3'
    el('hp').innerHTML = segments(g.hp, 6)
    el('hearts').innerHTML = [0, 1, 2]
      .map((i) => '<span class="' + (i < g.hearts ? '' : 'off') + '">' + icon('heart', 22) + '</span>')
      .join('')
    stage.classList.toggle('pressure', g.hp <= 2)
  }
  function start() {
    if (waiting) return
    stopTimer()
    fightId++
    paused = false
    particles = []
    g = { hp: 6, hearts: 3, done: 0, correct: 0, charged: false, wasOwned: roster.won(), results: [] }
    play('lock')
    deal()
  }
  function stopTimer() {
    clearInterval(interval)
    clearTimeout(speechTimer)
    clearTimeout(endTimer)
    clearTimeout(animTimer)
  }
  async function deal() {
    if (waiting) return
    stopTimer()
    const card = await request(g.done ? 'next' : 'start')
    if (!card) return
    const { hp, hearts, correct, done, charged, owned } = card
    Object.assign(g, { hp, hearts, correct, done, charged, wasOwned: owned })
    g.results = card.hits.map(hit => hit ? 'pass' : 'fail')
    setPhase('playing')
    g.card = card
    g.card.seq = [1, 2, 3]
    g.remaining = card.remaining
    g.at = clock()
    mood(!quiz && g.hp <= 3 ? 'grit' : 'base')
    hud()
    const c = [card.prompt, ...card.options]
    panel.innerHTML =
      '<div class="roundBody"><div class="qbar"><span>Question <b>' +
      (g.done + 1) +
      ' / 7</b></span><div class="timeLine"><i></i></div><span class="clock">' +
      icon('timer', 18) +
      '<b id="time">15s</b></span></div>' +
      '<h2 id="ask" aria-live="polite">' +
      esc(c[0]) +
      '</h2><div class="options" role="group" aria-labelledby="ask">' +
      g.card.seq
        .map((v, k) =>
          btn(
            'answer' + k,
            '<span class="letter">' + 'ABC'[k] + '</span><span>' + esc(c[v]) + '</span>',
            'answerBox',
          ),
        )
        .join('') +
      '</div>' +
      '<div class="actionRow"><div class="cue ' +
      (g.charged ? 'boost' : '') +
      '">' +
      icon(g.charged ? 'bolt' : 'clash', 19) +
      (quiz ? 'Target · 6 correct' : g.charged ? 'Double hit ready · 2 damage' : 'Next hit · 1 damage') +
      '</div><div class="pips" aria-hidden="true">' +
      Array.from(
        { length: 7 },
        (_, n) => '<i class="' + (g.results[n] || (n === g.done ? 'live' : '')) + '"></i>',
      ).join('') +
      '</div></div></div>'
    if (g.done === 0) move(el('champ'), [{ transform: 'translateY(9px)' }, { transform: 'translateY(0)' }], 250)
    interval = setInterval(tick, 65)
    tick()
  }
  function tick() {
    if (phase !== 'playing' || paused) return
    const left = g.remaining - (clock() - g.at)
    if (left <= 0) {
      answer(-1)
      return
    }
    el('time').textContent = Math.ceil(left / 1000) + 's'
    panel.querySelector('.qbar').classList.toggle('urgent', left <= 4000)
    panel.querySelector('.timeLine i').style.transform = 'scaleX(' + left / 15000 + ')'
  }
  async function answer(slot) {
    if (waiting || paused || phase !== 'playing') return
    stopTimer()
    const grade = await request('answer', { slot })
    if (!grade) return
    if (modal.open) modal.close()
    setPhase('feedback')
    slot = grade.slot
    const { hit, damage, lastDamage, hp, hearts, charged, correct, done, end } = grade
    Object.assign(g, { hp, hearts, charged, lastDamage, correct, done, end })
    const win = end === 'won',
      lost = end === 'lost'
    if (win) roster.recruit()
    hud()
    const line = win
      ? voice.win
      : lost
        ? voice.loss
        : !hit
          ? pick(voice.miss)
          : !quiz && g.hp <= 2
            ? voice.hurt
            : damage === 2
              ? voice.double
              : pick(voice.hit)
    say(line)
    if (quiz) {
      play(hit ? 'correct' : 'miss')
      mood(hit ? 'grit' : 'laugh')
    } else impact(hit, damage, win)
    const opts = panel.querySelectorAll('.answerBox')
    opts.forEach((node, n) => {
      node.disabled = true
      if (n === grade.solution) {
        node.classList.add('yes')
        node.insertAdjacentHTML('beforeend', icon('check', 20))
      } else if (n === slot) {
        node.classList.add('no')
        node.insertAdjacentHTML('beforeend', icon('x', 19))
      }
    })
    const bar = panel.querySelector('.qbar')
    bar.classList.remove('urgent')
    bar.querySelector('.timeLine i').style.transform = 'scaleX(0)'
    bar.querySelector('.clock').textContent = ''
    const message = quiz
      ? (hit ? 'Correct!' : slot === -1 ? 'Time’s up!' : 'Miss!') + ' · ' + correct + '/7'
      : hit
      ? (damage === 2 ? 'Double hit!' : 'Correct!') + ' −' + g.lastDamage + ' health'
      : (slot === -1 ? 'Time’s up!' : 'Miss!') + ' −1 heart'
    panel.querySelector('.actionRow').innerHTML =
      '<div role="status"><div class="verdict ' +
      (hit ? '' : 'fail') +
      '">' +
      icon(hit ? 'check' : 'x', 18) +
      message +
      '</div><p class="insight">' +
      esc(grade.fact) +
      '</p></div>' +
      btn('next', (g.end ? 'View result' : 'Next question') + icon('arrow', 19))
    if (g.end)
      endTimer = setTimeout(() => {
        if (phase === 'feedback' && !paused) finish()
      }, 6500)
  }
  function finish() {
    stopTimer()
    impactId++
    particles = []
    const win = g.end === 'won',
      first = win && !g.wasOwned
    setPhase(g.end)
    mood(win ? 'base' : 'laugh')
    if (win) {
      play('recruit')
      emit('victory')
      const id = fightId
      setTimeout(() => {
        if (id === fightId && phase === 'won') emit('victory')
      }, 450)
    } else play('miss', 0.83)
    const title = first
      ? name + ' unlocked!'
      : win
        ? 'Rematch won!'
        : quiz ? 'Target missed' : g.hearts === 0
          ? 'Out of hearts'
          : 'Out of questions'
    const quote = win ? voice.win : voice.loss
    const actions = win
      ? (roster.isEquipped()
          ? '<span class="eq">' + icon('check') + 'Equipped</span>'
          : btn('equip', icon('user') + 'Equip ' + portrait)) + btn('home', 'Collection', 'outline')
      : btn('start', icon('again') + 'Try again') + btn('home', 'Collection', 'outline')
    const n = roster.count()
    panel.innerHTML =
      '<div class="result"><div class="resSummary"><div><div class="eyebrow ' +
      (win ? '' : 'fail') +
      '">' +
      icon(win ? 'gem' : 'clash', 19) +
      (first ? (quiz ? 'New variant' : 'New champion') : win ? 'Victory' : 'Defeat') +
      '</div><h1>' +
      title +
      '</h1><p>“' +
      quote +
      '”</p></div><div class="resControls">' +
      actions +
      '</div></div>' +
      '<div class="recap"><span><b>' +
      g.correct +
      ' / ' +
      g.done +
      '</b> correct</span><span><b>' +
      (quiz ? '6 / 7' : win ? g.hearts + ' / 3' : g.hp + ' / 6') +
      '</b> ' +
      (quiz ? 'target' : win ? 'hearts' : 'boss health') +
      '</span>' +
      (win
        ? '<div class="progressBlock"><div class="progressHead"><span>Champion collection</span><b>' +
          n +
          ' / ' + total + ' collected</b></div>' +
          counts(n, total, 'track') +
          '</div>' +
          btn('start', 'Rematch', 'again')
        : quiz ? '<span>One miss allowed. Try again!</span>' : '<span>Two in a row earn a double hit.</span>') +
      '</div></div>'
    if (first) {
      const last = panel.querySelector('.track .on:last-of-type') || panel.querySelectorAll('.track .on')[n - 1]
      if (last) move(last, [{ opacity: 0 }, { opacity: 1 }], 700)
    }
  }
  async function showDialog(type) {
    if (waiting) return
    if (modal.open) return
    if (type === 'pause') {
      if (phase !== 'playing') return
      const time = g.remaining - (clock() - g.at)
      if (time <= 0) {
        answer(-1)
        return
      }
      stopAudio()
      modal.innerHTML =
        '<h2 id="modalTitle">Leave this ' + (quiz ? 'quiz' : 'battle') + '?</h2><p>The 15-second clock keeps running. You can challenge ' + name + ' again from Champions.</p>' +
        btn('resume', 'Keep playing') +
        btn('home', quiz ? 'Leave quiz' : 'Leave battle', 'outline')
    } else if (type === 'help') {
      modal.innerHTML =
        '<h2 id="modalTitle">How to play</h2>' +
        tutorial
          .map(
            ([ic, title, detail]) =>
              '<div class="guidance">' +
              icon(ic, 26) +
              '<div><b>' +
              title +
              '</b><small>' +
              detail +
              '</small></div></div>',
          )
          .join('') +
        (quiz ? '<hr><p>Reach ' + topic + ' Level 5 at 1,000 XP. Score at least 6/7 to unlock ' + portrait + '.</p>'
          : '<hr><p>Reach ' + topic + ' Level 2 at 100 XP, then defeat ' + name + ' to unlock ' + (medusa ? 'Jade Viper' : 'their portrait') + '. Each question comes from a separate ' + topic + ' bank.</p>') +
        btn('close', 'Got it')
    } else {
      const n = roster.count()
      modal.innerHTML =
        '<h2 id="modalTitle">Champion collection</h2><p>' +
        n +
        ' of ' + total + (total === 1 ? ' champion' : ' champions') + ' collected</p>' +
        counts(n, total, 'track') +
        '<p>' +
        (quiz ? 'Both ' + roster.champion + ' portraits count as one champion.' : 'Win a category battle to unlock its champion.') +
        '</p>' +
        btn('home', 'View collection') +
        btn('close', 'Back', 'outline')
    }
    modal.showModal()
  }
  async function dismiss() {
    if (waiting || phase === 'disconnected') return
    modal.close()
  }
  async function act(cmd) {
    if (waiting) return
    if (modal.open && !['resume', 'leave', 'close', 'home'].includes(cmd)) return
    switch (cmd) {
      case 'audio':
        audible = !audible
        save('champion-sound', audible)
        soundUI()
        if (audible) play('lock')
        else stopAudio()
        break
      case 'help':
      case 'goal':
      case 'pause':
        showDialog(cmd)
        break
      case 'close':
      case 'resume':
        dismiss()
        break

      case 'profile':
        roster.profile()
        break
      case 'home':
        if (modal.open) modal.close()
        collection()
        break
      case 'start':
        start()
        break
      case 'next':
        if (phase === 'feedback') {
          if (g.end) finish()
          else deal()
        }
        break
      case 'equip':
        waiting = true
        try {
          if (!(await roster.equip())) return
        } finally {
          waiting = false
        }
        play('checkpoint')
        panel.querySelector('.resControls').innerHTML =
          '<span class="eq" role="status">' +
          icon('check') +
          portrait + ' equipped</span>' +
          btn('profile', 'See my profile', 'outline') +
          btn('home', 'Collection', 'outline')
        break
      default:
        if (/^answer[012]$/.test(cmd)) answer(+cmd.slice(-1))
    }
  }
  function press(e) {
    const b = e.target.closest('button[data-act]')
    if (b && !b.disabled) act(b.dataset.act)
  }
  root.addEventListener('click', press)
  modal.addEventListener('click', press)
  modal.addEventListener('cancel', (e) => {
    e.preventDefault()
    dismiss()
  })
  document.addEventListener('visibilitychange', () => {
    if (root.hidden) return
    if (document.hidden) stopAudio()
  })
  document.addEventListener('keydown', (e) => {
    if (root.hidden || modal.open || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
    const key = e.key.toLowerCase()
    const pos = ['1', '2', '3', 'a', 'b', 'c'].indexOf(key)
    if (phase === 'playing' && pos !== -1) {
      e.preventDefault()
      act('answer' + (pos % 3))
    } else if (phase === 'playing' && key === 'escape') {
      e.preventDefault()
      act('pause')
    } else if (
      key === 'enter' &&
      (!e.target.closest('button') || !root.contains(e.target) || e.target.disabled) &&
      ['intro', 'feedback'].includes(phase)
    ) {
      e.preventDefault()
      act(phase === 'intro' ? 'start' : 'next')
    }
  })
  intro()
})()
