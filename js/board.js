import { resolve, host, middle, uid } from './store.js'
import { body, bounds, isBent, isBoxed, esc } from './render.js'
import { box, curve, lerp, dist, angled, recognize, path, smooth } from './geometry.js'
import { take, release, blobOf, levels } from './assets.js'
import { loadHeight, sight } from './los.js'

const ns = 'http://www.w3.org/2000/svg'
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const ease = t => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const perPhase = new Set(['arrow', 'line', 'pen', 'rect', 'ellipse', 'poly', 'text'])
const drawn = new Set(['arrow', 'line', 'rect', 'ellipse', 'pl', 'bdy', 'axis', 'obj', 'aa', 'note'])
const names = { sym: 'symbol', arrow: 'arrow', line: 'line', pen: 'stroke', rect: 'rectangle', ellipse: 'ellipse', poly: 'polygon', text: 'text', note: 'note', pl: 'phase line', bdy: 'boundary', axis: 'axis of advance', obj: 'objective', aa: 'assembly area', los: 'line of sight', image: 'image' }
export const nameOf = item => item.label || (item.text && item.text.slice(0, 30)) || names[item.type][0].toUpperCase() + names[item.type].slice(1)

const el = (tag, name) => {
  const node = tag === 'g' ? document.createElementNS(ns, 'g') : document.createElement(tag)
  if (name) node.setAttribute('class', name)
  return node
}

export class Board {
  constructor(doc, hooks) {
    Object.assign(this, { doc, hooks, phase: 0, tool: 'select', focus: null, sel: new Set(), view: { x: 0, y: 0, z: 1 }, pointers: new Map(), nodes: new Map(), photos: new Map(), ghosts: new Map(), peers: new Map(), fields: new Map() })
    this.style = { color: '#ff5a5a', w: 6, head: 30, dash: false, clean: true, unit: 'inf', aff: 'friend', ech: 'squad', tac: 'pl', note: '#ffe27a' }
    this.el = el('div', 'board')
    this.el.tabIndex = 0
    this.el.dataset.tool = 'select'
    this.el.setAttribute('aria-label', 'Board')
    this.el.innerHTML = `<div class="photos"></div><svg xmlns="${ns}" width="100%" height="100%"><g class="world"><g class="trails"></g><g class="items"></g><g class="draft"></g><g class="marks"></g></g></svg><div class="peers"></div><div class="edit"></div>`
    for (const name of ['photos', 'world', 'items', 'trails', 'draft', 'marks', 'peers', 'edit']) this[name === 'photos' ? 'shelf' : name === 'peers' ? 'crowd' : name === 'edit' ? 'editor' : name] = this.el.querySelector(`.${name}`)
    const on = (type, fn, how) => this.el.addEventListener(type, fn, how)
    on('pointerdown', e => this.down(e))
    on('pointermove', e => this.move(e))
    for (const type of ['pointerup', 'pointercancel']) on(type, e => this.up(e))
    on('wheel', e => this.wheel(e), { passive: false })
    on('dblclick', e => this.double(e))
    on('contextmenu', e => e.preventDefault())
    on('dragstart', e => e.preventDefault())
    on('pointerleave', () => { if (!this.act && this.tool === 'sym') this.sketch('') })
    this.resize = new ResizeObserver(() => this.paint())
    this.resize.observe(this.el)
    this.stop = doc.watch(change => this.changed(change))
  }

  destroy() {
    this.stop()
    this.resize.disconnect()
    cancelAnimationFrame(this.frame)
    cancelAnimationFrame(this.flight)
    clearTimeout(this.playing)
    clearTimeout(this.checking)
    for (const node of this.photos.values()) this.unload(node)
    this.photos.clear()
    this.nodes.clear()
    this.fields.clear()
  }

  changed({ ids, added, removed, meta, full }) {
    if (full) return
    for (const id of this.sel) if (!this.doc.item(id)) this.sel.delete(id)
    const last = this.doc.board.phases.length - 1
    if (this.phase > last) {
      this.phase = last
      return this.render()
    }
    for (const id of ids || []) this.ghosts.delete(id)
    if (added?.size || removed?.size) this.fresh = added
    this.render(added?.size || removed?.size ? null : ids)
    this.fresh = null
    if (meta) this.check()
  }

  shown(item) { return !this.focus || item.id === this.focus || item.on === this.focus }

  ctx(item) {
    return {
      grow: 1,
      sight: (i, p) => {
        const map = this.doc.item(i.on)
        const field = map?.height && this.field(map.height)
        return field && !this.tween ? sight(field, box(map.k[0]), i, p) : null
      },
      ...(this.tween?.grow(item.id) ?? {})
    }
  }

  field(key) {
    if (this.fields.has(key)) return this.fields.get(key)
    this.fields.set(key, null)
    blobOf(`asset:${key}`, 0, this.doc.board.files).then(async blob => {
      if (!blob) return this.fields.delete(key)
      const url = URL.createObjectURL(blob)
      this.fields.set(key, await loadHeight(url))
      URL.revokeObjectURL(url)
      this.render(new Set(this.doc.items.filter(i => i.type === 'los').map(i => i.id)))
    }).catch(() => {})
    return null
  }

  pts(item) {
    const ghost = this.ghosts.get(item.id)
    if (ghost) return ghost
    const to = resolve(item, this.phase)
    if (!this.tween) return to
    const from = resolve(item, this.tween.from)
    if (!from || !to || from === to || from.length !== to.length) return to || from
    const t = this.tween.at(item.id)
    return to.map((p, n) => [lerp(from[n][0], p[0], t), lerp(from[n][1], p[1], t)])
  }

  render(ids) {
    if (ids) {
      for (const id of ids) {
        const item = this.doc.item(id)
        if (item) this.draw(item)
      }
    } else {
      const seen = new Set()
      let last = null
      for (const item of this.doc.items) {
        const node = this.draw(item)
        if (!node) continue
        seen.add(item.id)
        const next = last ? last.nextSibling : this.items.firstChild
        if (next !== node.g) this.items.insertBefore(node.g, next)
        last = node.g
      }
      for (const id of [...this.nodes.keys()]) if (!seen.has(id)) this.erased(id)
      for (const id of [...this.photos.keys()]) if (!seen.has(id)) this.erased(id)
    }
    this.outline()
    this.check()
  }

