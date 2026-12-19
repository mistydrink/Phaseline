import * as db from './db.js'
import { affiliations } from './symbols.js'
import { cleanItem, cleanLook, cleanPoints, cleanMeta, cleanPhases, isFile, sections } from './clean.js'
import { decode, encode, blobOf } from './assets.js'
import { box } from './geometry.js'
import { scoped, current } from './prefs.js'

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
  } catch {}
}

export const uid = () => Math.random().toString(36).slice(2, 10)
const mine = (key, fallback) => {
  const at = scoped(key)
  const value = read(at, undefined)
  if (value !== undefined || at === key) return value ?? fallback
  const legacy = read(key, undefined)
  if (legacy !== undefined) write(at, legacy)
  return legacy ?? fallback
}
export const prefs = {
  get ui() { return mine('ui', null) },
  set ui(v) { write(scoped('ui'), v) },
  get name() { return mine('name', '') || current().name },
  set name(v) { write(scoped('name'), v) },
  get board() { return current().board }
}
export const fresh = () => {
  const made = blank()
  return { board: made, path: `#/b/${made.id}${prefs.board === 'image' ? '/new' : ''}` }
}

export const resolve = (item, at) => {
  if (item.type === 'image') return item.k[0]
  if (item.only != null) return item.only === at ? item.k[at] : null
  let best = -1
  for (const key in item.k) if (+key <= at && +key > best) best = +key
  return best < 0 ? null : item.k[best]
}

const depth = { image: 0, los: 1 }
export const sorted = items => items.sort((a, b) => (depth[a.type] ?? 2) - (depth[b.type] ?? 2) || a.z - b.z)

export const middle = pts => {
  const b = box(pts)
  return [b.x + b.w / 2, b.y + b.h / 2]
}

export const host = (items, p) => {
  let found
  for (const i of items) {
    if (i.type !== 'image') continue
    const b = box(i.k[0])
    if (p[0] >= b.x && p[0] <= b.x + b.w && p[1] >= b.y && p[1] <= b.y + b.h && (!found || i.z >= found.z)) found = i
  }
  return found?.id
}

const phase = (name, task = '', view = null) => ({ id: uid(), name, task, view })
const frame = extra => ({ id: uid(), title: 'Untitled', star: false, at: Date.now(), order: Object.fromEntries(sections.map(s => [s, ''])), phases: [phase('Phase 1')], items: [], files: {}, ...extra })
export const blank = () => frame()

// Original template used only to recognize old copies. Never write it to storage.
const legacySample = () => {
  const items = [
    { type: 'image', src: 'assets/map.jpg', label: 'AO Sol', light: 1.15, lockPos: true, lockSize: true, k: { 0: [[0, 0], [1600, 942]] } },
    { type: 'obj', color: '#ffffff', w: 4, label: 'OBJ A', k: { 0: [[842, 552], [1038, 728]] } },
    { type: 'pl', color: '#ffffff', w: 4, label: 'PL 1', k: { 0: [[596, 180], [626, 470], [588, 850]] } },
    { type: 'axis', color: '#80e0ff', w: 34, head: 52, k: { 1: [[330, 800], [560, 790], [815, 690]] } },
    ...[
      ['inf', 'hostile', 'squad', { 0: [[940, 640]], 2: [[1120, 590]] }],
      ['inf', 'hostile', 'team', { 0: [[790, 430]], 1: [[880, 480]], 2: [[1230, 470]] }],
      ['recon', 'friend', 'squad', { 0: [[300, 330]], 1: [[760, 250]], 2: [[1010, 330]] }],
      ['inf', 'friend', 'platoon', { 0: [[270, 790]], 1: [[650, 765]], 2: [[850, 690]] }],
      ['mortar', 'friend', 'section', { 0: [[330, 620]], 1: [[470, 650]] }]
    ].map(([unit, aff, ech, k]) => ({ type: 'sym', unit, aff, ech, color: affiliations[aff].color, k }))
  ].map((i, z) => cleanItem({ ...i, z, on: z ? 'map' : undefined }, z ? uid() : 'map'))
  return frame({
    id: 'recce-ftx',
    title: 'RECCE FTX',
    star: true,
    items,
    phases: [
      phase('Phase 1', 'Recon moves up the north road. Infantry steps off from the west.', [800, 470, 1700]),
      phase('Phase 2', 'Infantry crosses PL 1. Recon sets an OP above the town.', [780, 480, 1150]),
      phase('Phase 3', 'Infantry assaults OBJ A under mortar fire.', [930, 600, 800])
    ]
  })
}

