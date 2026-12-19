import { access, peers } from './_access.js'
import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { cleanOps, cleanPoints, isId } from '../js/clean.js'
import { ready, redis, matches, keyOf, chatOf, room, keep } from './_store.js'

const self = randomUUID().slice(0, 8)
const rooms = new Map()
const colors = ['#ff6b6b', '#4dd4ff', '#8cff8c', '#ffb14d', '#c79bff', '#ff8ad8', '#7dffe0', '#d4ff5c']
let listener

const subscriber = async () => {
  listener ??= redis().then(db => db.duplicate({ socket: { connectTimeout: 5000, reconnectStrategy: undefined } }).on('error', () => {}).connect()).catch(error => {
    listener = null
    throw error
  })
  return listener
}

const send = (ws, text) => { if (ws.readyState === 1 && ws.bufferedAmount < 4e6) ws.send(text) }
const local = (r, message, skip) => {
  const text = JSON.stringify(message)
  for (const ws of r.clients) if (ws !== skip) send(ws, text)
}
const people = r => {
  const now = Date.now()
  for (const [who, entry] of r.away) if (now - entry.t > 13000) r.away.delete(who)
  return [...[...r.clients].map(ws => ws.me), ...[...r.away.values()].flatMap(entry => entry.people)]
}
const shade = r => {
  const used = people(r).map(p => p.color)
  return colors.find(c => !used.includes(c)) || colors[used.length % colors.length]
}
const roster = r => local(r, { t: 'people', people: people(r) })

const beat = async r => {
  const db = await redis()
  const heard = await db.publish(room(r.id), JSON.stringify({ from: self, people: [...r.clients].map(ws => ws.me) }))
  r.shared = heard > 1
}

const hear = (r, text) => {
  const m = JSON.parse(text)
  if (m.end) {
    local(r, { t: 'end' })
    for (const ws of r.clients) ws.close(4004)
    return
  }
  if (m.ops) return local(r, { t: 'ops', ops: m.ops, by: m.by, n: m.n, label: m.label, name: m.name })
  if (m.chat) return local(r, { t: 'chat', ...m.chat })
  if (m.from === self) return
  if (m.batch) for (const one of m.batch) local(r, one)
  if (m.people) {
    const fresh = !r.away.has(m.from)
    r.shared = true
    if (m.people.length) r.away.set(m.from, { t: Date.now(), people: m.people })
    else r.away.delete(m.from)
    roster(r)
    if (fresh && m.people.length) beat(r).catch(() => {})
  }
}

const enter = async id => {
  let r = rooms.get(id)
  if (!r) {
    r = { id, clients: new Set(), away: new Map(), batch: [], shared: false }
    rooms.set(id, r)
    r.open = subscriber().then(db => db.subscribe(room(id), text => hear(r, text)))
    r.pulse = setInterval(() => {
      beat(r).catch(() => {})
      roster(r)
    }, 5000)
    r.flush = setInterval(() => {
      if (!r.batch.length) return
      const batch = r.batch.splice(0)
      if (r.shared) redis().then(db => db.publish(room(id), JSON.stringify({ from: self, batch }))).catch(() => {})
    }, 110)
  }
  await r.open
  return r
}

const leave = ws => {
  const r = ws.room
  if (!r || !r.clients.delete(ws)) return
  beat(r).catch(() => {})
  roster(r)
  if (r.clients.size) return
  clearInterval(r.pulse)
  clearInterval(r.flush)
  rooms.delete(r.id)
  subscriber().then(db => db.unsubscribe(room(r.id))).catch(() => {})
}

const pass = (ws, message) => {
  local(ws.room, message, ws)
  if (ws.room.shared) ws.room.batch.push(message)
}

const hello = async (ws, m) => {
  if (ws.room || ws.joining || !/^[a-z0-9]{12}$/.test(m.id)) return ws.close(4000)
  ws.joining = true
  const db = await redis()
  const r = await enter(m.id)
  const all = await db.hGetAll(keyOf(m.id))
  if (!all.key) {
    send(ws, JSON.stringify({ t: 'end' }))
    if (!r.clients.size) {
      ws.room = r
      r.clients.add(ws)
      leave(ws)
    }
    return ws.close(4004)
  }
  ws.edit = matches(m.key, all.key)
  ws.me = { id: randomUUID().slice(0, 8), name: String(m.name || 'Guest').slice(0, 24), color: shade(r), edit: ws.edit }
  const ops = Object.entries(all).filter(([k]) => k.startsWith('i:') || k.startsWith('m:')).map(([k, v]) => [k[0], k.slice(2), JSON.parse(v)])
  r.size = Object.values(all).reduce((n, v) => n + v.length, 0)
  const chat = (await db.lRange(chatOf(m.id), 0, 49)).reverse().map(x => JSON.parse(x))
  if (ws.readyState !== 1) return
  ws.room = r
  r.clients.add(ws)
  send(ws, JSON.stringify({ t: 'init', me: ws.me, ops, chat, people: people(r) }))
  roster(r)
  beat(r).catch(() => {})
  keep(db, m.id).catch(() => {})
}