  erased(id) {
    const node = this.nodes.get(id)
    const photo = this.photos.get(id)
    this.nodes.delete(id)
    this.photos.delete(id)
    const gone = !this.doc.item(id) && !calm.matches
    for (const n of [node?.g, photo?.box]) {
      if (!n) continue
      if (!gone) n.remove()
      else {
        n.classList.add('gone')
        setTimeout(() => n.remove(), 160)
      }
    }
    if (photo) setTimeout(() => this.unload(photo), gone ? 170 : 0)
  }

  draw(item) {
    const pts = !item.hide && this.shown(item) && this.pts(item)
    if (!pts) {
      this.erased(item.id)
      return null
    }
    if (item.type === 'image') this.hang(item, box(pts))
    let node = this.nodes.get(item.id)
    if (!node) {
      const g = el('g')
      g.dataset.id = item.id
      g.append(el('g', 'in'))
      node = { g, in: g.firstChild }
      this.nodes.set(item.id, node)
      this.items.append(g)
      if (this.fresh?.has(item.id) && !calm.matches) {
        g.classList.add('pop')
        setTimeout(() => g.classList.remove('pop'), 320)
      }
    }
    const still = item.type === 'los'
    const [ox, oy] = still ? [0, 0] : pts[0]
    const html = body(item, still ? pts : pts.map(p => [p[0] - ox, p[1] - oy]), this.ctx(item))
    if (node.html !== html) {
      node.in.innerHTML = html
      node.html = html
    }
    const where = `translate(${ox.toFixed(2)}px,${oy.toFixed(2)}px)`
    if (node.where !== where) node.g.style.transform = node.where = where
    const alpha = this.tween ? this.tween.alpha(item.id) : 1
    if (node.alpha !== alpha) node.g.style.opacity = node.alpha = alpha
    node.g.classList.toggle('fixed', !!item.lockPos)
    node.g.classList.toggle('drift', this.ghosts.has(item.id))
    return node
  }