const upgrade = async old => {
  const names = new Map()
  for (const [key, data] of Object.entries(old.assets || {})) if (await decode(data, key).catch(() => false)) names.set(key, key)
  let height
  if (old.height) {
    height = uid()
    if (!await decode(old.height, height).catch(() => false)) height = null
  }
  const items = (old.items || []).map((i, z) => {
    const k = i.type === 'image' ? { 0: Object.values(i.k || {})[0] } : i.k
    return cleanItem({ ...i, z, k, height: i.type === 'image' && height ? height : undefined }, uid())
  }).filter(Boolean)
  for (const i of items) if (i.type !== 'image') i.on = host(items, middle(Object.values(i.k)[0]))
  return frame({
    id: /^[\w-]{1,40}$/.test(old.id) ? old.id : uid(),
    title: cleanMeta('title', old.title),
    star: old.star === true,
    at: Number(old.at) || Date.now(),
    order: Object.fromEntries(sections.map(s => [s, cleanMeta(`order.${s}`, old.order?.[s])])),
    phases: cleanPhases(old.phases) || [phase('Phase 1')],
    items
  })
}

let starting
export const ready = () => starting ??= (async () => {
  const old = Object.keys(localStorage).filter(k => k.startsWith(`${root}b:`))
  for (const key of old) {
    const board = await upgrade(JSON.parse(localStorage.getItem(key))).catch(() => null)
    if (board) await db.put('boards', board)
    localStorage.removeItem(key)
  }
  for (const key of Object.keys(localStorage)) if (key.startsWith(`${root}v:`) || key === `${root}index`) localStorage.removeItem(key)
  navigator.storage?.persist?.().catch(() => {})
})()

// Ignore generated identifiers and timestamps, but retain all user changes.
const fingerprint = board => JSON.stringify(board, (key, value) =>
  key === 'id' || key === 'at' ? undefined : value)
const visible = board => board?.id === 'recce-ftx' &&
  fingerprint(board) === fingerprint(legacySample()) ? undefined : board

export const boards = {
  get: async id => visible(await db.get('boards', id)),
  async all() { return (await db.all('boards')).filter(visible).sort((a, b) => b.at - a.at) },
  save: board => db.put('boards', board),
  async remove(id) {
    await db.drop('boards', id)
    for (const key of await db.versions.keys(id)) await db.drop('versions', key)
  }
}

const used = board => {
  const keys = new Set()
  for (const i of board.items) {
    if (i.src?.startsWith('asset:')) keys.add(i.src.slice(6))
    if (i.height) keys.add(i.height)
  }
  return keys
}

export const pack = async board => {
  const { star, at, live, files, ...rest } = board
  const assets = {}
  for (const key of used(board)) {
    const blob = await blobOf(`asset:${key}`, 0, files)
    if (blob) assets[key] = await encode(blob)
  }
  return { ...rest, assets }
}

export const unpack = async raw => {
  if (!raw || !Array.isArray(raw.items) || !Array.isArray(raw.phases) || !raw.phases.length) return null
  if (raw.items.some(i => !i?.id || i.z === undefined)) return { ...await upgrade(raw), id: uid(), star: false, at: Date.now() }
  const renamed = new Map()
  const fresh = key => renamed.get(key) || renamed.set(key, uid() + uid()).get(key)
  for (const [key, data] of Object.entries(raw.assets || {})) if (/^[a-z0-9]{1,24}$/.test(key)) await decode(data, fresh(key)).catch(() => false)
  const items = raw.items.slice(0, 4000).map(i => {
    const item = cleanItem(i, i.id)
    if (item?.src?.startsWith('asset:')) item.src = `asset:${fresh(item.src.slice(6))}`
    if (item?.height) item.height = fresh(item.height)
    return item
  }).filter(Boolean)
  return frame({
    title: cleanMeta('title', raw.title),
    order: Object.fromEntries(sections.map(s => [s, cleanMeta(`order.${s}`, raw.order?.[s])])),
    phases: cleanPhases(raw.phases),
    items
  })
}

