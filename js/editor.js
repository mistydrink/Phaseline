import { Doc, prefs, uid, cleanClip } from './store.js'
import { Board } from './board.js'
import { icon } from './icons.js'
import { affiliations } from './symbols.js'
import { bounds, esc } from './render.js'
import { still, asset } from './export.js'
import { loadHeight } from './los.js'
import { tools, button, colors, toolPanel, selectPanel, orderPanel, menuPanel } from './panels.js'
import { historyDialog, exportDialog, accessDialog } from './dialogs.js'

const shells = {
  strat: `<header class="bar"></header><div class="cols">
    <aside class="left"><div class="paint"></div><div class="tools"></div><h2 class="name"></h2><div class="ctx"></div><h2>Chat</h2><div class="chat"><ol></ol><form><input aria-label="Message" placeholder="Send a chat" maxlength="300"></form></div></aside>
    <main class="stage"><div class="zoom"></div></main>
    <aside class="right"><div class="users"></div><div class="tabs"></div><div class="phases"></div><div class="plan"></div></aside></div>`,
  miro: `<main class="stage"></main><header class="bar"></header><div class="share"></div><div class="tools"></div><div class="ctx"></div><div class="phases"></div><div class="zoom"></div><aside class="plan"></aside>`
}

let clip = null

const shrink = (src, max) => new Promise((done, fail) => {
  const img = new Image()
  img.onerror = fail
  img.onload = () => {
    const s = Math.min(1, max / Math.max(img.width, img.height))
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * s), height: Math.round(img.height * s) })
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    const png = c.toDataURL('image/png')
    const webp = c.toDataURL('image/webp', 0.85)
    done({ src: png.length < webp.length ? png : webp, w: img.width, h: img.height })
  }
  img.src = src
})

