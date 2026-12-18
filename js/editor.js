import { Doc, prefs, uid, cleanClip } from './store.js'
import { Board } from './board.js'
import { Live } from './live.js'
import { icon } from './icons.js'
import { affiliations } from './symbols.js'
import { esc } from './render.js'
import { bounds } from './render.js'
import { box } from './geometry.js'
import { add as addAsset, blobOf, encode, decode } from './assets.js'
import { thumb } from './export.js'
import { ui, tools, button, colors, toolPanel, selectPanel, orderPanel, menuPanel, imagePanel, layerPanel, chatPanel, barPanel, sharePanel, phasePanel, tabsPanel, usersPanel, zoomPanel, presenterPanel, panes } from './panels.js'
import { historyDialog, exportDialog, shareDialog } from './dialogs.js'
import { enter, leave, fade, shift, later } from './motion.js'

export { prepare } from './panels.js'

const base = () => `<main class="stage"></main><header class="bar"></header><div class="share"></div><nav class="dock"><div class="tools"></div><div class="paint"></div><h2 class="name"></h2></nav><div class="ctx empty"></div><div class="zoom"></div><aside class="rail"><div class="users"></div><div class="tabs"></div><div class="phases"></div><div class="plan" hidden></div><div class="chat" hidden>${chatPanel()}</div><div class="adjust" hidden></div><ul class="layers" hidden></ul></aside>`
const needs = [['stage', 'main'], ['bar', 'header'], ['share'], ['tools'], ['paint'], ['name', 'h2'], ['ctx'], ['zoom'], ['users'], ['tabs'], ['phases'], ['plan'], ['chat'], ['adjust'], ['layers', 'ul'], ['invite'], ['presenter'], ['toast'], ['file', 'input']]
const shellOf = () => {
  const s = ui.shell
  const made = [s.editorShell, s.editor, s.shell, s.default].find(Boolean)
  const html = typeof made === 'function' ? made({ chat: chatPanel(), presenter: presenterPanel() }) : made
  return typeof html === 'string' && html.includes('stage') ? html : base()
}

let clip = null
const narrow = matchMedia('(max-width: 760px)')