export const cleanClip = list => Array.isArray(list) ? list.slice(0, 1000).map(i => {
  const item = cleanLook(i)
  const pts = item && cleanPoints(item.type, i.pts)
  return pts && { ...item, lockPos: undefined, solo: i.solo === true, pts }
}).filter(Boolean) : []

const tidy = k => Object.fromEntries(Object.entries(k).map(([at, pts]) => [at, pts.map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100])]))
const same = new Set(['star', 'live', 'at'])

export class Doc {
  constructor(board) {
    this.board = board
    board.files ||= {}
    this.map = new Map(board.items.map(i => [i.id, i]))
    this.before = new Map()
    this.metas = new Map()
    this.past = []
    this.future = []
    this.watchers = new Set()
    this.list = null
    this.sync = null
    this.locked = false
  }

  get items() { return this.list ||= sorted([...this.map.values()]) }
  item(id) { return this.map.get(id) }
  watch(fn) {
    this.watchers.add(fn)
    return () => this.watchers.delete(fn)
  }
  emit(change) { for (const fn of this.watchers) fn(change) }

  touch(id) {
    if (!this.before.has(id)) this.before.set(id, this.map.has(id) ? JSON.stringify(this.map.get(id)) : null)
  }

  set(item, props) {
    this.touch(item.id)
    Object.assign(item, props)
  }

  place(item, pts, at) {
    this.touch(item.id)
    item.k = { ...item.k, [item.type === 'image' ? 0 : item.only ?? at]: pts }
  }

  add(item, label) {
    this.put(item)
    if (label) this.commit(label)
    return item
  }

  put(item) {
    item.id ||= uid()
    this.touch(item.id)
    item.z ??= this.top() + 1
    this.map.set(item.id, item)
    this.list = null
  }

  top() { return Math.max(0, ...[...this.map.values()].map(i => i.z)) }
  bottom() { return Math.min(0, ...[...this.map.values()].map(i => i.z)) }

  remove(ids) {
    const gone = ids.filter(id => this.map.has(id) && !this.item(id).lockPos)
    if (!gone.length) return
    for (const id of gone) {
      const kids = this.item(id).type === 'image' ? this.items.filter(i => i.on === id).map(i => i.id) : []
      for (const key of [id, ...kids]) {
        this.touch(key)
        this.map.delete(key)
      }
    }
    this.list = null
    this.commit(gone.length > 1 ? `Deleted ${gone.length} objects` : 'Deleted an object')
  }

  meta(key) { return key.startsWith('order.') ? this.board.order[key.slice(6)] : key.startsWith('file.') ? this.board.files[key.slice(5)] : this.board[key] }
  write(key, value) {
    if (key.startsWith('order.')) this.board.order[key.slice(6)] = value
    else if (key.startsWith('file.')) this.board.files[key.slice(5)] = value
    else this.board[key] = value
  }
  setMeta(key, value) {
    if (!this.metas.has(key)) this.metas.set(key, JSON.stringify(this.meta(key)))
    this.write(key, value)
  }

  commit(label, quiet) {
    if (this.locked) {
      this.revert()
      return
    }
    const items = []
    const metas = []
    for (const [id, before] of this.before) {
      const item = this.map.get(id)
      if (item) item.k = tidy(item.k)
      const after = item ? JSON.stringify(item) : null
      if (before !== after) items.push([id, before, after])
    }
    for (const [key, before] of this.metas) {
      const after = JSON.stringify(this.meta(key))
      if (before !== after) metas.push([key, before, after])
    }
    this.before.clear()
    this.metas.clear()
    if (!items.length && !metas.length) return
    const entry = { items, metas, label }
    if (!quiet) {
      this.past.push(entry)
      if (this.past.length > 150) this.past.shift()
      this.future = []
    }
    this.spread(entry, 2, label, quiet)
  }

