import { resolve, uid } from './store.js'
import { itemSVG, stacked, bounds, isBent, isBoxed } from './render.js'
import { box, curve, lerp, dist, angled, recognize, path, smooth } from './geometry.js'
import { sight } from './los.js'

const ns = 'http://www.w3.org/2000/svg'
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const ease = t => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
const perPhase = new Set(['arrow', 'line', 'pen', 'rect', 'ellipse', 'poly', 'text'])
const drawn = new Set(['arrow', 'line', 'rect', 'ellipse', 'pl', 'bdy', 'axis', 'obj', 'aa', 'note'])
const names = { sym: 'symbol', arrow: 'arrow', line: 'line', pen: 'stroke', rect: 'rectangle', ellipse: 'ellipse', poly: 'polygon', text: 'text', note: 'note', pl: 'phase line', bdy: 'boundary', axis: 'axis of advance', obj: 'objective', aa: 'assembly area', los: 'line of sight', image: 'image' }

export class Board {
  constructor(doc, hooks) {
    this.doc = doc
    this.hooks = hooks
    this.phase = 0
    this.tool = 'select'
    this.sel = new Set()
    this.view = { x: 0, y: 0, z: 1 }
    this.style = { color: '#ff5a5a', w: 6, head: 30, dash: false, clean: true, unit: 'inf', aff: 'friend', ech: 'squad', tac: 'pl', note: '#ffe27a' }
    this.pointers = new Map()
    this.field = null
    this.el = document.createElement('div')
    this.el.className = 'board'
    this.el.tabIndex = 0
    this.el.setAttribute('aria-label', 'Board')
    this.el.innerHTML = `<svg xmlns="${ns}" width="100%" height="100%"><g class="world"><g class="items"></g><g class="draft"></g><g class="marks"></g></g></svg><div class="edit"></div>`
    this.svg = this.el.firstChild
    this.world = this.svg.querySelector('.world')
    this.items = this.svg.querySelector('.items')
    this.draft = this.svg.querySelector('.draft')
    this.marks = this.svg.querySelector('.marks')
    this.editor = this.el.querySelector('.edit')
    this.el.addEventListener('pointerdown', e => this.down(e))
    this.el.addEventListener('pointermove', e => this.move(e))
    for (const type of ['pointerup', 'pointercancel']) this.el.addEventListener(type, e => this.up(e))
    this.el.addEventListener('wheel', e => this.wheel(e), { passive: false })
    this.el.addEventListener('dblclick', e => this.double(e))
    this.el.addEventListener('contextmenu', e => e.preventDefault())
    this.el.addEventListener('pointerleave', () => { if (!this.act && this.tool === 'sym') this.sketch('') })
    this.resize = new ResizeObserver(() => this.paint())
    this.resize.observe(this.el)
    this.stop = doc.watch(() => {
      this.sel = new Set([...this.sel].filter(id => doc.item(id)))
      this.phase = Math.min(this.phase, doc.board.phases.length - 1)
      this.render()
    })
  }

  destroy() {
    this.stop()
    this.resize.disconnect()
    cancelAnimationFrame(this.frame)
    clearTimeout(this.playing)
  }

  ctx() {
    return {
      asset: src => src.startsWith('asset:') ? this.doc.board.assets?.[src.slice(6)] || '' : src,
      sight: (item, p) => {
        if (!this.field || this.tween) return null
        const area = this.area()
        return area && sight(this.field, area, item, p)
      }
    }
  }

  area() {
    const map = this.doc.board.items.find(i => i.type === 'image')
    const pts = map && resolve(map, this.phase)
    return pts && box(pts)
  }

  pts(item) {
    const to = resolve(item, this.phase)
    if (!this.tween) return to
    const from = resolve(item, this.tween.from)
    if (!from || !to || from.length !== to.length) return to || from
    return to.map((p, n) => [lerp(from[n][0], p[0], this.tween.t), lerp(from[n][1], p[1], this.tween.t)])
  }

  alpha(item) {
    if (!this.tween) return 1
    const a = resolve(item, this.tween.from)
    const b = resolve(item, this.phase)
    return a && b ? 1 : b ? this.tween.t : 1 - this.tween.t
  }