export const editor = (root, saved, image) => {
  const doc = new Doc(saved)
  const frame = document.createElement('div')
  root.replaceChildren(frame)
  let mode
  let tab = 'phases'
  let drawer = ''
  let wanted = 'image'
  let talk = []
  let unread = 0
  let showing = null
  let following = null
  let toastTimer
  let sheet = null
  const $ = s => frame.querySelector(s)
  const $$ = s => frame.querySelectorAll(s)
  const session = { id: saved.id, doc, live: null }
  const first = () => doc.items.find(i => i.type === 'image')
  const here = () => ({ ph: board.phase, on: board.focus })
  const presenting = () => frame.classList.contains('present')
  const pane = () => mode === 'strat' ? tab : drawer

  const clear = () => {
    const pad = [0, 0, 0, 0]
    if (presenting() || !board.el.isConnected) return pad
    const s = board.el.getBoundingClientRect()
    if (!s.width || !s.height) return pad
    for (const n of $$('.bar, .rail, .dock, .drawer')) {
      if (n.hidden || n.contains(board.el)) continue
      const r = n.getBoundingClientRect()
      const x = Math.min(r.right, s.right) - Math.max(r.left, s.left)
      const y = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top)
      if (x <= 0 || y <= 0) continue
      if (y >= s.height * 0.85 && x < s.width * 0.5) {
        if (r.left + r.width / 2 < s.left + s.width / 2) pad[3] = Math.max(pad[3], r.right - s.left)
        else pad[1] = Math.max(pad[1], s.right - r.left)
      } else if (x >= s.width * 0.85 && y < s.height * 0.5) {
        if (r.top + r.height / 2 < s.top + s.height / 2) pad[0] = Math.max(pad[0], r.bottom - s.top)
        else pad[2] = Math.max(pad[2], s.bottom - r.top)
      }
    }
    return pad
  }

  const board = new Board(doc, {
    select: () => {
      session.live?.picked([...board.sel])
      panels()
    },
    tool: () => panels(),
    phase: () => refresh(),
    view: () => follow(),
    menu: e => menu(e),
    open: id => { location.hash = `#/b/${doc.board.id}/${id}` },
    cursor: p => session.live?.cursor(p[0], p[1], here()),
    drag: list => session.live?.drag(list, here()),
    ping: (p, color) => session.live?.say({ t: 'ping', x: p[0], y: p[1], color, ...here() }),
    run: t => frame.style.setProperty('--run', t),
    presenting,
    clear,
    inset: () => presenting() ? [0, 0, 0, 0] : mode === 'strat' ? [28, 28, 28, 28] : narrow.matches ? [124, 12, 124, 12] : [76, 30, 84, 84]
  })

  const toast = text => {
    const t = $('.toast')
    t.textContent = text
    t.classList.add('on')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => t.classList.remove('on'), 3500)
  }

  const fill = (sel, html) => {
    const node = $(sel)
    if (!node || node.was === html) return false
    const live = document.activeElement
    const inside = node.contains(live)
    if (inside && live.tagName === 'TEXTAREA') return false
    const key = inside && ['live', 'image', 'act', 'title'].map(k => live.dataset[k] && `[data-${k}="${live.dataset[k]}"]`).find(Boolean)
    const top = node.scrollTop
    node.innerHTML = html
    node.was = html
    node.scrollTop = top
    if (key) node.querySelector(key)?.focus({ preventScroll: true })
    return true
  }

  const target = () => {
    const picked = [...board.sel].map(id => doc.item(id)).filter(i => i && i.type !== 'image')
    if (picked.length) return picked[0].color || affiliations[picked[0].aff]?.color
    if (board.tool === 'sym') return board.style.symColor || affiliations[board.style.aff].color
    if (board.tool === 'note') return board.style.note
    return board.style.color
  }

  let going = null
  const strip = (html, picked) => {
    const ctx = $('.ctx')
    const none = !html.trim()
    const shown = !ctx.classList.contains('empty')
    if (none && shown) {
      if (going) return
      going = leave(ctx, 120, () => {
        going = null
        fill('.ctx', '')
        ctx.classList.remove('picked')
        ctx.classList.add('empty')
        ctx.hidden = true
        panels()
      })
      return
    }
    if (going && !none) {
      going.stop()
      going = null
    }
    if (going) return
    fill('.ctx', html)
    ctx.classList.toggle('picked', picked)
    ctx.classList.toggle('empty', none)
    ctx.hidden = none
    if (!shown && !none) {
      follow()
      enter(ctx, 180)
    }
  }

  const panels = () => {
    if (!mode) return
    const list = tools.filter(([id]) => id !== 'crop' && (!doc.locked || ['select', 'hand', 'ping'].includes(id)))
    if (fill('.tools', `<i class="mark"></i>${list.map(([id, name, key]) => button(`tool:${id}`, name, id, { key, on: board.tool === id })).join('')}`)) markAt = null
    slide()
    const picked = board.sel.size > 0
    strip(picked ? selectPanel(board) : doc.locked ? '' : toolPanel(board), picked)
    fill('.paint', doc.locked ? '' : colors(target()))
    const name = $('.name')
    if (name) name.textContent = picked ? 'Selection' : tools.find(t => t[0] === board.tool)[1]
    if (mode === 'strat' && tab === 'layers') fill('.layers', layerPanel(board))
    follow()
  }

  let markAt = null
  const slide = () => {
    const mark = $('.tools .mark')
    const on = $('.tools .on')
    if (!mark) return
    if (!on || !on.offsetParent) {
      mark.style.opacity = 0
      markAt = null
      return
    }
    mark.style.opacity = ''
    const to = `translate(${on.offsetLeft}px,${on.offsetTop}px)`
    Object.assign(mark.style, { width: `${on.offsetWidth}px`, height: `${on.offsetHeight}px`, transform: to })
    if (markAt && markAt !== to) mark.animate([{ transform: markAt }, { transform: to }], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' })
    markAt = to
  }

  const bar = () => {
    const b = doc.board
    const strat = mode === 'strat'
    const images = doc.items.filter(i => i.type === 'image')
    const state = { strat, locked: doc.locked, title: b.title, star: b.star, past: doc.past.length, future: doc.future.length, images, focus: board.focus, live: session.live, pane: pane(), unread }
    fill('.bar', barPanel(state))
    fill('.share', sharePanel(state))
  }

  const refresh = () => {
    if (!mode) return
    const b = doc.board
    const at = board.phase
    const strat = mode === 'strat'
    const on = !!board.playing
    const open = pane()
    bar()
    frame.classList.toggle('playing', on)
    frame.classList.toggle('opened', !strat && !!drawer)
    frame.dataset.pane = open
    fill('.users', usersPanel(session.live?.people || []))
    fill('.tabs', tabsPanel(strat ? panes.strat : panes.miro, open, unread))
    if (fill('.phases', phasePanel(b.phases, { locked: doc.locked }))) watch()
    for (const p of $$('.phases [data-act=play], .presenter [data-act=play]')) {
      p.innerHTML = icon(on ? 'pause' : 'play')
      p.setAttribute('aria-label', on ? 'Pause' : 'Play')
    }
    $$('.phases [data-phase]').forEach(s => {
      const n = Number(s.dataset.phase)
      s.classList.toggle('on', n === at)
      s.querySelector('[data-act^="go:"]')?.setAttribute('aria-pressed', n === at)
    })
    const sets = { phases: '.phases', order: '.plan', chat: '.chat', image: '.adjust', layers: '.layers' }
    for (const [name, sel] of Object.entries(sets)) {
      const node = $(sel)
      if (!node) continue
      const show = name === 'phases' ? !strat || open === 'phases' : open === name
      if (node.hidden === show) {
        node.hidden = !show
        if (show) fade(node, 160)
      }
    }
    if (open === 'order') fill('.plan', orderPanel(b, at, doc.locked))
    if (strat && open === 'image') fill('.adjust', board.focus ? imagePanel(doc.item(board.focus), doc.locked) : '')
    if (strat && open === 'layers') fill('.layers', layerPanel(board))
    for (const t of $$('.task')) t.classList.toggle('on', Number(t.dataset.phase) === at)
    $('.presenter strong').textContent = b.phases[at].name
    panels()
    beam()
    shots()
  }

  const dirty = new Set()
  const seen = new IntersectionObserver(list => {
    for (const e of list) e.target.seen = e.isIntersecting
    if (list.some(e => e.isIntersecting && dirty.has(e.target))) shots(true)
  })
  const watch = () => {
    seen.disconnect()
    dirty.clear()
    $$('.phases canvas').forEach(c => {
      dirty.add(c)
      seen.observe(c)
    })
  }
  const paintShots = all => {
    if (board.act || board.tween) return shots(all)
    const now = { ...doc.board, items: doc.items }
    $$('.phases canvas').forEach((c, n) => {
      if (!all && n < board.phase) return
      if (!c.seen) return dirty.add(c)
      dirty.delete(c)
      thumb(c, now, n, { focus: board.focus })
    })
  }
  const soon = later(() => paintShots(true), 60)
  const slow = later(() => paintShots(false), 700)
  const shots = all => all ? soon() : slow()

  const follow = () => {
    if (!mode) return
    const pct = `${Math.round(board.view.z * 100)}%`
    if (!$('.zoom .pct')) fill('.zoom', zoomPanel())
    if ($('.zoom .pct').textContent !== pct) $('.zoom .pct').textContent = pct
    beam()
    place()
  }

  const place = () => {
    const ctx = $('.ctx')
    if (!ctx) return
    ctx.style.top = ''
    if (!board.sel.size || presenting() || ctx.hidden) return
    const all = [...board.sel].map(id => doc.item(id)).map(i => i && board.pts(i) && bounds(i, board.pts(i))).filter(Boolean)
    if (!all.length) return
    const { x, y, z } = board.view
    const f = frame.getBoundingClientRect()
    const s = board.el.getBoundingClientRect()
    const l = Math.min(...all.map(b => b.x)) * z + x + s.left - f.left
    const r = Math.max(...all.map(b => b.x + b.w)) * z + x + s.left - f.left
    const t = Math.min(...all.map(b => b.y)) * z + y + s.top - f.top
    const d = Math.max(...all.map(b => b.y + b.h)) * z + y + s.top - f.top
    const c = ctx.getBoundingClientRect()
    const box = { l: c.left - f.left, r: c.right - f.left, t: c.top - f.top, d: c.bottom - f.top }
    if (box.r < l - 8 || box.l > r + 8 || box.d < t - 8 || box.t > d + 8) return
    const below = d + 16
    const above = t - c.height - 16
    if (below + c.height < f.height - 76) ctx.style.top = `${below}px`
    else if (above > 8) ctx.style.top = `${above}px`
  }

  const beam = () => { if (presenting()) session.live?.show({ live: true, play: !!board.playing, view: board.camera(), ...here() }) }

  const build = () => {
    frame.className = 'editor'
    frame.innerHTML = shellOf()
    for (const [name, tag = 'div'] of needs) {
      if ($(`.${name}`)) continue
      const node = document.createElement(tag)
      node.className = name
      if (name === 'file') Object.assign(node, { type: 'file', accept: 'image/*', hidden: true })
      if (['invite', 'presenter'].includes(name)) node.hidden = true
      if (name === 'toast') node.setAttribute('role', 'status')
      const home = ['plan', 'chat', 'adjust', 'layers', 'phases', 'tabs', 'users'].includes(name) && $('.rail')
      ;(home || frame).append(node)
    }
    if (!$('.chat form')) $('.chat').innerHTML = chatPanel()
    if (!$('.presenter strong')) $('.presenter').innerHTML = presenterPanel()
    if (!$('.ctx').innerHTML.trim()) $('.ctx').classList.add('empty')
    $('.ctx').hidden = true
    $('.stage').prepend(board.el)
    $('.stage').style.viewTransitionName = 'stage'
    const rail = $('.rail')
    if (rail) rail.style.viewTransitionName = 'rail'
    const dock = $('.dock')
    if (dock) dock.style.viewTransitionName = 'dock'
    recount()
  }

  const dress = next => {
    if (mode === next) return
    mode = next
    frame.classList.toggle('miro', next === 'miro')
    frame.classList.toggle('strat', next === 'strat')
    frame.dataset.mode = next
    markAt = null
  }

  const empty = () => {
    const none = mode === 'strat' && !board.focus
    let box = $('.landing')
    if (none && !box) {
      box = document.createElement('div')
      box.className = 'landing'
      box.innerHTML = doc.locked ? '' : button('tool:image', 'Add image', 'image', { text: true, cls: 'primary' })
      $('.stage').append(box)
    } else if (!none) box?.remove()
  }

  session.look = (id, time = 420) => {
    const wants = id && doc.item(id)?.type === 'image' ? id : null
    if (following && !session.led) following = null
    session.led = false
    const next = id ? 'strat' : 'miro'
    const fresh = !session.seen
    session.seen = true
    const go = () => {
      dress(next)
      if (presenting()) present(false)
      board.look(wants, fresh ? 0 : time)
      empty()
      refresh()
      watch()
      shots(true)
    }
    if (mode && mode !== next) shift(go)
    else go()
  }

  const shut = () => {
    const m = $('.menu')
    if (!m || m.classList.contains('out')) return
    m.classList.add('out')
    setTimeout(() => m.remove(), 90)
  }
  const menu = e => {
    $('.menu')?.remove()
    const m = document.createElement('div')
    m.className = 'menu'
    m.setAttribute('role', 'menu')
    m.innerHTML = menuPanel(board, clip)
    frame.append(m)
    const r = frame.getBoundingClientRect()
    const left = Math.max(8, Math.min(e.clientX - r.left, r.width - m.offsetWidth - 8))
    const top = Math.max(8, Math.min(e.clientY - r.top, r.height - m.offsetHeight - 8))
    Object.assign(m.style, { left: `${left}px`, top: `${top}px`, transformOrigin: `${e.clientX - r.left - left}px ${e.clientY - r.top - top}px` })
    m.querySelector('button:not(:disabled)')?.focus({ focusVisible: false })
  }

  const lift = () => {
    clip = { items: board.lift(), board: doc.board.id }
    return 'phaseline:' + JSON.stringify(clip)
  }
  const land = async data => {
    if (doc.locked) return
    const items = cleanClip(data?.items)
    for (const i of items) {
      const key = i.src?.startsWith('asset:') && i.src.slice(6)
      if (key && !await blobOf(i.src, 0, doc.board.files).catch(() => null)) return toast('That image is not on this device')
    }
    board.paste(items)
  }

  const put = async (files, at) => {
    if (doc.locked) return
    const list = [...files].filter(f => f.type.startsWith('image/'))
    if (!list.length) return
    const none = !first()
    const c = at || board.camera()
    const made = []
    const wide = Math.ceil(Math.sqrt(list.length))
    let start
    let spot
    let low = -Infinity
    for (const file of list) {
      try {
        const { src, w, h } = await addAsset(file)
        const s = 1600 / w
        if (!made.length) {
          const all = doc.items.filter(i => i.type === 'image').map(i => box(i.k[0]))
          start = all.length && (mode === 'strat' || !at) ? [Math.max(...all.map(b => b.x + b.w)) + 120, Math.min(...all.map(b => b.y))] : all.length || at ? [c[0] - 800, c[1] - h * s / 2] : [0, 0]
          spot = start
        } else if (made.length % wide) spot = [spot[0] + 1720, spot[1]]
        else spot = [start[0], low + 120]
        low = Math.max(low, spot[1] + h * s)
        const item = { type: 'image', src, label: file.name?.replace(/\.[^.]+$/, '').slice(0, 40) || 'Image', light: 1, contrast: 1, tone: 1, grid: 0, k: { 0: [spot, [spot[0] + w * s, spot[1] + h * s]] } }
        doc.put(item)
        made.push(item.id)
        } catch {
        toast('That image could not be read')
      }
    }
    if (!made.length) return
    doc.commit(made.length > 1 ? `Added ${made.length} images` : 'Added an image')
    if (mode === 'strat') location.hash = `#/b/${doc.board.id}/${made[0]}`
    else {
      board.setTool('select')
      board.select(made)
      if (none || !at) board.fit(350)
    }
  }

  const choose = kind => {
    wanted = kind
    const f = $('.file')
    f.value = ''
    f.multiple = kind === 'image'
    f.click()
  }

  const present = async on => {
    if (on === presenting()) return
    if (on && following) unfollow()
    frame.classList.toggle('present', on)
    $('.presenter').hidden = !on
    board.select([])
    board.setTool('select')
    if (on) await frame.requestFullscreen?.().catch(() => {})
    else {
      session.live?.say({ t: 'show', live: false, view: null, ...here() })
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    }
    requestAnimationFrame(() => {
      const v = doc.board.phases[board.phase].view
      board.fly(on && v && !board.focus ? board.aim(v) : board.framing(), 300)
      if (on) refresh()
    })
  }

  const invite = () => {
    const pill = $('.invite')
    pill.hidden = !showing
    if (showing) pill.innerHTML = following ? `<span>${esc(showing.name)}</span><button type="button" data-act="unfollow">Leave</button>` : `<span>${esc(showing.name)} is presenting</span><button type="button" class="primary" data-act="follow">Join</button>`
  }
  const unfollow = () => {
    following = null
    invite()
  }
  const track = m => {
    if (board.focus !== m.on) {
      session.led = true
      history.replaceState(null, '', `#/b/${doc.board.id}${m.on ? `/${m.on}` : ''}`)
      session.look(m.on, 300)
    }
    if (board.phase !== m.ph) board.go(m.ph, { glide: m.play })
    if (m.view) board.fly(board.aim(m.view), 90)
  }

  const recount = () => {
    const ol = $('.chat ol')
    if (!ol) return
    ol.innerHTML = talk.slice(-100).map(m => `<li><b style="--c:${m.color}">${esc(m.name)}</b> ${esc(m.text)}</li>`).join('')
    ol.scrollTop = ol.scrollHeight
  }
  const said = m => {
    talk.push({ name: m.name, text: m.text, color: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#fff' })
    if (talk.length > 100) talk.shift()
    recount()
    if (pane() !== 'chat') {
      unread++
      refresh()
    }
  }

  const connect = () => {
    session.live?.close()
    session.live = null
    doc.locked = false
    if (!doc.board.live) {
      board.setPeers([])
      return refresh()
    }
    if (!doc.board.live.key) doc.locked = true
    let fresh = !doc.items.length
    session.live = new Live(doc, doc.board.live, prefs.name || 'Guest', {
      status: () => bar(),
      people: list => {
        board.setPeers(list, session.live?.me?.id)
        if (showing && !list.some(p => p.id === showing.id)) {
          showing = following = null
          invite()
        }
        refresh()
        sheet?.update?.()
      },
      begin: m => {
        talk = m.chat.map(c => ({ ...c, color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#fff' }))
        recount()
        if (fresh && doc.items.length) {
          fresh = false
          const map = first()
          if (prefs.ui === 'strat' && map && !board.focus) location.replace(`#/b/${doc.board.id}/${map.id}`)
          else board.fit()
        }
        board.render()
        refresh()
      },
      cursor: m => board.peer(m),
      picked: m => {
        const p = board.peers.get(m.id)
        if (p) p.ids = m.ids
        board.outline()
      },
      drag: m => m.ph === board.phase && board.haunt(m.list),
      ping: m => m.ph === board.phase && (!board.focus || m.on === board.focus) && board.ping([m.x, m.y], m.color),
      chat: said,
      show: m => {
        showing = m.live ? m : null
        if (!m.live && following === m.id) following = null
        invite()
        if (following === m.id) track(m)
      },
      end: () => {
        doc.board.live = undefined
        doc.locked = false
        session.live = null
        doc.flush()
        board.setPeers([])
        toast('Sharing has stopped')
        refresh()
      },
      full: () => toast('This board is full'),
      failed: () => toast('An image could not be shared')
    })
    refresh()
  }

  const recolor = c => {
    if (board.sel.size) {
      for (const id of board.sel) if (doc.item(id).type !== 'image') doc.set(doc.item(id), { color: c })
      board.render(board.sel)
      return true
    }
    if (board.tool === 'sym') board.style.symColor = c
    else if (board.tool === 'note') board.style.note = c
    else board.style.color = c
    return false
  }

  const tune = (key, value) => {
    if (key === 'span') return board.span(value)
    if (['color', 'symcolor', 'notecolor'].includes(key)) return recolor(value)
    if (board.sel.size) {
      for (const id of board.sel) doc.set(doc.item(id), { [key]: value })
      board.render(board.sel)
    } else board.style[key] = value
  }

  const toggle = key => {
    const picked = [...board.sel].map(id => doc.item(id))
    const on = !picked.every(i => i[key])
    for (const i of picked) doc.set(i, { [key]: on || undefined })
    doc.commit(`${on ? 'Locked' : 'Unlocked'} ${key === 'lockSize' ? 'size' : 'position'}`)
  }

  const phases = list => doc.setMeta('phases', list)

  const open = value => {
    if (mode === 'strat') tab = value
    else drawer = drawer === value || !panes.miro.includes(value) ? '' : value
    if (pane() === 'chat') {
      unread = 0
      requestAnimationFrame(() => $('.chat input')?.focus({ preventScroll: true }))
    }
    refresh()
    if (pane() === 'phases') shots(true)
  }

  const act = (name, value) => {
    const n = Number(value)
    if (name !== 'play') board.settle()
    const b = doc.board
    const item = value && doc.item(value)
    const focus = board.focus && doc.item(board.focus)
    const does = {
      finish: () => board.close(),
      unpoint: () => board.unpoint(),
      clip: () => lift(),
      cut: () => {
        lift()
        doc.remove([...board.sel])
      },
      paste: () => land(clip),
      all: () => board.select(doc.items.filter(i => !i.lockPos && !i.hide && i.id !== board.focus && board.shown(i) && board.pts(i)).map(i => i.id)),
      group: () => board.group(true),
      ungroup: () => board.group(false),
      tool: () => value === 'image' ? choose('image') : board.setTool(value),
      color: () => recolor(value) && doc.commit('Changed color'),
      symcolor: () => recolor(value) && doc.commit('Changed color'),
      notecolor: () => recolor(value) && doc.commit('Changed color'),
      unit: () => { board.style.unit = value },
      aff: () => Object.assign(board.style, { aff: value, symColor: null }),
      graphic: () => { board.style.tac = value },
      undo: () => doc.undo(),
      redo: () => doc.redo(),
      star: () => {
        b.star = !b.star
        doc.save()
        bar()
      },
      history: () => historyDialog(doc, board.phase, board.focus),
      export: () => exportDialog(doc, board.phase, board.focus, board.ctx({}).sight),
      share: () => {
        sheet = shareDialog(session, connect)
        sheet.addEventListener('close', () => { sheet = null })
      },
      whole: () => { location.hash = `#/b/${b.id}` },
      open: () => { location.hash = `#/b/${b.id}/${[...board.sel][0]}` },
      present: () => present(!presenting()),
      follow: () => {
        following = showing.id
        invite()
        track(showing)
      },
      unfollow,
      pane: () => open(value),
      drawer: () => open(value),
      tab: () => open(value === 'slides' ? 'phases' : value),
      go: () => board.go(n, { jump: !board.focus }),
      jump: () => board.go(n, { jump: !board.focus }),
      prev: () => board.go(board.phase - 1, { jump: !board.focus }),
      next: () => board.go(board.phase + 1, { jump: !board.focus, glide: presenting() }),
      play: () => board.play(),
      setview: () => {
        phases(b.phases.map((p, i) => i === n ? { ...p, view: board.camera() } : p))
        doc.commit(`Set view for ${b.phases[n].name}`)
        toast(`View saved for ${b.phases[n].name}`)
      },
      addphase: () => {
        phases([...b.phases, { id: uid(), name: `Phase ${b.phases.length + 1}`, task: '', view: null }])
        doc.commit('Added a phase')
        board.go(b.phases.length - 1)
      },
      drop: () => {
        for (const i of doc.items) {
          if (i.type === 'image') continue
          if (i.only === n) {
            doc.touch(i.id)
            doc.map.delete(i.id)
            continue
          }
          const k = {}
          for (const key of Object.keys(i.k).map(Number).sort((x, y) => x - y)) k[key > n || (key === n && n === b.phases.length - 1) ? Math.max(0, key - 1) : key] ??= i.k[key]
          doc.set(i, { k, only: i.only > n ? i.only - 1 : i.only })
        }
        doc.list = null
        phases(b.phases.filter((_, i) => i !== n))
        doc.commit('Deleted a phase')
      },
      fit: () => board.fit(220),
      in: () => board.zoom(1.25),
      out: () => board.zoom(0.8),
      actual: () => board.zoom(1 / board.view.z),
      lockSize: () => toggle('lockSize'),
      lockPos: () => toggle('lockPos'),
      copy: () => board.copy(),
      front: () => board.order(true),
      behind: () => board.order(false),
      delete: () => doc.remove([...board.sel]),
      height: () => choose('height'),
      swap: () => choose('swap'),
      uncrop: () => board.crop(null),
      plain: () => {
        doc.set(focus, { light: 1, contrast: 1, tone: 1, grid: 0 })
        doc.commit('Reset the image look')
      },
      layer: () => {
        if (board.tool !== 'select') board.setTool('select')
        if (!item.hide) board.select([value])
      },
      hide: () => {
        doc.set(item, { hide: !item.hide || undefined })
        doc.commit(item.hide ? 'Hid an object' : 'Showed an object')
        board.render()
      },
      pin: () => {
        doc.set(item, { lockPos: !item.lockPos || undefined })
        doc.commit(item.lockPos ? 'Locked position' : 'Unlocked position')
      }
    }
    does[name]?.()
    panels()
  }

  frame.addEventListener('click', e => {
    const b = e.target.closest('[data-act]')
    if (!b) return
    const [name, ...rest] = b.dataset.act.split(':')
    shut()
    act(name, rest.join(':'))
  })
  frame.addEventListener('pointerdown', e => { if (!e.target.closest('.menu')) shut() }, true)
  frame.addEventListener('input', e => {
    const t = e.target
    const key = t.dataset.live || t.dataset.image
    if (!key || t.tagName === 'SELECT' || t.type === 'checkbox') return
    const v = t.type === 'range' ? Number(t.value) : t.value
    if (t.dataset.image) {
      doc.set(doc.item(board.focus), { [key]: v })
      board.render(new Set([board.focus]))
    } else tune(key, v)
    const out = t.parentElement.querySelector('output')
    if (out) out.textContent = ['fill', 'light', 'contrast', 'tone'].includes(key) ? `${Math.round(v * 100)}%` : key === 'grid' ? v || 'Off' : v >= 100 ? Math.round(v) : Math.round(v * 10) / 10
  })
  frame.addEventListener('change', async e => {
    const t = e.target
    const d = t.dataset
    if (d.which !== undefined) location.hash = `#/b/${doc.board.id}/${t.value}`
    else if (d.live) {
      if (t.tagName === 'SELECT') tune(d.live, t.value)
      if (t.type === 'checkbox') tune(d.live, t.checked)
      doc.commit(t.type === 'color' ? 'Changed color' : d.live === 'label' ? 'Renamed an object' : 'Changed style')
      panels()
    } else if (d.image) doc.commit(d.image === 'label' ? 'Renamed an image' : 'Adjusted the image')
    else if (d.order) {
      doc.setMeta(`order.${d.order}`, t.value.slice(0, 12000))
      doc.commit('Edited the order')
    } else if (d.task) {
      phases(doc.board.phases.map((p, i) => i === Number(d.task) ? { ...p, task: t.value.slice(0, 8000) } : p))
      doc.commit('Edited the order')
    } else if (d.title === '1') {
      doc.setMeta('title', t.value.trim() || 'Untitled')
      doc.commit('Renamed the board')
    } else if (d.title) {
      phases(doc.board.phases.map((p, i) => i === Number(d.title.slice(1)) ? { ...p, name: t.value.trim() || 'Phase' } : p))
      doc.commit('Renamed a phase')
    } else if (t.classList.contains('file') && t.files.length) {
      if (wanted === 'image') return put(t.files)
      const on = doc.item(board.focus || doc.item([...board.sel][0])?.on)
      if (!on) return
      try {
        const got = await addAsset(t.files[0], wanted === 'height' ? { most: 640, exact: true } : {})
        if (wanted === 'height') {
          doc.set(on, { height: got.src.slice(6) })
          doc.commit('Added a heightmap')
        } else {
          const b = box(on.k[0])
          doc.set(on, { src: got.src, crop: undefined, k: { 0: [[b.x, b.y], [b.x + b.w, b.y + b.w * got.h / got.w]] } })
          doc.commit('Replaced the image')
          board.reload(on.id)
          board.fit(200)
        }
      } catch {
        toast('That image could not be read')
      }
    }
  })
  frame.addEventListener('submit', e => {
    e.preventDefault()
    const input = e.target.querySelector('input')
    const text = input.value.trim()
    if (!text) return
    if (session.live) session.live.chat(text)
    else said({ name: prefs.name || 'You', text, color: '#ffd23f' })
    input.value = ''
  })
  frame.addEventListener('dragover', e => e.preventDefault())
  frame.addEventListener('drop', e => {
    e.preventDefault()
    put(e.dataTransfer.files, board.at(e))
  })

  const typing = t => t.closest?.('input:not([type=range]):not([type=checkbox]), textarea, select, dialog')
  const keys = e => {
    if (document.querySelector('dialog[open]') || typing(e.target)) return
    const k = e.key.toLowerCase()
    const mod = e.ctrlKey || e.metaKey
    const run = fn => {
      e.preventDefault()
      fn()
    }
    if ($('.menu')) {
      const all = [...$('.menu').querySelectorAll('button:not(:disabled)')]
      const at = all.indexOf(document.activeElement)
      if (k === 'escape') return run(() => {
        shut()
        board.el.focus()
      })
      if (k === 'arrowdown') return run(() => all[(at + 1) % all.length].focus())
      if (k === 'arrowup') return run(() => all.at(at - 1).focus())
    }
    if (k === ' ' && !e.target.closest('button, a')) return run(() => { board.space = true })
    if (presenting()) {
      if (k === 'escape') present(false)
      if (k === 'arrowright') run(() => act('next'))
      if (k === 'arrowleft') run(() => act('prev'))
      return
    }
    if (!mod && (k === '=' || k === '+')) return run(() => board.zoom(1.25))
    if (!mod && k === '-') return run(() => board.zoom(0.8))
    if (!mod && k === '0') return run(() => board.fit(220))
    if (k === 'pagedown') return run(() => act('go', board.phase + 1))
    if (k === 'pageup') return run(() => act('go', board.phase - 1))
    if (!doc.locked) {
      if (board.corners && ((mod && k === 'z') || k === 'backspace')) return run(() => board.unpoint())
      if (mod && k === 'g' && board.sel.size) return run(() => board.group(!e.shiftKey))
      if (mod && k === 'z') return run(() => e.shiftKey ? doc.redo() : doc.undo())
      if (mod && k === 'y') return run(() => doc.redo())
      if (mod && k === 'd' && board.sel.size) return run(() => board.copy())
      if ((k === 'delete' || k === 'backspace') && board.sel.size) return run(() => doc.remove([...board.sel]))
      if (k === 'enter' && board.corners) return run(() => board.close())
      const step = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k]
      if (step && board.sel.size && e.target === board.el) return run(() => board.nudge(step[0] * (e.shiftKey ? 20 : 2), step[1] * (e.shiftKey ? 20 : 2)))
    }
    if (mod && k === 'a') return run(() => {
      if (board.tool !== 'select') board.setTool('select')
      act('all')
    })
    if (mod || e.altKey) return
    if (k === 'enter' && board.sel.size === 1 && !board.focus && doc.item([...board.sel][0]).type === 'image') return run(() => act('open'))
    if (k === 'escape') return run(() => {
      if (board.corners) return board.close()
      board.sketch('')
      board.act = null
      board.setTool('select')
      board.select([])
    })
    const tool = tools.find(t => t[2].toLowerCase() === k)
    if (tool && (tool[0] !== 'crop' || board.focus) && (tool[0] !== 'image' || !doc.locked)) run(() => act('tool', tool[0]))
  }
  const release = e => { if (e.key === ' ') board.space = false }
  const busy = e => typing(e.target) || document.querySelector('dialog[open]')
  const paste = e => {
    if (busy(e)) return
    const text = e.clipboardData.getData('text/plain')
    if (text.startsWith('phaseline:')) {
      try {
        land(JSON.parse(text.slice(10)))
      } catch {}
    } else put(e.clipboardData.files, board.cursor)
  }
  const copy = e => {
    if (busy(e) || !board.sel.size || doc.locked) return
    e.preventDefault()
    e.clipboardData.setData('text/plain', lift())
    if (e.type === 'cut') doc.remove([...board.sel])
  }
  const flush = () => {
    document.activeElement?.blur?.()
    if (doc.saving) doc.flush()
  }
  const screen = () => { if (!document.fullscreenElement && presenting()) present(false) }
  const listen = [['keydown', keys], ['keyup', release], ['paste', paste], ['copy', copy], ['cut', copy], ['pagehide', flush]]
  for (const [type, fn] of listen) addEventListener(type, fn)
  document.addEventListener('fullscreenchange', screen)

  const stop = doc.watch(change => {
    if (change.full) return toast('Storage is full. Delete a board or an image')
    if (board.focus && !doc.item(board.focus)) {
      const next = first()
      return location.replace(`#/b/${doc.board.id}${next ? `/${next.id}` : ''}`)
    }
    refresh()
    shots(change.meta)
  })

  session.leave = () => {
    document.activeElement?.blur?.()
    stop()
    session.live?.close()
    board.destroy()
    soon.cancel()
    slow.cancel()
    seen.disconnect()
    for (const [type, fn] of listen) removeEventListener(type, fn)
    document.removeEventListener('fullscreenchange', screen)
    return doc.saving ? doc.flush() : Promise.resolve()
  }

  build()
  const lead = image || (prefs.ui === 'strat' ? first()?.id || 'new' : '')
  if (lead && lead !== image) history.replaceState(null, '', `#/b/${doc.board.id}/${lead}`)
  session.look(lead)
  if (doc.board.live) connect()
  requestAnimationFrame(() => board.fit())
  return session
}