const edit = async (ws, m) => {
  const ops = cleanOps(m.ops)
  const r = ws.room
  const grow = ops.reduce((n, op) => n + (op[2] === null ? 0 : JSON.stringify(op[2]).length), 0)
  if (r.size + grow > 2500000) {
    const all = await (await redis()).hVals(keyOf(r.id))
    r.size = all.reduce((n, v) => n + v.length, 0)
    if (r.size + grow > 2500000) return send(ws, JSON.stringify({ t: 'full' }))
  }
  r.size += grow
  const db = await redis()
  if (!await db.exists(keyOf(r.id))) return
  const run = db.multi()
  const set = {}
  const gone = []
  for (const [kind, key, value] of ops) {
    if (value === null) gone.push(`${kind}:${key}`)
    else set[`${kind}:${key}`] = JSON.stringify(value)
  }
  if (Object.keys(set).length) run.hSet(keyOf(r.id), set)
  if (gone.length) run.hDel(keyOf(r.id), gone)
  run.publish(room(r.id), JSON.stringify({ ops, by: ws.me.id, name: ws.me.name, n: Number(m.n) || 0, label: String(m.label || '').slice(0, 60) }))
  await run.exec()
}

const talk = async (ws, m) => {
  const text = String(m.text || '').trim().slice(0, 300)
  if (!text) return
  const chat = { name: ws.me.name, color: ws.me.color, text, at: Date.now() }
  const db = await redis()
  await db.multi().lPush(chatOf(ws.room.id), JSON.stringify(chat)).lTrim(chatOf(ws.room.id), 0, 49).publish(room(ws.room.id), JSON.stringify({ chat })).exec()
}

const num = v => Number.isFinite(v) ? Math.round(v * 10) / 10 : 0
const spot = m => ({ ph: num(m.ph), on: isId(m.on) ? m.on : null })

const receive = (ws, m) => {
  if (ws.readyState !== 1) return
  if (m.t === 'hello') return hello(ws, m)
  if (!ws.room) return
  const id = ws.me.id
  if (m.t === 'cursor') return pass(ws, { t: 'cursor', id, x: num(m.x), y: num(m.y), ...spot(m) })
  if (m.t === 'picked') return pass(ws, { t: 'picked', id, ids: (Array.isArray(m.ids) ? m.ids : []).filter(isId).slice(0, 60) })
  if (m.t === 'ping') return pass(ws, { t: 'ping', id, x: num(m.x), y: num(m.y), color: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#ffd23f', ...spot(m) })
  if (m.t === 'chat') return talk(ws, m)
  if (!ws.edit) return
  if (m.t === 'ops') return edit(ws, m)
  if (m.t === 'drag') {
    const list = (Array.isArray(m.list) ? m.list : []).slice(0, 80).map(([key, pts]) => isId(key) && cleanPoints('pen', pts.length === 1 ? [pts[0], pts[0]] : pts) && [key, pts]).filter(Boolean)
    return pass(ws, { t: 'drag', id, list, ...spot(m) })
  }
  if (m.t === 'show') return pass(ws, { t: 'show', id, name: ws.me.name, live: m.live === true, play: m.play === true, view: Array.isArray(m.view) && m.view.length === 3 && m.view.every(Number.isFinite) ? m.view : null, ...spot(m) })
}

async function check(req) {
  const request = new Request('http://local/api/live', { headers: req.headers })
  peers.set(request, req.socket.remoteAddress)
  return access(request)
}

const server = http.createServer(async (req, res) => {
  const { status } = await check(req)
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ ready: status === 200 && ready() }))
})
const wss = new WebSocketServer({ noServer: true, maxPayload: 1500000 })

let revocations
function listenRevocations(sub) {
  revocations ??= sub.subscribe('phaseline:revoke', text => {
    const { id, gen } = JSON.parse(text)
    for (const ws of wss.clients) {
      if (ws.account.id === id && ws.account.gen <= gen) ws.close(4003)
    }
  }).catch(error => {
    revocations = null
    throw error
  })
  return revocations
}

server.on('upgrade', async (req, socket, head) => {
  socket.on('error', () => socket.destroy())
  const { status, id, record } = await check(req)
  const origin = process.env.DISCORD_REDIRECT_URI
  if (status !== 200 || !ready() || !origin || req.headers.origin !== URL.parse(origin)?.origin ||
      req.url.split('?')[0] !== '/api/live') {
    const code = status === 200 ? 403 : status
    return socket.end('HTTP/1.1 ' + code + ' ' + http.STATUS_CODES[code] + '\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n')
  }
  try {
    const sub = await subscriber()
    await listenRevocations(sub)
    wss.handleUpgrade(req, socket, head, ws => {
      ws.account = { id, gen: record.gen }
      wss.emit('connection', ws)
      const verify = async () => {
        const auth = await check(req)
        if (auth.status !== 200 || auth.record.gen !== record.gen) ws.close(4003)
      }
      const timer = setInterval(verify, 15000)
      ws.once('close', () => clearInterval(timer))
      verify()
    })
  } catch {
    socket.destroy()
  }
})

wss.on('connection', ws => {
  let budget = 120
  let last = Date.now()
  let queue = Promise.resolve()
  ws.on('message', raw => {
    const now = Date.now()
    budget = Math.min(120, budget + (now - last) * 0.06)
    last = now
    if (--budget < 0) return
    let m
    try {
      m = JSON.parse(raw)
    } catch {
      return
    }
    if (!m || m.t === 'beat') return
    if (['ops', 'hello', 'chat'].includes(m.t)) queue = queue.then(() => receive(ws, m)).catch(() => ws.close(1011))
    else try {
      receive(ws, m)
    } catch {}
  })
  ws.on('close', () => leave(ws))
  ws.on('error', () => {})
})

export default server