export const editor = (root, saved) => {
  const ui = prefs.ui
  const strat = ui === 'strat'
  const doc = new Doc(saved)
  const el = document.createElement('div')
  el.className = `editor ${ui}`
  el.innerHTML = shells[ui] + `<div class="presenter" hidden>${button('prev', 'Previous', 'back')}<strong></strong>${button('next', 'Next', 'next')}${button('play', 'Play', 'play')}${button('present', 'Exit', 'close')}</div><div class="toast" role="status"></div><input type="file" accept="image/*" class="file" hidden>`
  root.replaceChildren(el)
  const $ = s => el.querySelector(s)
  let tab = 'slides'
  let drawer = false
  let wanted = 'image'
  let toastTimer

  const board = new Board(doc, {
    select: () => panels(),
    tool: () => panels(),
    phase: () => refresh(),
    view: () => follow(),
    menu: e => menu(e),
    inset: () => el.classList.contains('present') || strat ? [30, 30, 30, 30] : innerWidth <= 760 ? [124, 12, 124, 12] : [76, 30, 84, 84]
  })
  board.el.dataset.tool = 'select'
  $('.stage').prepend(board.el)

  const toast = text => {
    $('.toast').textContent = text
    $('.toast').classList.add('on')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => $('.toast').classList.remove('on'), 4000)
  }

  const fill = (sel, html) => {
    const box = $(sel)
    if (!box || box.dataset.was === html) return
    const live = document.activeElement
    const inside = box.contains(live)
    if (inside && live.tagName === 'TEXTAREA') return
    const key = inside && ['live', 'act', 'title'].map(k => live.dataset[k] && `[data-${k}="${live.dataset[k]}"]`).find(Boolean)
    const top = box.scrollTop
    box.innerHTML = html
    box.dataset.was = html
    box.scrollTop = top
    if (key) box.querySelector(key)?.focus({ preventScroll: true })
  }

  const target = () => {
    const picked = [...board.sel].map(id => doc.item(id)).filter(Boolean)
    if (picked.length) return picked[0].color || affiliations[picked[0].aff]?.color
    if (board.tool === 'sym') return board.style.symColor || affiliations[board.style.aff].color
    if (board.tool === 'note') return board.style.note
    return board.style.color
  }

  const panels = () => {
    fill('.tools', tools.map(([id, name, key]) => button(`tool:${id}`, name, id, { key, on: board.tool === id })).join(''))
    const picked = board.sel.size > 0
    const html = picked ? selectPanel(board, board.field) : toolPanel(board, board.field)
    fill('.ctx', html)
    $('.ctx').classList.toggle('picked', picked)
    $('.ctx').classList.toggle('empty', !html)
    if (strat) {
      fill('.paint', colors(target()))
      $('.name').textContent = picked ? 'Selection' : tools.find(t => t[0] === board.tool)[1]
    }
    follow()
  }

  const bar = () => {
    const b = doc.board
    const title = `<input class="title" data-title="1" aria-label="Board name" value="${esc(b.title)}" maxlength="80" size="${Math.max(8, Math.min(28, b.title.length))}">`
    const steps = button('undo', 'Undo', 'undo', { key: 'Ctrl+Z', off: !doc.past.length }) + button('redo', 'Redo', 'redo', { key: 'Ctrl+Y', off: !doc.future.length })
    const star = button('star', 'Star', 'star', { on: b.star, cls: 'star' })
    const work = button('history', 'History', 'history', { text: strat }) + button('export', 'Export', 'download', { text: strat })
    if (strat) fill('.bar', `<a href="#/boards" class="link">${icon('back')}<span>Home</span></a>${work}${button('present', 'Present', 'play', { text: true })}<i></i>${steps}<i></i>${star}${title}<b></b>${button('access', 'Access', 'lock', { text: true })}${button('layout', 'Miro layout', 'layout', { text: true })}`)
    else {
      fill('.bar', `<a href="#/boards" class="link" aria-label="Boards">${icon('back')}</a>${title}${star}<i></i>${steps}`)
      fill('.share', `${work}${button('order', 'Order', 'order', { text: true, on: drawer })}${button('layout', 'StratSketch layout', 'layout')}${button('access', 'Access', 'lock', { text: true })}${button('present', 'Present', 'present', { text: true, cls: 'primary' })}`)
    }
  }

  const refresh = () => {
    const b = doc.board
    const at = board.phase
    bar()
    const on = !!board.playing
    const play = button('play', on ? 'Pause' : 'Play', on ? 'pause' : 'play', { text: !strat, off: b.phases.length < 2 })
    const add = button('addphase', 'Add', 'plus', { text: strat })
    if (strat) {
      fill('.users', `<h2>Users (1)</h2><ul><li>You</li></ul>`)
      fill('.tabs', `<button type="button" data-act="tab:slides" class="${tab === 'slides' ? 'on' : ''}" aria-pressed="${tab === 'slides'}">Slides</button><button type="button" data-act="tab:order" class="${tab === 'order' ? 'on' : ''}" aria-pressed="${tab === 'order'}">Order</button><b></b>${tab === 'slides' ? play + add : ''}`)
      $('.phases').hidden = tab !== 'slides'
      $('.plan').hidden = tab !== 'order'
      if (tab === 'slides' && !board.tween) fill('.phases', b.phases.map((p, n) => `<div class="slide${n === at ? ' on' : ''}"><button type="button" class="thumb" data-act="go:${n}" aria-label="${esc(p.name)}" aria-pressed="${n === at}">${still(b, n, { asset: asset(b) })}</button><div><input data-title="p${n}" aria-label="Slide name" value="${esc(p.name)}" maxlength="40">${b.phases.length > 1 ? button(`drop:${n}`, 'Delete slide', 'close') : ''}</div></div>`).join(''))
    } else {
      fill('.phases', play + `<i></i>` + b.phases.map((p, n) => `<button type="button" data-act="jump:${n}" class="${n === at ? 'on' : ''}" aria-pressed="${n === at}">${esc(p.name)}</button>`).join('') + add)
      $('.plan').hidden = !drawer
      el.classList.toggle('drawer', drawer)
    }
    if (strat ? tab === 'order' : drawer) fill('.plan', orderPanel(b, at))
    for (const t of el.querySelectorAll('.task')) t.classList.toggle('on', Number(t.dataset.phase) === at)
    $('.presenter strong').textContent = b.phases[at].name
    $('.presenter [data-act=play]').innerHTML = icon(on ? 'pause' : 'play')
    panels()
    if (doc.full) toast('Storage is full. Delete a board or an image')
  }

  const follow = () => {
    fill('.zoom', `${button('fit', 'Fit', 'fit')}${button('out', 'Zoom out', 'minus')}<button type="button" data-act="actual" class="pct">${Math.round(board.view.z * 100)}%</button>${button('in', 'Zoom in', 'plus')}`)
    const ctx = $('.ctx')
    if (strat || !board.sel.size || matchMedia('(max-width: 760px)').matches) {
      ctx.style.left = ctx.style.top = ''
      return
    }
    const all = [...board.sel].map(id => doc.item(id)).map(i => i && board.pts(i) && bounds(i, board.pts(i))).filter(Boolean)
    if (!all.length) return
    const { x, y, z } = board.view
    const l = Math.min(...all.map(b => b.x)) * z + x
    const r = Math.max(...all.map(b => b.x + b.w)) * z + x
    const t = Math.min(...all.map(b => b.y)) * z + y
    const d = Math.max(...all.map(b => b.y + b.h)) * z + y
    const [w, h] = [ctx.offsetWidth, ctx.offsetHeight]
    const [W, H] = [el.clientWidth - (drawer ? 380 : 0), el.clientHeight]
    const above = t - h - 54
    const top = above > 70 ? above : d + 24 + h < H - 80 ? d + 24 : 76
    ctx.style.left = `${Math.max(84, Math.min(W - w - 16, (l + r) / 2 - w / 2))}px`
    ctx.style.top = `${top}px`
  }

  const shut = () => $('.menu')?.remove()
  const menu = e => {
    shut()
    const m = document.createElement('div')
    m.className = 'menu'
    m.setAttribute('role', 'menu')
    m.innerHTML = menuPanel(board, clip)
    el.append(m)
    const r = el.getBoundingClientRect()
    m.style.left = `${Math.max(8, Math.min(e.clientX - r.left, r.width - m.offsetWidth - 8))}px`
    m.style.top = `${Math.max(8, Math.min(e.clientY - r.top, r.height - m.offsetHeight - 8))}px`
    m.querySelector('button:not(:disabled)')?.focus()
  }

  const pack = () => {
    const items = board.lift()
    const assets = {}
    for (const i of items) if (i.src?.startsWith('asset:')) assets[i.src.slice(6)] = doc.board.assets[i.src.slice(6)]
    clip = { items, assets }
    return 'phaseline:' + JSON.stringify(clip)
  }
  const unpack = data => {
    const items = cleanClip(data?.items).filter(i => !i.src?.startsWith('asset:') || doc.board.assets?.[i.src.slice(6)] || /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(data.assets?.[i.src.slice(6)]))
    for (const i of items) {
      const id = i.src?.startsWith('asset:') && i.src.slice(6)
      if (id && !doc.board.assets?.[id]) doc.board.assets = { ...doc.board.assets, [id]: data.assets[id] }
    }
    board.paste(items)
  }

  const put = async (file, at) => {
    const url = URL.createObjectURL(file)
    try {
      const { src, w, h } = await shrink(url, 1800)
      const id = uid()
      doc.board.assets = { ...doc.board.assets, [id]: src }
      const s = Math.min(1600 / w, 1.5)
      const c = at || board.camera()
      const first = !doc.board.items.length
      const item = { id: uid(), type: 'image', src: `asset:${id}`, k: { [first ? 0 : board.phase]: [[c[0] - w * s / 2, c[1] - h * s / 2], [c[0] + w * s / 2, c[1] + h * s / 2]] } }
      const under = doc.board.items.findLastIndex(i => i.type === 'image') + 1
      doc.board.items.splice(under, 0, item)
      doc.commit('Added an image')
      board.setTool('select')
      board.select([item.id])
      if (first) board.fit()
    } catch {
      toast('That image could not be read')
    }
    URL.revokeObjectURL(url)
  }

  const terrain = async src => {
    try {
      board.field = await loadHeight(src)
      return true
    } catch {
      return false
    }
  }

  const choose = kind => {
    wanted = kind
    $('.file').value = ''
    $('.file').click()
  }

  const present = async on => {
    el.classList.toggle('present', on)
    $('.presenter').hidden = !on
    board.select([])
    board.setTool('select')
    if (on) await el.requestFullscreen?.().catch(() => {})
    else if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
    requestAnimationFrame(() => {
      const v = doc.board.phases[board.phase].view
      if (on && v) {
        board.view = board.aim(v)
        board.paint()
      } else board.fit()
    })
  }

  const recolor = c => {
    if (board.sel.size) {
      for (const id of board.sel) if (doc.item(id).type !== 'image') doc.item(id).color = c
      board.render()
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
      for (const id of board.sel) doc.item(id)[key] = value
      board.render()
    } else board.style[key] = value
  }

  const toggle = key => {
    const picked = [...board.sel].map(id => doc.item(id))
    const on = !picked.every(i => i[key])
    for (const i of picked) i[key] = on
    doc.commit(`${on ? 'Locked' : 'Unlocked'} ${key === 'lockSize' ? 'size' : 'position'}`)
  }

  const act = (name, value) => {
    const n = Number(value)
    if (name !== 'play') board.settle()
    const b = doc.board
    const does = {
      finish: () => board.close(),
      unpoint: () => board.unpoint(),
      clip: () => pack(),
      cut: () => {
        pack()
        doc.remove([...board.sel])
      },
      paste: () => unpack(clip),
      all: () => board.select(doc.board.items.filter(i => !i.lockPos && board.pts(i)).map(i => i.id)),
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
        doc.commit(b.star ? 'Starred' : 'Unstarred')
      },
      history: () => historyDialog(doc, board.phase),
      export: () => exportDialog(b, board.phase, { sight: board.ctx().sight }),
      access: accessDialog,
      layout: () => {
        prefs.ui = strat ? 'miro' : 'strat'
        dispatchEvent(new HashChangeEvent('hashchange'))
      },
      present: () => present(!el.classList.contains('present')),
      order: () => {
        drawer = !drawer
        refresh()
      },
      tab: () => {
        tab = value
        refresh()
      },
      go: () => board.go(n),
      jump: () => board.go(n, true),
      prev: () => board.go(board.phase - 1, true),
      next: () => board.go(board.phase + 1, true),
      play: () => board.play(),
      setview: () => {
        b.phases[n].view = board.camera()
        doc.commit(`Set view for ${b.phases[n].name}`)
        toast(`View saved for ${b.phases[n].name}`)
      },
      addphase: () => {
        b.phases.push({ id: uid(), name: `Phase ${b.phases.length + 1}`, task: '', view: null })
        doc.commit('Added a phase')
        board.go(b.phases.length - 1)
      },
      drop: () => {
        b.phases.splice(n, 1)
        b.items = b.items.filter(i => i.only !== n).map(i => {
          const k = {}
          for (const key of Object.keys(i.k).map(Number).sort((x, y) => x - y)) k[key > n || (key === n && n === b.phases.length) ? Math.max(0, key - 1) : key] ??= i.k[key]
          return { ...i, k, only: i.only > n ? i.only - 1 : i.only }
        })
        doc.commit('Deleted a phase')
      },
      fit: () => board.fit(),
      in: () => board.zoom(1.25),
      out: () => board.zoom(0.8),
      actual: () => board.zoom(1 / board.view.z),
      lockSize: () => toggle('lockSize'),
      lockPos: () => toggle('lockPos'),
      copy: () => board.copy(),
      front: () => board.order(true),
      behind: () => board.order(false),
      delete: () => doc.remove([...board.sel]),
      height: () => choose('height')
    }
    does[name]?.()
    panels()
  }

  el.addEventListener('click', e => {
    const b = e.target.closest('[data-act]')
    if (!b) return
    const [name, ...rest] = b.dataset.act.split(':')
    shut()
    act(name, rest.join(':'))
  })
  el.addEventListener('pointerdown', e => { if (!e.target.closest('.menu')) shut() }, true)
  el.addEventListener('input', e => {
    const key = e.target.dataset.live
    if (!key || e.target.tagName === 'SELECT' || e.target.type === 'checkbox') return
    const v = e.target.type === 'range' ? Number(e.target.value) : e.target.value
    tune(key, v)
    const out = e.target.parentElement.querySelector('output')
    if (out) out.textContent = key === 'fill' ? `${Math.round(v * 100)}%` : v
  })
  el.addEventListener('change', async e => {
    const t = e.target
    if (t.dataset.live) {
      if (t.tagName === 'SELECT') tune(t.dataset.live, t.value)
      if (t.type === 'checkbox') tune(t.dataset.live, t.checked)
      doc.commit(t.type === 'color' ? 'Changed color' : t.dataset.live === 'label' ? 'Renamed an object' : 'Changed style')
      panels()
    } else if (t.dataset.order) {
      doc.board.order[t.dataset.order] = t.value
      doc.commit('Edited the order')
    } else if (t.dataset.task) {
      doc.board.phases[t.dataset.task].task = t.value
      doc.commit('Edited the order')
    } else if (t.dataset.title === '1') {
      doc.board.title = t.value.trim() || 'Untitled'
      doc.commit('Renamed the board')
    } else if (t.dataset.title) {
      doc.board.phases[Number(t.dataset.title.slice(1))].name = t.value.trim() || 'Phase'
      doc.commit('Renamed a phase')
    } else if (t.classList.contains('file') && t.files[0]) {
      if (wanted === 'image') return put(t.files[0])
      const url = URL.createObjectURL(t.files[0])
      if (await terrain(url)) {
        doc.board.height = board.field.src
        doc.commit('Added a heightmap')
        board.render()
        panels()
      } else toast('That heightmap could not be read')
      URL.revokeObjectURL(url)
    }
  })
  $('.chat form')?.addEventListener('submit', e => {
    e.preventDefault()
    const input = e.target.firstElementChild
    if (!input.value.trim()) return
    const li = document.createElement('li')
    li.textContent = input.value
    $('.chat ol').append(li)
    li.scrollIntoView({ block: 'nearest' })
    input.value = ''
  })
  el.addEventListener('dragover', e => e.preventDefault())
  el.addEventListener('drop', e => {
    e.preventDefault()
    const f = [...e.dataTransfer.files].find(x => x.type.startsWith('image/'))
    if (f) put(f, board.at(e))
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
    if (board.corners && ((mod && k === 'z') || k === 'backspace')) return run(() => board.unpoint())
    if (mod && k === 'g' && board.sel.size) return run(() => board.group(!e.shiftKey))
    if (mod && k === 'z') return run(() => e.shiftKey ? doc.redo() : doc.undo())
    if (mod && k === 'y') return run(() => doc.redo())
    if (mod && k === 'd' && board.sel.size) return run(() => board.copy())
    if (mod && k === 'a') return run(() => {
      if (board.tool !== 'select') board.setTool('select')
      act('all')
    })
    if (mod || e.altKey) return
    if (k === ' ' && !e.target.closest('button, a')) return run(() => { board.space = true })
    if (el.classList.contains('present')) {
      if (k === 'escape') present(false)
      if (k === 'arrowright') run(() => act('next'))
      if (k === 'arrowleft') run(() => act('prev'))
      return
    }
    if ((k === 'delete' || k === 'backspace') && board.sel.size) return run(() => doc.remove([...board.sel]))
    if (k === 'enter' && board.corners) return run(() => board.close())
    if (k === '=' || k === '+') return run(() => board.zoom(1.25))
    if (k === '-') return run(() => board.zoom(0.8))
    if (k === '0') return run(() => board.fit())
    if (k === 'pagedown') return run(() => act('go', board.phase + 1))
    if (k === 'pageup') return run(() => act('go', board.phase - 1))
    if (k === 'escape') return run(() => {
      if (board.corners) return board.close()
      board.setTool('select')
      board.select([])
    })
    const step = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k]
    if (step && board.sel.size && e.target === board.el) return run(() => board.nudge(step[0] * (e.shiftKey ? 20 : 4), step[1] * (e.shiftKey ? 20 : 4)))
    const tool = tools.find(t => t[2].toLowerCase() === k)
    if (tool) run(() => act('tool', tool[0]))
  }
  const release = e => { if (e.key === ' ') board.space = false }
  const paste = e => {
    const f = [...e.clipboardData.files].find(x => x.type.startsWith('image/'))
    if (typing(e.target) || document.querySelector('dialog[open]')) return
    const text = e.clipboardData.getData('text/plain')
    if (text.startsWith('phaseline:')) {
      try {
        unpack(JSON.parse(text.slice(10)))
      } catch {}
    } else if (f) put(f, board.cursor)
  }
  const copy = e => {
    if (typing(e.target) || !board.sel.size || document.querySelector('dialog[open]')) return
    e.preventDefault()
    e.clipboardData.setData('text/plain', pack())
    if (e.type === 'cut') doc.remove([...board.sel])
  }
  const flush = () => document.activeElement?.blur?.()
  const screen = () => { if (!document.fullscreenElement && el.classList.contains('present')) present(false) }
  addEventListener('keydown', keys)
  addEventListener('keyup', release)
  addEventListener('paste', paste)
  addEventListener('copy', copy)
  addEventListener('cut', copy)
  addEventListener('pagehide', flush)
  document.addEventListener('fullscreenchange', screen)

  const stop = doc.watch(refresh)
  refresh()
  requestAnimationFrame(() => {
    board.fit()
    board.render()
    if (doc.board.height) terrain(doc.board.height).then(() => board.render())
  })

  return () => {
    document.activeElement?.blur?.()
    stop()
    board.destroy()
    removeEventListener('keydown', keys)
    removeEventListener('keyup', release)
    removeEventListener('paste', paste)
    removeEventListener('copy', copy)
    removeEventListener('cut', copy)
    removeEventListener('pagehide', flush)
    document.removeEventListener('fullscreenchange', screen)
  }
}
