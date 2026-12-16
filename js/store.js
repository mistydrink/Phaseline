import { affiliations, units, echelons } from './symbols.js'

const root = 'phaseline:'
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(root + key)) ?? fallback
  } catch {
    return fallback
  }
}
const write = (key, value) => {
  try {
    localStorage.setItem(root + key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export const uid = () => Math.random().toString(36).slice(2, 10)
export const prefs = {
  get ui() { return read('ui', null) },
  set ui(v) { write('ui', v) },
  get roles() {
    return read('roles', [
      { name: 'Group leader', edit: true },
      { name: 'Platoon leader', edit: true },
      { name: 'Squad leader', edit: true },
      { name: 'Member', edit: false }
    ])
  },
  set roles(v) { write('roles', v) }
}

const sym = (unit, aff, ech, label, k) => ({ id: uid(), type: 'sym', unit, aff, ech, label, color: affiliations[aff].color, size: 1, k })
const map = src => ({ id: uid(), type: 'image', src, lockPos: true, lockSize: true, k: { 0: [[0, 0], [1600, 942]] } })
const phase = (name, task = '', view = null) => ({ id: uid(), name, task, view })

const sample = () => ({
  id: 'recce-ftx',
  title: 'RECCE FTX',
  star: true,
  at: Date.now(),
  order: { situation: '', mission: '', execution: '', sustainment: '', command: '' },
  phases: [
    phase('Phase 1', 'Recon moves up the north road. Infantry steps off from the west.', [800, 470, 1700]),
    phase('Phase 2', 'Infantry crosses PL 1. Recon sets an OP above the town.', [780, 480, 1150]),
    phase('Phase 3', 'Infantry assaults OBJ A under mortar fire.', [930, 600, 800])
  ],
  items: [
    map('assets/map.jpg'),
    { id: uid(), type: 'obj', color: '#ffffff', w: 4, label: 'OBJ A', k: { 0: [[842, 552], [1038, 728]] } },
    { id: uid(), type: 'pl', color: '#ffffff', w: 4, label: 'PL 1', k: { 0: [[596, 180], [626, 470], [588, 850]] } },
    { id: uid(), type: 'axis', color: '#80e0ff', w: 34, head: 52, label: '', k: { 0: [[330, 800], [560, 790], [815, 690]] } },
    sym('inf', 'hostile', 'squad', '', { 0: [[940, 640]], 2: [[1120, 590]] }),
    sym('inf', 'hostile', 'team', '', { 0: [[790, 430]], 1: [[880, 480]], 2: [[1230, 470]] }),
    sym('recon', 'friend', 'squad', '', { 0: [[300, 330]], 1: [[760, 250]], 2: [[1010, 330]] }),
    sym('inf', 'friend', 'platoon', '', { 0: [[270, 790]], 1: [[650, 765]], 2: [[850, 690]] }),
    sym('mortar', 'friend', 'section', '', { 0: [[330, 620]], 1: [[470, 650]] })
  ]
})

export const blank = () => ({
  id: uid(),
  title: 'Untitled',
  star: false,
  at: Date.now(),
  order: { situation: '', mission: '', execution: '', sustainment: '', command: '' },
  phases: [phase('Phase 1')],
  items: []
})

export const boards = {
  ids() {
    const ids = read('index', null)
    if (ids) return ids
    this.save(sample())
    return read('index', [])
  },
  get: id => read('b:' + id, null),
  all() { return this.ids().map(this.get).filter(Boolean).sort((a, b) => b.at - a.at) },
  save(b) {
    const ok = write('b:' + b.id, b)
    const ids = read('index', [])
    if (!ids.includes(b.id)) write('index', [...ids, b.id])
    return ok
  },
  remove(id) {
    for (const key of ['b:', 'v:']) localStorage.removeItem(root + key + id)
    write('index', read('index', []).filter(x => x !== id))
  }
}

export const resolve = (item, at) => {
  if (item.only != null && item.only !== at) return null
  let pts = null
  for (const key of Object.keys(item.k).map(Number).sort((a, b) => a - b)) if (key <= at) pts = item.k[key]
  return pts
}

export class Doc {
  constructor(board) {
    this.board = board
    this.past = []
    this.future = []
    this.now = JSON.stringify(board)
    this.versions = read('v:' + board.id, [])
    this.watchers = new Set()
    this.full = false
  }

  watch(fn) {
    this.watchers.add(fn)
    return () => this.watchers.delete(fn)
  }

  emit() { for (const fn of this.watchers) fn() }
  item(id) { return this.board.items.find(i => i.id === id) }

  place(item, pts, at) { item.k[item.only ?? at] = pts }

  add(item, label) {
    this.board.items.push({ id: uid(), ...item })
    this.commit(label)
    return this.board.items.at(-1)
  }

  remove(ids) {
    const gone = new Set(ids.filter(id => !this.item(id)?.lockPos))
    if (!gone.size) return
    this.board.items = this.board.items.filter(i => !gone.has(i.id))
    this.commit(gone.size > 1 ? `Deleted ${gone.size} objects` : 'Deleted an object')
  }

  commit(label) {
    const next = JSON.stringify(this.board)
    if (next === this.now) return
    this.past.push(this.now)
    if (this.past.length > 80) this.past.shift()
    this.future = []
    this.record(label)
    this.now = next
    this.save()
  }

  record(label) {
    const top = this.versions[0]
    const entry = { t: Date.now(), label, data: JSON.stringify(this.board) }
    if (top && top.label === label && entry.t - top.t < 5000) this.versions[0] = entry
    else this.versions.unshift(entry)
    if (!this.versions.some(v => v.label === 'Opened')) this.versions.push({ t: entry.t - 1, label: 'Opened', data: this.now })
    if (this.versions.length > 60) this.versions = [...this.versions.slice(0, 59), this.versions.at(-1)]
  }

  save() {
    this.board.at = Date.now()
    this.full = !boards.save(this.board)
    while (!write('v:' + this.board.id, this.versions) && this.versions.length > 1) this.versions.length = Math.floor(this.versions.length / 2)
    this.emit()
  }

  step(from, to) {
    if (!from.length) return
    to.push(this.now)
    this.now = from.pop()
    this.board = JSON.parse(this.now)
    this.save()
  }

  undo() { this.step(this.past, this.future) }
  redo() { this.step(this.future, this.past) }

  restore(v) {
    this.board = { ...JSON.parse(v.data), id: this.board.id }
    this.commit('Restored a version')
  }
}

const number = (v, low, high, fallback) => Number.isFinite(v) ? Math.max(low, Math.min(high, v)) : fallback
const words = (v, max) => typeof v === 'string' ? v.slice(0, max) : ''
const picture = v => typeof v === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v)
const points = { sym: 1, text: 1, los: 1, rect: 2, ellipse: 2, obj: 2, aa: 2, image: 2, note: 2, pen: 2, poly: 3, arrow: 3, line: 3, axis: 3, pl: 3, bdy: 3 }
const shape = (type, pts) => Array.isArray(pts) && pts.length >= points[type] && pts.length < 20000 && pts.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) ? pts.map(p => [p[0], p[1]]) : null

export const cleanItem = i => {
  if (!i || !Object.hasOwn(points, i.type)) return null
  const out = { type: i.type, label: words(i.label, 60) }
  if (/^#[0-9a-f]{6}$/i.test(i.color)) out.color = i.color
  else if (i.type !== 'sym') out.color = '#ffffff'
  if (['note', 'text'].includes(i.type)) out.text = words(i.text, 4000)
  if (i.type === 'sym') Object.assign(out, { unit: Object.hasOwn(units, i.unit) ? i.unit : 'any', aff: Object.hasOwn(affiliations, i.aff) ? i.aff : 'friend' })
  if (['sym', 'bdy'].includes(i.type)) out.ech = Object.hasOwn(echelons, i.ech) ? i.ech : 'squad'
  out.w = number(i.w, 1, 200, 5)
  out.head = number(i.head, 4, 400, 30)
  out.size = number(i.size, 0.25, 12, 1)
  out.rot = number(i.rot, -360, 360, 0)
  if (i.fill != null) out.fill = number(i.fill, 0, 1, 0.15)
  if (i.type === 'los') Object.assign(out, { range: number(i.range, 40, 4000, 320), eye: number(i.eye, 0, 200, 4), relief: number(i.relief, 1, 2000, 120) })
  if (i.type === 'image') {
    if (typeof i.src !== 'string' || !/^(assets\/map\.jpg|asset:[a-z0-9]+)$/.test(i.src)) return null
    out.src = i.src
  }
  for (const key of ['dash', 'lockSize', 'lockPos']) if (i[key] === true) out[key] = true
  if (/^[a-z0-9]{1,20}$/.test(i.group)) out.group = i.group
  return out
}

export const cleanClip = list => Array.isArray(list) ? list.slice(0, 2000).map(i => {
  const item = cleanItem(i)
  const pts = item && shape(item.type, i.pts)
  return pts && { ...item, lockPos: undefined, solo: i.solo === true, pts }
}).filter(Boolean) : []

export const cleanBoard = raw => {
  if (!raw || !Array.isArray(raw.items) || !Array.isArray(raw.phases) || !raw.phases.length) return null
  const base = blank()
  const phases = raw.phases.slice(0, 100).map((p, n) => phase(words(p?.name, 40) || `Phase ${n + 1}`, words(p?.task, 20000), Array.isArray(p?.view) && p.view.length === 3 && p.view.every(Number.isFinite) && p.view[2] > 0 ? p.view : null))
  const assets = {}
  for (const [key, src] of Object.entries(raw.assets || {})) if (/^[a-z0-9]+$/.test(key) && picture(src)) assets[key] = src
  const items = raw.items.slice(0, 5000).map(i => {
    const item = cleanItem(i)
    if (!item) return null
    const k = {}
    for (const [key, pts] of Object.entries(i.k || {})) {
      const good = /^\d{1,3}$/.test(key) && Number(key) < phases.length && shape(item.type, pts)
      if (good) k[key] = good
    }
    if (!Object.keys(k).length) return null
    if (Number.isInteger(i.only) && k[i.only]) item.only = i.only
    return { ...item, id: uid(), k }
  }).filter(Boolean)
  return { ...base, title: words(raw.title, 80) || 'Untitled', order: Object.fromEntries(Object.keys(base.order).map(key => [key, words(raw.order?.[key], 20000)])), phases, items, assets, ...(picture(raw.height) ? { height: raw.height } : {}) }
}
