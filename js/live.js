import { blobOf } from './assets.js'
import { cleanOps } from './clean.js'

const every = (ms, fn) => {
  let timer = null
  let args
  let last = 0
  const fire = () => {
    timer = null
    last = performance.now()
    fn(...args)
  }
  return (...a) => {
    args = a
    timer ??= setTimeout(fire, Math.max(0, ms - (performance.now() - last)))
  }
}

export const share = async doc => {
  const r = await fetch('/api/boards', { method: 'POST', body: JSON.stringify({ ops: doc.ops() }) }).catch(() => null)
  const out = await r?.json().catch(() => null)
  if (!r?.ok) throw new Error(out?.error || 'offline')
  return out
}

export const unshare = ({ id, owner }) => fetch('/api/boards', { method: 'DELETE', body: JSON.stringify({ id, owner }) }).then(r => r.ok)

export class Live {
  constructor(doc, { id, key }, name, hooks) {
    Object.assign(this, { doc, id, key, name, hooks })
    this.pending = new Map()
    this.sent = 0
    this.wait = 800
    this.people = []
    this.state = 'connecting'
    this.sending = new Set()
    this.cursor = every(60, (x, y, at) => this.say({ t: 'cursor', x, y, ...at }))
    this.drag = every(50, (list, at) => this.say({ t: 'drag', list, ...at }))
    this.picked = every(120, ids => this.say({ t: 'picked', ids }))
    this.show = every(70, show => this.say({ t: 'show', ...show }))
    doc.sync = this
    this.seen = () => {
      clearTimeout(this.idle)
      if (document.hidden) this.idle = setTimeout(() => {
        this.resting = true
        this.ws?.close()
      }, 90000)
      else if (this.resting) {
        this.resting = false
        this.open()
      }
    }
    document.addEventListener('visibilitychange', this.seen)
    this.open()
  }

  say(m) { if (this.ws?.readyState === 1 && this.state === 'on') this.ws.send(JSON.stringify(m)) }

  status(state) {
    this.state = state
    this.hooks.status?.(state)
  }

  open() {
    if (this.done) return
    const ws = this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live`)
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', id: this.id, key: this.key, name: this.name }))
    ws.onmessage = e => this.ws === ws && this.hear(JSON.parse(e.data))
    ws.onclose = () => {
      if (this.ws !== ws || this.done) return
      clearInterval(this.beat)
      this.people = []
      this.hooks.people?.([])
      this.status('connecting')
      if (this.resting) return
      clearTimeout(this.again)
      this.again = setTimeout(() => this.open(), this.wait + Math.random() * 300)
      this.wait = Math.min(this.wait * 1.8, 20000)
    }
  }

  hear(m) {
    if (m.t === 'init') return this.begin(m)
    if (m.t === 'ops') return this.merge(m)
    if (m.t === 'people') {
      this.people = m.people
      return this.hooks.people?.(m.people)
    }
    if (m.t === 'end') {
      this.close()
      return this.hooks.end?.()
    }
    this.hooks[m.t]?.(m)
  }

  begin(m) {
    this.wait = 800
    this.me = m.me
    this.doc.locked = !m.me.edit
    const ops = cleanOps(m.ops)
    const there = new Set(ops.filter(o => o[0] === 'i').map(o => o[1]))
    const gone = [...this.doc.map.keys()].filter(id => !there.has(id)).map(id => ['i', id, null])
    const mine = new Set([...this.pending.values()].map(o => o.op[0] + o.op[1]))
    const before = new Map(this.doc.items.map(i => [i.id, JSON.stringify(i)]))
    this.doc.apply([...ops, ...gone].filter(o => !mine.has(o[0] + o[1]) && !(o[0] === 'i' && o[2] && before.get(o[1]) === JSON.stringify(o[2]))))
    this.status('on')
    const again = [...this.pending.values()].map(o => o.op)
    this.pending.clear()
    if (again.length) this.push(again, 'Reconnected')
    clearInterval(this.beat)
    this.beat = setInterval(() => this.say({ t: 'beat' }), 25000)
    this.people = m.people
    this.hooks.people?.(m.people)
    this.hooks.begin?.(m)
    this.upload()
  }

  push(ops, label) {
    if (this.doc.locked) return
    const n = ++this.sent
    for (const op of ops) this.pending.set(op[0] + op[1], { op, n })
    for (let i = 0; i < ops.length; i += 150) this.say({ t: 'ops', n, ops: ops.slice(i, i + 150), label })
    this.upload()
  }

  merge(m) {
    const own = m.by === this.me?.id
    const ops = cleanOps(m.ops)
    if (own) {
      for (const [kind, key] of ops) if (this.pending.get(kind + key)?.n === m.n) this.pending.delete(kind + key)
      return
    }
    this.doc.apply(ops.filter(([kind, key]) => !this.pending.has(kind + key)), { label: m.label, by: m.name })
  }

  async upload() {
    if (this.doc.locked || this.state !== 'on') return
    const need = new Set()
    for (const i of this.doc.items) {
      if (i.src?.startsWith('asset:')) need.add(i.src.slice(6))
      if (i.height) need.add(i.height)
    }
    for (const key of need) {
      if (this.doc.board.files[key] || this.sending.has(key)) continue
      this.sending.add(key)
      try {
        const blob = await blobOf(`asset:${key}`)
        if (!blob) continue
        const r = await fetch(`/api/image?b=${this.id}`, { method: 'POST', headers: { 'x-key': this.key, 'content-type': blob.type }, body: blob })
        if (!r.ok) throw new Error()
        const { url } = await r.json()
        this.doc.setMeta(`file.${key}`, url)
        this.doc.commit('Uploaded an image', true)
      } catch {
        this.hooks.failed?.()
      } finally {
        setTimeout(() => this.sending.delete(key), 15000)
      }
    }
  }

  chat(text) { this.say({ t: 'chat', text }) }

  close() {
    this.done = true
    this.doc.sync = null
    clearTimeout(this.again)
    clearTimeout(this.idle)
    clearInterval(this.beat)
    document.removeEventListener('visibilitychange', this.seen)
    this.ws?.close()
  }
}