  revert() {
    for (const [id, before] of this.before) before ? this.map.set(id, JSON.parse(before)) : this.map.delete(id)
    for (const [key, before] of this.metas) this.write(key, JSON.parse(before))
    const ids = new Set(this.before.keys())
    this.before.clear()
    this.metas.clear()
    this.list = null
    this.emit({ ids, added: new Set(), removed: new Set(), meta: true })
  }

  spread({ items, metas }, side, label, quiet) {
    const ids = new Set()
    const added = new Set()
    const removed = new Set()
    const ops = []
    for (const row of items) {
      const [id] = row
      const value = row[side] && JSON.parse(row[side])
      ids.add(id)
      if (!row[3 - side]) added.add(id)
      if (!value) removed.add(id)
      ops.push(['i', id, value])
    }
    for (const row of metas) if (!same.has(row[0])) ops.push(['m', row[0], JSON.parse(row[side])])
    if (ops.length) this.sync?.push(ops, label)
    this.emit({ ids, added, removed, meta: metas.length > 0 })
    if (!quiet && ops.length) this.snap(label, 'You')
    this.save()
  }

  step(from, to, side) {
    const entry = from.pop()
    if (!entry) return
    to.push(entry)
    for (const row of entry.items) row[side] ? this.map.set(row[0], JSON.parse(row[side])) : this.map.delete(row[0])
    for (const row of entry.metas) this.write(row[0], JSON.parse(row[side]))
    this.list = null
    this.spread(entry, side, side === 1 ? `Undid: ${entry.label}` : `Redid: ${entry.label}`)
  }

  undo() { this.step(this.past, this.future, 1) }
  redo() { this.step(this.future, this.past, 2) }

  apply(ops, { label, by } = {}) {
    const ids = new Set()
    const added = new Set()
    const removed = new Set()
    let meta = false
    for (const [kind, key, value] of ops) {
      if (kind === 'm') {
        this.write(key, value)
        meta = true
        continue
      }
      ids.add(key)
      if (value) {
        if (!this.map.has(key)) added.add(key)
        this.map.set(key, value)
      } else if (this.map.delete(key)) removed.add(key)
      this.before.delete(key)
    }
    this.list = null
    this.emit({ ids, added, removed, meta, remote: true })
    if (label) this.snap(label, by)
    this.save()
  }

  ops() {
    return [...this.items.map(i => ['i', i.id, i]), ['m', 'title', this.board.title], ['m', 'phases', this.board.phases], ...sections.map(s => ['m', `order.${s}`, this.board.order[s]]), ...Object.entries(this.board.files).filter(([, v]) => isFile(v)).map(([k, v]) => ['m', `file.${k}`, v])]
  }

  state() {
    const { title, order, phases } = this.board
    return { title, order, phases, items: this.items }
  }

  snap(label, by) {
    const now = Date.now()
    this.marks = (this.marks || []).filter(m => now - m.t < 4000)
    const last = this.marks.at(-1)
    const entry = { board: this.board.id, t: now, label, by, data: JSON.stringify(this.state()) }
    this.snaps = (this.snaps || Promise.resolve()).then(async () => {
      if (last?.label === label && last.by === by && last.key) {
        await db.versions.put(entry, last.key)
        mark.key = last.key
      } else {
        mark.key = await db.versions.add(entry)
        await db.versions.trim(this.board.id, 80)
      }
    }).catch(() => {})
    const mark = { t: now, label, by }
    this.marks.push(mark)
  }

  save() {
    clearTimeout(this.saving)
    this.saving = setTimeout(() => this.flush(), 350)
  }

  flush() {
    clearTimeout(this.saving)
    this.saving = null
    this.board.at = Date.now()
    this.board.items = this.items
    return boards.save(this.board).catch(() => this.emit({ full: true }))
  }

  restore(state) {
    const next = new Map(state.items.map(i => [i.id, i]))
    for (const id of new Set([...this.map.keys(), ...next.keys()])) {
      this.touch(id)
      next.has(id) ? this.map.set(id, next.get(id)) : this.map.delete(id)
    }
    this.list = null
    this.setMeta('title', state.title)
    this.setMeta('phases', state.phases)
    for (const s of sections) this.setMeta(`order.${s}`, state.order[s] || '')
    this.commit('Restored a version')
  }
}