  render() {
    const ctx = this.ctx()
    this.items.innerHTML = stacked(this.doc.board.items).map(i => {
      const pts = this.pts(i)
      return pts ? itemSVG(i, pts, ctx, this.alpha(i)) : ''
    }).join('')
    this.paint()
  }

  paint() {
    const { x, y, z } = this.view
    this.world.setAttribute('transform', `translate(${x} ${y}) scale(${z})`)
    const step = 40 * z * (z < 0.4 ? 4 : z < 0.8 ? 2 : 1)
    this.el.style.backgroundSize = `${step}px ${step}px`
    this.el.style.backgroundPosition = `${x}px ${y}px`
    this.outline()
    this.hooks.view?.()
  }

  outline() {
    if (this.tween) {
      this.marks.innerHTML = ''
      return
    }
    const z = this.view.z
    const one = this.sel.size === 1
    this.marks.innerHTML = [...this.sel].map(id => {
      const item = this.doc.item(id)
      const pts = item && this.pts(item)
      if (!pts) return ''
      const b = bounds(item, pts)
      const frame = `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" class="frame" stroke-width="${1.5 / z}"/>`
      return frame + (one && !item.lockSize ? this.handles(item, pts).map(h => `<g class="grip" data-grip="${h.n}" style="cursor:${h.cursor || 'move'}"><circle cx="${h.p[0]}" cy="${h.p[1]}" r="${14 / z}" fill="transparent"/><circle cx="${h.p[0]}" cy="${h.p[1]}" r="${6 / z}" class="dot" stroke-width="${2 / z}"/></g>`).join('') : '')
    }).join('')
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

  at(e) {
    const r = this.el.getBoundingClientRect()
    return [(e.clientX - r.left - this.view.x) / this.view.z, (e.clientY - r.top - this.view.y) / this.view.z]
  }

  hit(e) {
    return document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-id]')?.dataset.id
  }

  grouped(ids) {
    const groups = new Set(ids.map(id => this.doc.item(id)?.group).filter(Boolean))
    return [...new Set([...ids, ...this.doc.board.items.filter(i => groups.has(i.group) && this.pts(i)).map(i => i.id)])]
  }

  select(ids) {
    this.sel = new Set(this.grouped(ids))
    this.outline()
    this.hooks.select?.()
  }

  setTool(tool) {
    this.finish()
    this.tool = tool
    this.el.dataset.tool = tool
    if (tool !== 'select') this.sel.clear()
    this.outline()
    this.hooks.tool?.()
  }