  hang(item, b) {
    let node = this.photos.get(item.id)
    if (!node) {
      const holder = el('div', 'photo')
      holder.dataset.id = item.id
      holder.append(el('img'))
      holder.firstChild.alt = ''
      holder.firstChild.draggable = false
      node = { box: holder, img: holder.firstChild, level: -1 }
      this.photos.set(item.id, node)
      this.shelf.append(holder)
    }
    const [cx, cy, cw, ch] = item.crop || [0, 0, 1, 1]
    const look = [b.x, b.y, b.w, b.h, cx, cy, cw, ch, item.light, item.contrast, item.tone, item.z].join()
    if (node.look === look) return
    node.look = look
    node.area = b
    node.item = item
    node.crop = cw
    Object.assign(node.box.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, zIndex: Math.round(item.z) })
    Object.assign(node.img.style, { left: `${-cx / cw * 100}%`, top: `${-cy / ch * 100}%`, width: `${100 / cw}%`, height: `${100 / ch}%` })
    node.img.style.filter = item.light === 1 && item.contrast === 1 && item.tone === 1 ? '' : `brightness(${item.light}) contrast(${item.contrast}) saturate(${item.tone})`
  }

  check() {
    if (this.checking) return
    this.checking = setTimeout(() => {
      this.checking = null
      const w = this.el.clientWidth
      const h = this.el.clientHeight
      const { x, y, z } = this.view
      for (const node of this.photos.values()) {
        const b = node.area
        const seen = b.x * z + x < w * 1.5 && (b.x + b.w) * z + x > -w * 0.5 && b.y * z + y < h * 1.5 && (b.y + b.h) * z + y > -h * 0.5
        if (!seen) {
          this.unload(node)
          continue
        }
        const wide = b.w * z * Math.min(devicePixelRatio, 2) / node.crop
        const level = wide <= levels[0] * 1.15 ? levels[0] : wide <= levels[1] * 1.15 ? levels[1] : 0
        if (level !== node.level) this.load(node, level)
      }
    }, 130)
  }

  async load(node, level) {
    const src = this.doc.item(node.box.dataset.id)?.src
    if (!src) return
    node.level = level
    const got = await take(src, level, this.doc.board.files).catch(() => null)
    if (!got) {
      if (node.level === level) node.level = -1
      return
    }
    if (node.level !== level || !node.box.isConnected) return release(got.key)
    const old = node.key
    const ready = new Image()
    ready.src = got.url
    await ready.decode().catch(() => {})
    if (node.level !== level || !node.box.isConnected) return release(got.key)
    node.img.src = got.url
    node.key = got.key
    node.box.classList.add('on')
    if (old) release(old)
  }

  unload(node) {
    node.level = -1
    if (!node.key) return
    release(node.key)
    node.key = null
    node.img.removeAttribute('src')
    node.box.classList.remove('on')
  }

  reload(id) {
    const node = this.photos.get(id)
    if (node) node.level = -1
    this.check()
  }

  paint() {
    const { x, y, z } = this.view
    this.world.setAttribute('transform', `translate(${x} ${y}) scale(${z})`)
    this.shelf.style.transform = `translate(${x}px,${y}px) scale(${z})`
    if (!this.focus) {
      const step = 40 * z * (z < 0.12 ? 16 : z < 0.4 ? 4 : z < 0.8 ? 2 : 1)
      this.el.style.backgroundSize = `${step}px ${step}px`
      this.el.style.backgroundPosition = `${x}px ${y}px`
    }
    if (this.lastZoom !== z) {
      this.lastZoom = z
      this.outline()
    }
    this.seat()
    this.check()
    this.hooks.view?.()
  }

  outline() {
    const z = this.view.z
    const one = this.sel.size === 1 && !this.doc.locked
    const frame = (id, color) => {
      const item = this.doc.item(id)
      const pts = item && !item.hide && this.shown(item) && this.pts(item)
      if (!pts) return ''
      const b = bounds(item, pts)
      return `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" class="${color ? 'theirs' : 'frame'}" ${color ? `stroke="${color}"` : ''} stroke-width="${1.5 / z}"/>` + (!color && one && !item.lockSize ? this.handles(item, pts).map(h => `<g class="grip" data-grip="${h.n}" style="cursor:${h.cursor || 'move'}"><circle cx="${h.p[0]}" cy="${h.p[1]}" r="${14 / z}" fill="transparent"/><circle cx="${h.p[0]}" cy="${h.p[1]}" r="${6 / z}" class="dot" stroke-width="${2 / z}"/></g>`).join('') : '')
    }
    const html = this.tween ? '' : [...this.peers.values()].flatMap(p => (p.ids || []).map(id => frame(id, p.color))).join('') + [...this.sel].map(id => frame(id)).join('')
    if (this.framed === html) return
    this.marks.innerHTML = this.framed = html
  }

  handles(item, pts) {
    if (isBent(item.type) || item.type === 'poly') return pts.map((p, n) => ({ n, p }))
    const b = bounds(item, pts)
    const corners = [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]]
    if (isBoxed(item.type)) return corners.map((p, n) => ({ n, p, cursor: n % 2 ? 'nesw-resize' : 'nwse-resize' }))
    if (item.type === 'los') return [{ n: 'range', p: [pts[0][0] + item.range, pts[0][1]], cursor: 'ew-resize' }]
    if (item.type === 'sym') return [{ n: 'scale', p: corners[2], cursor: 'nwse-resize' }, { n: 'turn', p: [pts[0][0], b.y - 26 / this.view.z], cursor: 'grab' }]
    if (item.type === 'text') return [{ n: 'scale', p: corners[2], cursor: 'nwse-resize' }]
    return []
  }

  setPeers(list, me) {
    const now = new Map(list.filter(p => p.id !== me).map(p => [p.id, p]))
    for (const [id, p] of this.peers) if (!now.has(id)) {
      p.node?.remove()
      this.peers.delete(id)
    }
    for (const [id, p] of now) this.peers.set(id, Object.assign(this.peers.get(id) || {}, p))
    this.outline()
  }

  peer(m) {
    const p = this.peers.get(m.id)
    if (!p) return
    Object.assign(p, { x: m.x, y: m.y, ph: m.ph, on: m.on, at: performance.now() })
    if (!p.node) {
      p.node = el('div', 'peer')
      p.node.style.setProperty('--c', p.color)
      p.node.innerHTML = `<svg width="18" height="20" viewBox="0 0 18 20" aria-hidden="true"><path d="M1.5 1.5l14 9.5-6.5 1.2-3 6z" fill="${p.color}" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/></svg><span>${esc(p.name)}</span>`
      this.crowd.append(p.node)
    }
    this.seat(p)
  }

  seat(only) {
    const { x, y, z } = this.view
    for (const p of only ? [only] : this.peers.values()) {
      if (!p.node) continue
      p.node.classList.toggle('slide', !!only)
      p.node.hidden = p.ph !== this.phase || (p.on !== this.focus && !!this.focus)
      p.node.style.transform = `translate(${p.x * z + x}px,${p.y * z + y}px)`
    }
  }

  haunt(list) {
    const ids = new Set()
    for (const [id, pts] of list) {
      const item = this.doc.item(id)
      const mine = item && resolve(item, this.phase)
      if (!mine || this.act?.start?.some(s => s.item.id === id) || pts.length !== mine.length) continue
      this.ghosts.set(id, pts)
      ids.add(id)
    }
    this.render(ids)
    clearTimeout(this.lapse)
    this.lapse = setTimeout(() => {
      const left = new Set(this.ghosts.keys())
      this.ghosts.clear()
      this.render(left)
    }, 2500)
  }

  at(e) {
    const r = this.el.getBoundingClientRect()
    return [(e.clientX - r.left - this.view.x) / this.view.z, (e.clientY - r.top - this.view.y) / this.view.z]
  }

  hit(e) {
    const id = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-id]')?.dataset.id
    return id === this.focus ? undefined : id
  }

  grouped(ids) {
    const groups = new Set(ids.map(id => this.doc.item(id)?.group).filter(Boolean))
    return [...new Set([...ids, ...this.doc.items.filter(i => groups.has(i.group) && this.shown(i) && this.pts(i)).map(i => i.id)])]
  }

  select(ids) {
    this.sel = new Set(this.grouped(ids))
    this.outline()
    this.hooks.select?.()
  }

  setTool(tool) {
    if (this.doc.locked && !['select', 'hand', 'ping'].includes(tool)) return
    this.finish()
    this.tool = tool
    this.el.dataset.tool = tool
    if (tool !== 'select') this.sel.clear()
    this.outline()
    this.hooks.tool?.()
  }

  unit() { return this.focus ? box(this.doc.item(this.focus).k[0]).w / 1600 : 1 }

  make(type, pts) {
    const s = this.style
    const u = this.unit()
    const base = { type, color: s.color, w: s.w * u, label: '', k: {} }
    if (type === 'arrow') Object.assign(base, { head: s.head * u, dash: s.dash })
    if (['line', 'rect', 'ellipse'].includes(type)) base.dash = s.dash
    if (type === 'axis') Object.assign(base, { w: 34 * u, head: 52 * u })
    if (['pl', 'bdy', 'obj', 'aa'].includes(type)) base.w = 4 * u
    if (type === 'bdy') base.ech = 'platoon'
    if (type === 'note') Object.assign(base, { color: s.note, text: '', w: undefined })
    const count = kind => this.doc.items.filter(i => i.type === kind && this.shown(i)).length
    if (type === 'pl') base.label = `PL ${count('pl') + 1}`
    if (type === 'obj') base.label = `OBJ ${String.fromCharCode(65 + count('obj') % 26)}`
    if (type === 'aa') base.label = `AA ${count('aa') + 1}`
    if (perPhase.has(type)) base.only = this.phase
    base.k[this.phase] = pts
    base.on = this.focus || host(this.doc.items, middle(pts))
    return base
  }

  sized(type, a, b) {
    if (dist(a, b) * this.view.z < 6) {
      const s = 150 / this.view.z
      if (type === 'note') return [[a[0] - s / 2, a[1] - s / 2], [a[0] + s / 2, a[1] + s / 2]]
      b = isBent(type) ? [a[0] + s, a[1] - s * 0.4] : [a[0] + s, a[1] + s * 0.7]
    }
    return isBent(type) ? [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b] : [a, b]
  }

  grab(items) {
    const start = []
    const taken = new Set()
    const take = (item, all) => {
      if (taken.has(item.id)) return
      taken.add(item.id)
      start.push({ item, all, k: structuredClone(item.k), pts: this.pts(item) })
    }
    for (const i of items) if (i.type === 'image') {
      take(i, true)
      for (const kid of this.doc.items) if (kid.on === i.id) take(kid, true)
    }
    for (const i of items) take(i, false)
    return start
  }

  down(e) {
    if (e.target.closest('.edit')) return
    this.el.focus({ preventScroll: true })
    this.commitEdit()
    this.settle()
    this.el.setPointerCapture(e.pointerId)
    this.pointers.set(e.pointerId, [e.clientX, e.clientY])
    if (this.pointers.size === 2) {
      this.draft.innerHTML = ''
      const [a, b] = [...this.pointers.values()]
      this.act = { kind: 'pinch', d: dist(a, b), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }
      return
    }
    const p = this.at(e)
    const screen = [e.clientX, e.clientY]
    if (e.button === 1 || e.button === 2 || this.space || this.tool === 'hand') {
      if (e.button === 2 && this.corners) return this.close()
      this.act = { kind: 'pan', screen, from: screen, menu: e.button === 2 }
      return
    }
    if (this.tool === 'ping') {
      this.ping(p, this.style.color)
      return this.hooks.ping?.(p, this.style.color)
    }
    const under = document.elementFromPoint(e.clientX, e.clientY)
    const grip = under?.closest?.('[data-grip]')?.dataset.grip
    if (grip != null && this.tool === 'select') {
      const item = this.doc.item([...this.sel][0])
      this.act = { kind: 'grip', grip, item, p, was: structuredClone(item), pts: structuredClone(this.pts(item)), b: bounds(item, this.pts(item)), start: item.type === 'image' ? this.grab([item]).map(s => ({ ...s, was: structuredClone(s.item) })) : [{ item }] }
      return
    }
    const id = this.hit(e)
    const type = this.tool === 'tac' ? this.style.tac : this.tool
    if (this.tool === 'select') this.pick(e, id, p, screen)
    else if (this.tool === 'crop') this.act = { kind: 'crop', a: p, b: p }
    else if (this.tool === 'sym') {
      const s = this.style
      this.doc.add({ ...this.make('sym', [p]), unit: s.unit, aff: s.aff, ech: s.ech, color: s.symColor || undefined, w: undefined, rot: 0, size: this.unit() }, 'Placed a symbol')
    } else if (this.tool === 'los') {
      const u = this.unit()
      const item = this.doc.add({ ...this.make('los', [p]), color: '#ffd23f', w: undefined, range: 320 * u, eye: 4 * u, relief: 120 * u }, 'Added line of sight')
      this.setTool('select')
      this.select([item.id])
    } else if (this.tool === 'text') {
      e.preventDefault()
      const item = this.doc.add({ ...this.make('text', [p]), text: '', w: undefined, size: clamp(0.8 / this.view.z, 0.1, 12) }, 'Added text')
      this.setTool('select')
      this.select([item.id])
      setTimeout(() => this.edit(item.id))
    } else if (this.tool === 'erase') {
      this.act = { kind: 'erase' }
      this.erase(e)
    } else if (this.tool === 'pen') this.act = { kind: 'pen', pts: [p] }
    else if (this.tool === 'poly') {
      const pts = this.corners || []
      if (pts.length > 2 && dist(pts[0], p) * this.view.z < 14) return this.close()
      this.corners = [...pts, e.shiftKey && pts.length ? angled(pts.at(-1), p) : p]
      this.sketchPoly(p)
      this.hooks.tool?.()
    } else if (drawn.has(type)) this.act = { kind: 'draw', type, a: p, b: p }
  }

  pick(e, id, p, screen) {
    const item = id && this.doc.item(id)
    if (!item || (item.type === 'image' && item.lockPos && !this.sel.has(id))) {
      const keep = e.shiftKey ? [...this.sel] : []
      if (!e.shiftKey && this.sel.size) this.select([])
      this.act = e.pointerType === 'touch' ? { kind: 'pan', screen } : { kind: 'marquee', a: p, keep }
      return
    }
    if (e.shiftKey) {
      const next = new Set(this.sel)
      for (const g of this.grouped([id])) this.sel.has(id) ? next.delete(g) : next.add(g)
      this.sel = next
      this.outline()
      this.hooks.select?.()
      return
    }
    if (!this.sel.has(id)) this.select([id])
    if (this.doc.locked) return
    if (item.lockPos) {
      this.act = item.type === 'image' ? { kind: 'pan', screen } : { kind: 'stuck', p, id }
      return
    }
    if (e.altKey) this.copy(0)
    this.act = { kind: 'drag', p, start: this.grab([...this.sel].map(i => this.doc.item(i)).filter(i => !i.lockPos && this.pts(i))) }
  }

  move(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, [e.clientX, e.clientY])
    const p = this.at(e)
    this.cursor = p
    this.hooks.cursor?.(p)
    if (this.corners?.length) this.sketchPoly(e.shiftKey ? angled(this.corners.at(-1), p) : p)
    if (this.tool === 'sym' && !this.act && e.pointerType !== 'touch') {
      const s = this.style
      this.ghost({ type: 'sym', unit: s.unit, aff: s.aff, ech: s.ech, color: s.symColor, size: this.unit() }, [p], 0.6)
    }
    const act = this.act
    if (!act) return
    if (act.kind === 'pinch') {
      const [a, b] = [...this.pointers.values()]
      if (!b) return
      const d = dist(a, b)
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      this.view.x += m[0] - act.m[0]
      this.view.y += m[1] - act.m[1]
      this.zoom(d / act.d, m)
      Object.assign(act, { d, m })
    } else if (act.kind === 'pan') {
      this.view.x += e.clientX - act.screen[0]
      this.view.y += e.clientY - act.screen[1]
      act.screen = [e.clientX, e.clientY]
      this.paint()
    } else if (act.kind === 'marquee') {
      const m = box([act.a, p])
      if (Math.hypot(m.w, m.h) * this.view.z < 4) return
      this.sketch(`<rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}" class="marquee" stroke-width="${1.5 / this.view.z}"/>`)
      this.sel = new Set(this.grouped([...act.keep, ...this.within(m)]))
      this.outline()
    } else if (act.kind === 'stuck') {
      if (dist(act.p, p) * this.view.z < 8) return
      const node = this.nodes.get(act.id)?.g
      node?.classList.add('shake')
      setTimeout(() => node?.classList.remove('shake'), 320)
      this.act = null
    } else if (act.kind === 'drag') {
      const [dx, dy] = [p[0] - act.p[0], p[1] - act.p[1]]
      if (!act.on && Math.hypot(dx, dy) * this.view.z < 3) return
      act.on = true
      const shift = pts => pts.map(q => [q[0] + dx, q[1] + dy])
      for (const { item, all, k, pts } of act.start) {
        if (all) this.doc.set(item, { k: Object.fromEntries(Object.entries(k).map(([n, v]) => [n, shift(v)])) })
        else this.doc.place(item, shift(pts), this.phase)
      }
      this.follow(act.start)
    } else if (act.kind === 'grip') {
      act.on = true
      this.pull(act, p, e.shiftKey)
      this.follow(act.start)
    } else if (act.kind === 'erase') this.erase(e)
    else if (act.kind === 'pen') {
      if (dist(act.pts.at(-1), p) * this.view.z < 2) return
      act.pts.push(p)
      const s = this.make('pen', act.pts)
      this.sketch(`<path d="${smooth(act.pts)}" fill="none" stroke="${s.color}" stroke-width="${s.w}" stroke-linecap="round" stroke-linejoin="round"/>`)
      clearTimeout(this.hold)
      act.clean = null
      if (this.style.clean) this.hold = setTimeout(() => {
        act.clean = recognize(act.pts)
        if (act.clean) this.ghost(this.make(act.clean.type, act.clean.pts), act.clean.pts)
      }, 420)
    } else if (act.kind === 'draw') {
      act.b = !e.shiftKey ? p : isBoxed(act.type) ? this.square(act.a, p) : angled(act.a, p)
      const pts = this.sized(act.type, act.a, act.b)
      this.ghost(this.make(act.type, pts), pts)
    } else if (act.kind === 'crop') {
      act.b = p
      const m = this.cropped(act)
      const b = box(this.doc.item(this.focus).k[0])
      this.sketch(`<path d="M${b.x} ${b.y}h${b.w}v${b.h}h${-b.w}zM${m.x} ${m.y}v${m.h}h${m.w}v${-m.h}z" fill="#000" fill-opacity=".65" fill-rule="evenodd"/><rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}" fill="none" stroke="#fff" stroke-width="${2 / this.view.z}"/>`)
    }
  }

  follow(start) {
    this.render(new Set(start.map(s => s.item.id)))
    this.hooks.drag?.(start.slice(0, 80).map(({ item }) => [item.id, this.pts(item)]).filter(([, pts]) => pts))
    this.hooks.view?.()
  }

  up(e) {
    this.pointers.delete(e.pointerId)
    clearTimeout(this.hold)
    const act = this.act
    if (!act) return
    this.act = null
    if (act.kind === 'marquee') {
      this.draft.innerHTML = ''
      this.hooks.select?.()
    }
    if (act.menu && e.type === 'pointerup' && dist(act.from, [e.clientX, e.clientY]) < 5) this.menu(e)
    if (act.kind === 'drag' && act.on) {
      if (!this.focus) for (const { item, all } of act.start) if (!all) this.doc.set(item, { on: host(this.doc.items, middle(this.pts(item))) })
      this.doc.commit(this.sel.size > 1 ? `Moved ${this.sel.size} objects` : `Moved ${nameOf(act.start[0].item)}`)
    }
    if (act.kind === 'grip' && act.on) this.doc.commit(`Resized ${nameOf(act.item)}`)
    if (act.kind === 'erase' && act.ids?.size) this.doc.remove([...act.ids])
    if (act.kind === 'crop') {
      this.sketch('')
      this.crop(this.cropped(act))
      this.setTool('select')
    }
    if (act.kind === 'pen') {
      this.draft.innerHTML = ''
      if (act.pts.length > 2) {
        const slim = act.pts.filter((p, n, all) => !n || n === all.length - 1 || dist(p, all[n - 1]) * this.view.z > 1.5).slice(0, 4000)
        const stroke = this.doc.add(this.make('pen', slim), 'Drew a stroke')
        if (act.clean) {
          this.doc.touch(stroke.id)
          this.doc.map.delete(stroke.id)
          this.doc.add(this.make(act.clean.type, act.clean.pts), `Cleaned up ${['ellipse', 'arrow'].includes(act.clean.type) ? 'an' : 'a'} ${names[act.clean.type]}`)
        }
      }
    }
    if (act.kind === 'draw') {
      this.draft.innerHTML = ''
      const item = this.doc.add(this.make(act.type, this.sized(act.type, act.a, act.b)), `Added ${names[act.type]}`)
      this.setTool('select')
      this.select([item.id])
      if (act.type === 'note') this.edit(item.id)
    }
  }

  cropped({ a, b }) {
    const f = box(this.doc.item(this.focus).k[0])
    const cut = p => [clamp(p[0], f.x, f.x + f.w), clamp(p[1], f.y, f.y + f.h)]
    return box([cut(a), cut(b)])
  }

  crop(m) {
    const item = this.doc.item(this.focus)
    const b = box(item.k[0])
    const [x, y, w, h] = item.crop || [0, 0, 1, 1]
    if (!m) {
      const full = { w: b.w / w, h: b.h / h }
      const at = [b.x - x * full.w, b.y - y * full.h]
      this.doc.set(item, { crop: undefined, k: { 0: [at, [at[0] + full.w, at[1] + full.h]] } })
    } else {
      if (m.w < b.w * 0.04 || m.h < b.h * 0.04) return
      this.doc.set(item, { crop: [x + (m.x - b.x) / b.w * w, y + (m.y - b.y) / b.h * h, m.w / b.w * w, m.h / b.h * h], k: { 0: [[m.x, m.y], [m.x + m.w, m.y + m.h]] } })
    }
    this.doc.commit(m ? 'Cropped the image' : 'Reset the crop')
    this.fit(260)
  }

  ghost(item, pts, alpha = 1) { this.sketch(`<g opacity="${alpha}">${body({ ...item, id: 'draft' }, pts, this.ctx({ id: 'draft' }))}</g>`) }
  sketch(svg) { this.draft.innerHTML = svg }

  square(a, p) {
    const s = Math.max(Math.abs(p[0] - a[0]), Math.abs(p[1] - a[1]))
    return [a[0] + s * Math.sign(p[0] - a[0] || 1), a[1] + s * Math.sign(p[1] - a[1] || 1)]
  }

  within(m) {
    const inside = p => p[0] >= m.x && p[0] <= m.x + m.w && p[1] >= m.y && p[1] <= m.y + m.h
    return this.doc.items.filter(i => {
      const pts = !i.hide && this.shown(i) && i.id !== this.focus && this.pts(i)
      if (!pts || (i.lockPos && i.lockSize)) return false
      if (isBent(i.type)) return curve(pts).some(inside)
      if (i.type === 'pen') return pts.some(inside)
      const b = bounds(i, pts)
      const apart = b.x > m.x + m.w || b.y > m.y + m.h || b.x + b.w < m.x || b.y + b.h < m.y
      const around = b.x < m.x && b.y < m.y && b.x + b.w > m.x + m.w && b.y + b.h > m.y + m.h
      return !apart && !around
    }).map(i => i.id)
  }

  menu(e) {
    this.cursor = this.at(e)
    const id = this.hit(e)
    if (this.tool !== 'select') this.setTool('select')
    if (id && !this.sel.has(id)) this.select([id])
    if (!id && this.sel.size) this.select([])
    this.hooks.menu?.(e)
  }

  close() {
    const item = this.finish()
    this.setTool('select')
    if (item) this.select([item.id])
  }

  unpoint() {
    this.corners.pop()
    if (!this.corners.length) this.corners = null
    this.corners ? this.sketchPoly(this.cursor) : this.sketch('')
    this.hooks.tool?.()
  }

  sketchPoly(p) {
    const ready = this.corners.length > 2
    const near = ready && dist(this.corners[0], p) * this.view.z < 14
    const pts = near ? [...this.corners, this.corners[0]] : [...this.corners, p]
    this.sketch(`<path d="${path(pts)}" fill="${this.style.color}" fill-opacity=".15" stroke="${this.style.color}" stroke-width="${this.style.w * this.unit()}" stroke-linejoin="round"/><circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="${(near ? 11 : 7) / this.view.z}" fill="${ready ? this.style.color : '#fff'}" stroke="#000" stroke-width="${2 / this.view.z}"/>`)
  }

  finish() {
    const pts = this.corners?.filter((p, i, all) => !i || dist(p, all[i - 1]) * this.view.z > 4)
    this.corners = null
    this.draft.innerHTML = ''
    if (pts?.length > 2) return this.doc.add(this.make('poly', pts), 'Added polygon')
  }

  pull({ grip, item, was, pts: first, b, start }, p, shift) {
    const c = first[0]
    if (grip === 'range') this.doc.set(item, { range: Math.max(10, dist(c, p)) })
    else if (grip === 'turn') {
      const deg = Math.atan2(p[1] - c[1], p[0] - c[0]) * 180 / Math.PI + 90
      this.doc.set(item, { rot: Math.abs(deg) < 5 ? 0 : shift ? Math.round(deg / 15) * 15 : Math.round(deg) })
    } else if (grip === 'scale') {
      const o = item.type === 'text' ? [b.x, b.y] : c
      this.doc.set(item, { size: clamp(was.size * dist(o, p) / Math.max(1, dist(o, [b.x + b.w, b.y + b.h])), 0.05, 40) })
    } else if (isBoxed(item.type)) {
      const n = Number(grip)
      const fixed = [[b.x + b.w, b.y + b.h], [b.x, b.y + b.h], [b.x, b.y], [b.x + b.w, b.y]][n]
      if (!shift && item.type !== 'image') return this.doc.place(item, [fixed, p], this.phase)
      const s = Math.max(Math.abs(p[0] - fixed[0]) / (b.w || 1), Math.abs(p[1] - fixed[1]) / (b.h || 1), 0.02)
      const q = [fixed[0] + b.w * s * (n === 0 || n === 3 ? -1 : 1), fixed[1] + b.h * s * (n < 2 ? -1 : 1)]
      if (item.type !== 'image') return this.doc.place(item, [fixed, q], this.phase)
      const size = pts => pts.map(v => [fixed[0] + (v[0] - fixed[0]) * s, fixed[1] + (v[1] - fixed[1]) * s])
      for (const { item: kid, k, was: old } of start) {
        const props = { k: Object.fromEntries(Object.entries(k).map(([at, pts]) => [at, size(pts)])) }
        for (const key of ['size', 'w', 'head', 'range', 'eye', 'relief']) if (old[key] != null) props[key] = old[key] * s
        this.doc.set(kid, props)
      }
    } else {
      const pts = structuredClone(first)
      const n = Number(grip)
      if (shift && isBent(item.type) && n !== 1) p = angled(first[n ? 0 : 2], p)
      if (isBent(item.type) && n !== 1) {
        const other = n ? first[0] : first[2]
        const old = [(first[0][0] + first[2][0]) / 2, (first[0][1] + first[2][1]) / 2]
        const mid = [(other[0] + p[0]) / 2, (other[1] + p[1]) / 2]
        const a = Math.atan2(p[1] - other[1], p[0] - other[0]) - Math.atan2(first[n][1] - other[1], first[n][0] - other[0])
        const s = dist(p, other) / (dist(first[n], other) || 1)
        const [vx, vy] = [first[1][0] - old[0], first[1][1] - old[1]]
        pts[1] = [mid[0] + (vx * Math.cos(a) - vy * Math.sin(a)) * s, mid[1] + (vx * Math.sin(a) + vy * Math.cos(a)) * s]
      }
      pts[n] = p
      this.doc.place(item, pts, this.phase)
    }
  }

  erase(e) {
    const id = this.hit(e)
    const item = id && this.doc.item(id)
    if (!item || item.lockPos || item.type === 'image') return
    this.act.ids ??= new Set()
    this.act.ids.add(id)
    this.nodes.get(id).g.style.opacity = 0.25
  }

  ping(p, color) {
    const g = el('g', 'ping')
    g.setAttribute('transform', `translate(${p[0]} ${p[1]}) scale(${1 / this.view.z})`)
    g.innerHTML = `<circle r="46" stroke="${color}"/><circle r="46" stroke="${color}"/><circle r="5" fill="${color}"/>`
    this.world.append(g)
    setTimeout(() => g.remove(), 1800)
  }

  double(e) {
    if (this.tool === 'poly') return this.close()
    if (this.tool !== 'select') return
    const id = this.hit(e)
    const item = id && this.doc.item(id)
    if (!item) return
    if (item.type === 'image') return this.hooks.open?.(id)
    if (this.doc.locked) return
    this.select([id])
    if (!['pen', 'poly', 'los', 'line', 'arrow', 'bdy'].includes(item.type)) this.edit(id)
  }

  edit(id) {
    const item = this.doc.item(id)
    const long = item.type === 'text' || item.type === 'note'
    const b = bounds(item, this.pts(item))
    const area = document.createElement(long ? 'textarea' : 'input')
    area.value = (long ? item.text : item.label) || ''
    area.maxLength = long ? 4000 : 60
    area.setAttribute('aria-label', long ? 'Text' : 'Label')
    const { x, y, z } = this.view
    Object.assign(area.style, { left: `${b.x * z + x}px`, top: `${b.y * z + y}px`, width: `${Math.max(150, b.w * z)}px`, height: long ? `${Math.max(44, b.h * z)}px` : '36px' })
    this.editor.replaceChildren(area)
    this.editing = { id, key: long ? 'text' : 'label', area }
    area.addEventListener('keydown', e => {
      e.stopPropagation()
      if (e.key === 'Escape' || (e.key === 'Enter' && (!long || e.ctrlKey))) this.commitEdit()
    })
    area.addEventListener('blur', () => this.commitEdit())
    area.focus()
    area.select()
  }

  commitEdit() {
    if (!this.editing) return
    const { id, key, area } = this.editing
    this.editing = null
    const item = this.doc.item(id)
    if (item) {
      this.doc.set(item, { [key]: area.value.trimEnd() })
      if (item.type === 'text' && !item.text) {
        this.doc.map.delete(id)
        this.doc.list = null
      }
    }
    this.editor.replaceChildren()
    this.doc.commit('Edited text')
    this.el.focus({ preventScroll: true })
  }

  lift() {
    return [...this.sel].map(id => this.doc.item(id)).filter(i => i && this.pts(i)).map(i => {
      const { id, k, only, lockPos, on, z, ...rest } = structuredClone(i)
      return { ...rest, solo: only != null, pts: structuredClone(this.pts(i)) }
    })
  }

  release(lifted, by, label) {
    const groups = new Map()
    const ids = lifted.filter(i => !(this.focus && i.type === 'image')).map(({ solo, pts, group, ...rest }) => {
      if (group && !groups.has(group)) groups.set(group, uid())
      const where = pts.map(p => [p[0] + by[0], p[1] + by[1]])
      const item = { ...rest, group: groups.get(group), k: { [rest.type === 'image' ? 0 : this.phase]: where } }
      if (solo) item.only = this.phase
      if (rest.type !== 'image') item.on = this.focus || host(this.doc.items, middle(where))
      this.doc.put(item)
      return item.id
    })
    this.doc.commit(label)
    this.select(ids)
  }

  copy(by = 40 / this.view.z) { this.release(this.lift(), [by, by], 'Duplicated') }

  paste(lifted) {
    if (!lifted?.length) return
    const b = box(lifted.flatMap(i => i.pts))
    const at = this.cursor || this.camera()
    if (this.tool !== 'select') this.setTool('select')
    this.release(lifted, [at[0] - b.x - b.w / 2, at[1] - b.y - b.h / 2], 'Pasted')
  }

  group(on) {
    const id = on ? uid() : undefined
    for (const i of this.sel) this.doc.set(this.doc.item(i), { group: id })
    this.doc.commit(on ? 'Grouped' : 'Ungrouped')
  }

  span(value) {
    const at = this.phase
    for (const id of this.sel) {
      const item = this.doc.item(id)
      const pts = this.pts(item)
      if (item.type === 'image' || !pts) continue
      if (value === 'one') this.doc.set(item, { only: at, k: { [at]: pts } })
      else {
        const list = Object.keys(item.k).map(Number).sort((a, b) => a - b)
        this.doc.set(item, { only: undefined, k: value === 'all' ? { 0: item.k[list[0]], ...item.k } : Object.fromEntries([[at, pts], ...list.filter(n => n > at).map(n => [n, item.k[n]])]) })
      }
    }
    this.doc.commit('Changed phases shown')
  }

  nudge(dx, dy) {
    const s = 1 / this.view.z
    for (const { item, all, k, pts } of this.grab([...this.sel].map(id => this.doc.item(id)).filter(i => !i.lockPos && this.pts(i)))) {
      const shift = v => v.map(p => [p[0] + dx * s, p[1] + dy * s])
      if (all) this.doc.set(item, { k: Object.fromEntries(Object.entries(k).map(([n, v]) => [n, shift(v)])) })
      else this.doc.place(item, shift(pts), this.phase)
    }
    this.doc.commit('Nudged')
  }

  order(up) {
    let z = up ? this.doc.top() + 1 : this.doc.bottom() - this.sel.size
    for (const i of this.doc.items.filter(i => this.sel.has(i.id))) this.doc.set(i, { z: z++ })
    this.doc.list = null
    this.doc.commit(up ? 'Brought to front' : 'Sent to back')
    this.render()
  }

  wheel(e) {
    e.preventDefault()
    cancelAnimationFrame(this.flight)
    const pad = !e.ctrlKey && e.deltaMode === 0 && (e.deltaX !== 0 || Math.abs(e.deltaY) < 40)
    if (pad) {
      this.view.x -= e.deltaX
      this.view.y -= e.deltaY
      this.paint()
    } else this.zoom(Math.exp(-e.deltaY * (e.ctrlKey && Math.abs(e.deltaY) < 40 ? 0.01 : 0.0015)), [e.clientX, e.clientY])
  }

  zoom(by, at) {
    const r = this.el.getBoundingClientRect()
    const [cx, cy] = at ? [at[0] - r.left, at[1] - r.top] : [r.width / 2, r.height / 2]
    const z = clamp(this.view.z * by, 0.01, 24)
    const k = z / this.view.z
    this.view = { x: cx - (cx - this.view.x) * k, y: cy - (cy - this.view.y) * k, z }
    this.paint()
  }

  camera() {
    const r = this.el.getBoundingClientRect()
    return [(r.width / 2 - this.view.x) / this.view.z, (r.height / 2 - this.view.y) / this.view.z, r.width / this.view.z]
  }

  aim([cx, cy, w]) {
    const r = this.el.getBoundingClientRect()
    const z = r.width / w
    return { x: r.width / 2 - cx * z, y: r.height / 2 - cy * z, z }
  }

  extent() {
    if (this.focus) return box(this.doc.item(this.focus).k[0])
    const all = this.doc.items.map(i => [i, !i.hide && this.pts(i)]).filter(([, p]) => p).map(([i, p]) => bounds(i, p))
    if (!all.length) return { x: 0, y: 0, w: 1600, h: 900 }
    return box(all.flatMap(b => [[b.x, b.y], [b.x + b.w, b.y + b.h]]))
  }

  framing(b = this.extent()) {
    const r = this.el.getBoundingClientRect()
    const pad = this.hooks.inset?.() || [30, 30, 30, 30]
    const w = Math.max(40, r.width - pad[1] - pad[3])
    const h = Math.max(40, r.height - pad[0] - pad[2])
    const z = Math.min(w / b.w, h / b.h)
    return { x: pad[3] + (w - b.w * z) / 2 - b.x * z, y: pad[0] + (h - b.h * z) / 2 - b.y * z, z }
  }

  fit(time = 0) { this.fly(this.framing(), time) }

  fly(to, time = 0) {
    cancelAnimationFrame(this.flight)
    if (!time || calm.matches) {
      this.view = to
      return this.paint()
    }
    const from = { ...this.view }
    const r = this.el.getBoundingClientRect()
    const mid = v => [(r.width / 2 - v.x) / v.z, (r.height / 2 - v.y) / v.z]
    const [a, b] = [mid(from), mid(to)]
    const start = performance.now()
    const step = now => {
      const t = ease(Math.min(1, (now - start) / time))
      const z = from.z * (to.z / from.z) ** t
      const s = Math.abs(to.z - from.z) < 1e-6 ? t : (1 / z - 1 / from.z) / (1 / to.z - 1 / from.z)
      this.view = t === 1 ? to : { x: r.width / 2 - lerp(a[0], b[0], s) * z, y: r.height / 2 - lerp(a[1], b[1], s) * z, z }
      this.paint()
      if (t < 1) this.flight = requestAnimationFrame(step)
    }
    this.flight = requestAnimationFrame(step)
  }

  look(id, time) {
    this.settle()
    this.focus = id || null
    this.sel.clear()
    this.el.classList.toggle('single', !!id)
    this.el.style.background = ''
    if (this.tool === 'crop') this.setTool('select')
    this.render()
    this.fit(time)
  }

  settle() {
    clearTimeout(this.playing)
    cancelAnimationFrame(this.frame)
    const was = this.playing || this.tween
    this.playing = null
    this.tween = null
    this.trails.innerHTML = ''
    if (!was) return
    this.hooks.run?.(0)
    this.render()
    this.hooks.phase?.()
  }

  go(phase, { jump, glide } = {}) {
    const target = clamp(phase, 0, this.doc.board.phases.length - 1)
    this.commitEdit()
    this.finish()
    if (!glide) this.settle()
    cancelAnimationFrame(this.frame)
    this.tween = null
    const view = this.doc.board.phases[target].view
    if (jump && view && !glide) {
      this.view = this.aim(view)
      this.paint()
    }
    if (target === this.phase) {
      this.render()
      return 0
    }
    const from = this.phase
    this.phase = target
    this.sel.clear()
    this.ghosts.clear()
    const time = glide && !calm.matches ? this.glide(from, target, jump && view) : 0
    this.render()
    this.seat()
    this.hooks.phase?.()
    return time
  }

  glide(from, to, view) {
    const moves = []
    for (const item of this.doc.items) {
      if (item.type === 'image' || item.hide || !this.shown(item)) continue
      const a = resolve(item, from)
      const b = resolve(item, to)
      if (a === b) continue
      const d = a && b ? dist(middle(a), middle(b)) / this.unit() : 0
      if (a && b && JSON.stringify(a) === JSON.stringify(b)) continue
      moves.push({ item, a, b, d })
    }
    moves.sort((m, n) => !!m.a - !!n.a || n.d - m.d)
    const spans = new Map(moves.map((m, n) => [m.item.id, { ...m, wait: Math.min(n * 110, 660), time: m.a && m.b ? clamp(700 + m.d * 2.4, 800, 2200) : 620 }]))
    const total = Math.max(view ? 1200 : 400, ...[...spans.values()].map(s => s.wait + s.time))
    const start = performance.now()
    let now = 0
    const raw = id => clamp((now - spans.get(id).wait) / spans.get(id).time, 0, 1)
    this.tween = {
      from,
      at: id => spans.has(id) ? ease(raw(id)) : 1,
      alpha: id => {
        const s = spans.get(id)
        return !s || (s.a && s.b) ? 1 : s.b ? isBent(s.item.type) || s.item.type === 'pen' ? (raw(id) > 0 ? 1 : 0) : ease(raw(id)) : 1 - ease(raw(id))
      },
      grow: id => {
        const s = spans.get(id)
        return s && !s.a && s.b ? { grow: Math.max(0.04, ease(raw(id))) } : null
      }
    }
    const ids = [...spans.keys()]
    const begin = { ...this.view }
    const end = view && this.aim(view)
    this.trails.innerHTML = ids.map(id => spans.get(id)).filter(s => s.item.type === 'sym' && s.a && s.b && s.d > 24).map(s => `<path data-trail="${s.item.id}" fill="none" stroke="${s.item.color || (s.item.aff === 'hostile' ? '#ff8080' : '#80e0ff')}" stroke-opacity=".75" stroke-width="${3.5 * s.item.size}" stroke-linecap="round" stroke-dasharray="${2 * s.item.size} ${10 * s.item.size}"/>`).join('')
    const trails = [...this.trails.children].map(node => [node, spans.get(node.dataset.trail)])
    const step = time => {
      now = time - start
      if (end) {
        const t = ease(Math.min(1, now / total))
        const z = begin.z * (end.z / begin.z) ** t
        this.view = { x: lerp(begin.x, end.x, t), y: lerp(begin.y, end.y, t), z: t === 1 ? end.z : z }
        if (t < 1) {
          const r = this.el.getBoundingClientRect()
          const mid = v => [(r.width / 2 - v.x) / v.z, (r.height / 2 - v.y) / v.z]
          const [a, b] = [mid(begin), mid(end)]
          this.view = { x: r.width / 2 - lerp(a[0], b[0], t) * z, y: r.height / 2 - lerp(a[1], b[1], t) * z, z }
        }
        this.paint()
      }
      for (const id of ids) {
        const item = this.doc.item(id)
        if (item && raw(id) > 0) this.draw(item)
      }
      for (const [node, s] of trails) {
        const t = ease(raw(s.item.id))
        const [a, b] = [s.a[0], s.b[0]]
        node.setAttribute('d', `M${a[0]} ${a[1]}L${lerp(a[0], b[0], t)} ${lerp(a[1], b[1], t)}`)
      }
      this.hooks.run?.(Math.min(1, now / total))
      if (now < total) {
        this.frame = requestAnimationFrame(step)
        return
      }
      this.tween = null
      this.render()
      this.hooks.run?.(0)
      const old = this.trails
      if (old.children.length) {
        old.classList.add('fade')
        setTimeout(() => {
          if (!this.tween) old.innerHTML = ''
          old.classList.remove('fade')
        }, 480)
      }
    }
    this.trails.classList.remove('fade')
    this.frame = requestAnimationFrame(step)
    return total
  }

  play(on = !this.playing) {
    if (!on) return this.settle()
    const last = this.doc.board.phases.length - 1
    const how = { glide: true, jump: this.hooks.presenting?.() }
    const next = () => {
      if (this.phase >= last) {
        this.playing = null
        return this.hooks.phase?.()
      }
      const time = this.go(this.phase + 1, how)
      this.playing = setTimeout(next, time + 850)
    }
    const rewind = this.phase >= last
    if (rewind) this.go(0, { jump: how.jump })
    this.playing = setTimeout(next, rewind ? 700 : 120)
    this.hooks.phase?.()
  }
}
