import { affiliations } from './symbols.js'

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