  make(type, pts) {
    const s = this.style
    const base = { type, color: s.color, w: s.w, label: '', k: {} }
    if (type === 'arrow') Object.assign(base, { head: s.head, dash: s.dash })
    if (['line', 'rect', 'ellipse'].includes(type)) base.dash = s.dash
    if (type === 'axis') Object.assign(base, { w: 34, head: 52 })
    if (['pl', 'bdy', 'obj', 'aa'].includes(type)) base.w = 4
    if (type === 'bdy') base.ech = 'platoon'
    if (type === 'note') Object.assign(base, { color: s.note, text: '' })
    const count = kind => this.doc.board.items.filter(i => i.type === kind).length
    if (type === 'pl') base.label = `PL ${count('pl') + 1}`
    if (type === 'obj') base.label = `OBJ ${String.fromCharCode(65 + count('obj') % 26)}`
    if (type === 'aa') base.label = `AA ${count('aa') + 1}`
    if (perPhase.has(type)) base.only = this.phase
    base.k[this.phase] = pts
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
      if (e.button === 2 && this.corners) {
        this.close()
        return
      }
      this.act = { kind: 'pan', screen, from: screen, menu: e.button === 2 }
      return
    }
    const under = document.elementFromPoint(e.clientX, e.clientY)
    const grip = under?.closest?.('[data-grip]')?.dataset.grip
    if (grip != null && this.tool === 'select') {
      const item = this.doc.item([...this.sel][0])
      this.act = { kind: 'grip', grip, item, start: structuredClone(this.pts(item)), p, size: item.size, b: bounds(item, this.pts(item)) }
      return
    }
    const id = this.hit(e)
    const type = this.tool === 'tac' ? this.style.tac : this.tool
    if (this.tool === 'select') {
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
      if (item.lockPos) {
        this.act = { kind: 'pan', screen }
        return
      }
      if (e.altKey) this.copy(0)
      this.act = { kind: 'drag', p, start: [...this.sel].map(i => this.doc.item(i)).filter(i => !i.lockPos && this.pts(i)).map(i => [i, structuredClone(this.pts(i))]) }
    } else if (this.tool === 'sym') {
      const s = this.style
      this.doc.add({ type: 'sym', unit: s.unit, aff: s.aff, ech: s.ech, color: s.symColor || undefined, label: '', size: 1, k: { [this.phase]: [p] } }, 'Placed a symbol')
    } else if (this.tool === 'los') {
      const item = this.doc.add({ type: 'los', color: '#ffd23f', range: 320, eye: 4, relief: 120, k: { [this.phase]: [p] } }, 'Added line of sight')
      this.setTool('select')
      this.select([item.id])
    } else if (this.tool === 'text') {
      e.preventDefault()
      const item = this.make('text', [p])
      Object.assign(item, { text: '', size: Math.max(0.5, Math.min(4, 1 / this.view.z)) })
      const added = this.doc.add(item, 'Added text')
      this.setTool('select')
      this.select([added.id])
      setTimeout(() => this.edit(added.id))
    } else if (this.tool === 'ping') {
      this.ping(p)
    } else if (this.tool === 'erase') {
      this.act = { kind: 'erase' }
      this.erase(e)
    } else if (this.tool === 'pen') {
      this.act = { kind: 'pen', pts: [p], screen }
    } else if (this.tool === 'poly') {
      const pts = this.corners || []
      if (pts.length > 2 && dist(pts[0], p) * this.view.z < 14) return this.close()
      this.corners = [...pts, e.shiftKey && pts.length ? angled(pts.at(-1), p) : p]
      this.sketchPoly(p)
      this.hooks.tool?.()
    } else if (drawn.has(type)) {
      this.act = { kind: 'draw', type, a: p, b: p }
    }
  }

  move(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, [e.clientX, e.clientY])
    const p = this.at(e)
    this.cursor = p
    if (this.corners?.length) this.sketchPoly(e.shiftKey ? angled(this.corners.at(-1), p) : p)
    if (this.tool === 'sym' && !this.act && e.pointerType !== 'touch') {
      const s = this.style
      this.sketch(itemSVG({ id: 'draft', type: 'sym', unit: s.unit, aff: s.aff, ech: s.ech, color: s.symColor, size: 1 }, [p], this.ctx(), 0.6))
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
    } else if (act.kind === 'drag') {
      const [dx, dy] = [p[0] - act.p[0], p[1] - act.p[1]]
      if (!act.on && Math.hypot(dx, dy) * this.view.z < 3) return
      act.on = true
      for (const [item, pts] of act.start) this.doc.place(item, pts.map(q => [q[0] + dx, q[1] + dy]), this.phase)
      this.render()
    } else if (act.kind === 'grip') {
      act.on = true
      this.pull(act, p, e.shiftKey)
      this.render()
    } else if (act.kind === 'erase') {
      this.erase(e)
    } else if (act.kind === 'pen') {
      if (dist(act.pts.at(-1), p) * this.view.z < 2) return
      act.pts.push(p)
      this.sketch(`<path d="${smooth(act.pts)}" fill="none" stroke="${this.style.color}" stroke-width="${this.style.w}" stroke-linecap="round" stroke-linejoin="round"/>`)
      clearTimeout(this.hold)
      act.clean = null
      if (this.style.clean) this.hold = setTimeout(() => {
        act.clean = recognize(act.pts)
        if (act.clean) this.sketch(itemSVG({ ...this.make(act.clean.type, act.clean.pts), id: 'draft' }, act.clean.pts, this.ctx()))
      }, 420)
    } else if (act.kind === 'draw') {
      act.b = !e.shiftKey ? p : isBoxed(act.type) ? this.square(act.a, p) : angled(act.a, p)
      const pts = this.sized(act.type, act.a, act.b)
      this.sketch(itemSVG({ ...this.make(act.type, pts), id: 'draft' }, pts, this.ctx()))
    }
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
    if (act.kind === 'drag' && act.on) this.doc.commit(act.start.length > 1 ? `Moved ${act.start.length} objects` : `Moved ${this.name(act.start[0][0])}`)
    if (act.kind === 'grip' && act.on) this.doc.commit(`Resized ${this.name(act.item)}`)
    if (act.kind === 'erase' && act.ids?.size) this.doc.remove([...act.ids])
    if (act.kind === 'pen') {
      this.draft.innerHTML = ''
      if (act.pts.length > 2) {
        const stroke = this.doc.add(this.make('pen', act.pts), 'Drew a stroke')
        if (act.clean) {
          const shape = this.make(act.clean.type, act.clean.pts)
          this.doc.board.items = this.doc.board.items.filter(i => i.id !== stroke.id)
          this.doc.add(shape, `Cleaned up ${shape.type === 'ellipse' || shape.type === 'arrow' ? 'an' : 'a'} ${names[shape.type]}`)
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

  name(item) { return item.label || names[item.type] }
  sketch(svg) { this.draft.innerHTML = svg }

  square(a, p) {
    const s = Math.max(Math.abs(p[0] - a[0]), Math.abs(p[1] - a[1]))
    return [a[0] + s * Math.sign(p[0] - a[0] || 1), a[1] + s * Math.sign(p[1] - a[1] || 1)]
  }

  within(m) {
    const inside = p => p[0] >= m.x && p[0] <= m.x + m.w && p[1] >= m.y && p[1] <= m.y + m.h
    return this.doc.board.items.filter(i => {
      const pts = this.pts(i)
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
    this.sketch(`<path d="${path(pts)}" fill="${this.style.color}" fill-opacity=".15" stroke="${this.style.color}" stroke-width="${this.style.w}" stroke-linejoin="round"/><circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="${(near ? 11 : 7) / this.view.z}" fill="${ready ? this.style.color : '#fff'}" stroke="#17191b" stroke-width="${2 / this.view.z}"/>`)
  }

  finish() {
    const pts = this.corners?.filter((p, i, all) => !i || dist(p, all[i - 1]) * this.view.z > 4)
    this.corners = null
    this.draft.innerHTML = ''
    if (pts?.length > 2) return this.doc.add(this.make('poly', pts), 'Added polygon')
  }

  pull({ grip, item, start, size, b }, p, shift) {
    const c = start[0]
    if (grip === 'range') {
      item.range = Math.max(40, dist(c, p))
    } else if (grip === 'turn') {
      const deg = Math.atan2(p[1] - c[1], p[0] - c[0]) * 180 / Math.PI + 90
      item.rot = Math.abs(deg) < 5 ? 0 : shift ? Math.round(deg / 15) * 15 : Math.round(deg)
    } else if (grip === 'scale') {
      const o = item.type === 'text' ? [b.x, b.y] : c
      const full = Math.max(1, dist(o, [b.x + b.w, b.y + b.h]))
      item.size = Math.max(0.25, Math.min(12, size * dist(o, p) / full))
    } else if (isBoxed(item.type)) {
      const n = Number(grip)
      const fixed = [[b.x + b.w, b.y + b.h], [b.x, b.y + b.h], [b.x, b.y], [b.x + b.w, b.y]][n]
      let q = p
      if (shift || item.type === 'image') {
        const s = Math.max(Math.abs(p[0] - fixed[0]) / (b.w || 1), Math.abs(p[1] - fixed[1]) / (b.h || 1), 0.02)
        q = [fixed[0] + b.w * s * (n === 0 || n === 3 ? -1 : 1), fixed[1] + b.h * s * (n < 2 ? -1 : 1)]
      }
      this.doc.place(item, [fixed, q], this.phase)
    } else {
      const pts = structuredClone(start)
      const n = Number(grip)
      if (shift && isBent(item.type) && n !== 1) p = angled(start[n ? 0 : 2], p)
      if (isBent(item.type) && n !== 1) {
        const other = n ? start[0] : start[2]
        const old = [(start[0][0] + start[2][0]) / 2, (start[0][1] + start[2][1]) / 2]
        const mid = [(other[0] + p[0]) / 2, (other[1] + p[1]) / 2]
        const a = Math.atan2(p[1] - other[1], p[0] - other[0]) - Math.atan2(start[n][1] - other[1], start[n][0] - other[0])
        const s = dist(p, other) / (dist(start[n], other) || 1)
        const [vx, vy] = [start[1][0] - old[0], start[1][1] - old[1]]
        pts[1] = [mid[0] + (vx * Math.cos(a) - vy * Math.sin(a)) * s, mid[1] + (vx * Math.sin(a) + vy * Math.cos(a)) * s]
      }
      pts[n] = p
      this.doc.place(item, pts, this.phase)
    }
  }

  erase(e) {
    const id = this.hit(e)
    if (!id || this.doc.item(id)?.lockPos) return
    this.act.ids ??= new Set()
    this.act.ids.add(id)
    this.items.querySelector(`[data-id="${id}"]`)?.setAttribute('opacity', 0.25)
  }

  ping(p) {
    const g = document.createElementNS(ns, 'g')
    g.setAttribute('transform', `translate(${p[0]} ${p[1]}) scale(${1 / this.view.z})`)
    g.setAttribute('class', 'ping')
    g.innerHTML = `<circle r="46" stroke="${this.style.color}"/><circle r="46" stroke="${this.style.color}"/><circle r="5" fill="${this.style.color}"/>`
    this.world.append(g)
    setTimeout(() => g.remove(), 1800)
  }

  double(e) {
    if (this.tool === 'poly') return this.close()
    const id = this.hit(e)
    const item = id && this.doc.item(id)
    if (!item) return
    this.select([id])
    if (!['image', 'pen', 'poly', 'los', 'line', 'arrow', 'bdy'].includes(item.type)) this.edit(id)
  }

  edit(id) {
    const item = this.doc.item(id)
    const long = item.type === 'text' || item.type === 'note'
    const b = bounds(item, this.pts(item))
    const area = document.createElement(long ? 'textarea' : 'input')
    area.value = (long ? item.text : item.label) || ''
    area.setAttribute('aria-label', long ? 'Text' : 'Label')
    const { x, y, z } = this.view
    Object.assign(area.style, { left: `${b.x * z + x}px`, top: `${b.y * z + y}px`, width: `${Math.max(150, b.w * z)}px`, height: long ? `${Math.max(44, b.h * z)}px` : '36px' })
    this.editor.replaceChildren(area)
    this.editing = { item, key: long ? 'text' : 'label', area }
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
    const { item, key, area } = this.editing
    this.editing = null
    const live = this.doc.item(item.id)
    if (live) {
      live[key] = area.value.trimEnd()
      if (live.type === 'text' && !live.text) this.doc.board.items = this.doc.board.items.filter(i => i !== live)
    }
    this.editor.replaceChildren()
    this.doc.commit('Edited text')
    this.el.focus({ preventScroll: true })
  }

  lift() {
    return [...this.sel].map(id => this.doc.item(id)).filter(i => i && this.pts(i)).map(i => {
      const { id, k, only, lockPos, ...rest } = structuredClone(i)
      return { ...rest, solo: only != null, pts: structuredClone(this.pts(i)) }
    })
  }

  drop(lifted, by, label) {
    const groups = new Map()
    const ids = lifted.map(({ solo, pts, group, ...rest }) => {
      if (group && !groups.has(group)) groups.set(group, uid())
      const item = { ...rest, id: uid(), group: groups.get(group), k: { [this.phase]: pts.map(p => [p[0] + by[0], p[1] + by[1]]) } }
      if (solo) item.only = this.phase
      this.doc.board.items.push(item)
      return item.id
    })
    this.doc.commit(label)
    this.select(ids)
  }

  copy(by = 40) { this.drop(this.lift(), [by, by], 'Duplicated') }

  paste(lifted) {
    if (!lifted?.length) return
    const b = box(lifted.flatMap(i => i.pts))
    const at = this.cursor || this.camera()
    if (this.tool !== 'select') this.setTool('select')
    this.drop(lifted, [at[0] - b.x - b.w / 2, at[1] - b.y - b.h / 2], 'Pasted')
  }

  group(on) {
    const id = on ? uid() : undefined
    for (const i of this.sel) this.doc.item(i).group = id
    this.doc.commit(on ? 'Grouped' : 'Ungrouped')
  }

  span(value) {
    const at = this.phase
    for (const id of this.sel) {
      const item = this.doc.item(id)
      const pts = this.pts(item)
      if (value === 'one') Object.assign(item, { only: at, k: { [at]: pts } })
      else {
        delete item.only
        const keys = Object.keys(item.k).map(Number).sort((a, b) => a - b)
        if (value === 'all') item.k[0] ??= item.k[keys[0]]
        else item.k = Object.fromEntries([[at, pts], ...keys.filter(n => n > at).map(n => [n, item.k[n]])])
      }
    }
    this.doc.commit('Changed phases shown')
  }

  nudge(dx, dy) {
    for (const id of this.sel) {
      const item = this.doc.item(id)
      if (!item.lockPos) this.doc.place(item, this.pts(item).map(p => [p[0] + dx, p[1] + dy]), this.phase)
    }
    this.doc.commit('Nudged')
  }

  order(up) {
    const items = this.doc.board.items
    const picked = items.filter(i => this.sel.has(i.id))
    const rest = items.filter(i => !this.sel.has(i.id))
    this.doc.board.items = up ? [...rest, ...picked] : [...picked, ...rest]
    this.doc.commit(up ? 'Brought to front' : 'Sent to back')
  }

  wheel(e) {
    e.preventDefault()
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
    const z = Math.max(0.03, Math.min(16, this.view.z * by))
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
    const all = this.doc.board.items.map(i => [i, this.pts(i)]).filter(([, p]) => p).map(([i, p]) => bounds(i, p))
    if (!all.length) return { x: 0, y: 0, w: 1600, h: 900 }
    return box(all.flatMap(b => [[b.x, b.y], [b.x + b.w, b.y + b.h]]))
  }

  fit() {
    const b = this.extent()
    const r = this.el.getBoundingClientRect()
    const pad = this.hooks.inset?.() || [30, 30, 30, 30]
    const w = r.width - pad[1] - pad[3]
    const h = r.height - pad[0] - pad[2]
    const z = Math.min(w / b.w, h / b.h)
    const to = { x: pad[3] + (w - b.w * z) / 2 - b.x * z, y: pad[0] + (h - b.h * z) / 2 - b.y * z, z }
    this.view = to
    this.paint()
  }

  settle() {
    clearTimeout(this.playing)
    cancelAnimationFrame(this.frame)
    const was = this.playing || this.tween
    this.playing = null
    this.tween = null
    if (!was) return
    this.render()
    this.hooks.phase?.()
  }

  go(phase, jump, glide) {
    const target = Math.max(0, Math.min(this.doc.board.phases.length - 1, phase))
    this.commitEdit()
    this.finish()
    if (!glide) this.settle()
    cancelAnimationFrame(this.frame)
    this.tween = null
    const view = this.doc.board.phases[target].view
    if (jump && view) this.view = this.aim(view)
    if (target === this.phase) return this.render()
    const from = this.phase
    this.phase = target
    this.sel.clear()
    if (glide && !calm.matches) {
      const start = performance.now()
      const step = now => {
        const t = Math.min(1, (now - start) / 1200)
        this.tween = t < 1 ? { from, t: ease(t) } : null
        this.render()
        if (t < 1) this.frame = requestAnimationFrame(step)
      }
      this.tween = { from, t: 0 }
      this.frame = requestAnimationFrame(step)
    } else this.render()
    this.hooks.phase?.()
  }

  play(on = !this.playing) {
    clearTimeout(this.playing)
    this.playing = null
    if (on) {
      const last = this.doc.board.phases.length - 1
      const next = () => {
        if (this.phase >= last) {
          this.playing = null
          return this.hooks.phase?.()
        }
        this.go(this.phase + 1, false, true)
        this.playing = setTimeout(next, 2100)
      }
      const rewind = this.phase >= last && last > 0
      this.playing = setTimeout(next, rewind ? 1900 : 250)
      if (rewind) this.go(0, false, true)
    }
    this.hooks.phase?.()
  }
}
