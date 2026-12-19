import { isIP } from 'node:net'
import { randomBytes } from 'node:crypto'
import { ready, redis, digest, reply, atomic, generation, indexKey } from './_store.js'

export class InMemoryBanStore {
  records = new Map()

  pending = Promise.resolve()

  transaction(work) {
    const run = this.pending.then(async () => {
      const ops = []
      const tx = {}
      for (const name of ['set', 'del', 'sAdd', 'sRem', 'expire', 'incr']) {
        tx[name] = (...args) => ops.push(() => this[name](...args))
      }
      const result = await work(this, tx)
      const snapshot = new Map(this.records)
      try {
        for (const op of ops) op()
      } catch (error) {
        this.records = snapshot
        throw error
      }
      return result
    })
    this.pending = run.catch(() => {})
    return run
  }

  set(key, value, { EX, NX, KEEPTTL } = {}) {
    if (NX && this.exists(key)) return null
    const until = KEEPTTL ? this.records.get(key)?.until : EX && Date.now() + EX * 1000
    const row = { value, until: until ?? Infinity }
    this.records.set(key, row)
    // Longer TTLs are checked lazily by get(). Node clamps overflowing timers to 1 ms.
    if (row.until - Date.now() <= 2147483647) setTimeout(() => {
      if (this.records.get(key) === row) this.records.delete(key)
    }, row.until - Date.now()).unref()
    return 'OK'
  }

  del(keys) {
    return [keys].flat().filter(key => this.records.delete(key)).length
  }

  incr(key) {
    const n = Number(this.get(key)) + 1
    this.set(key, String(n), { KEEPTTL: true })
    return n
  }

  expire(key, seconds) {
    if (!this.exists(key)) return 0
    this.set(key, this.get(key), { EX: seconds })
    return 1
  }

  pTTL(key) {
    if (!this.exists(key)) return -2
    const until = this.records.get(key).until
    return Number.isFinite(until) ? until - Date.now() : -1
  }

  sMembers(key) {
    return [...(this.get(key) || [])]
  }

  sAdd(key, values) {
    const set = new Set(this.sMembers(key))
    const before = set.size
    for (const value of [values].flat()) set.add(value)
    this.set(key, set, { KEEPTTL: true })
    return set.size - before
  }

  sRem(key, values) {
    const set = new Set(this.sMembers(key))
    const before = set.size
    for (const value of [values].flat()) set.delete(value)
    if (set.size) this.set(key, set, { KEEPTTL: true })
    else this.del(key)
    return before - set.size
  }

  get(key) {
    const row = this.records.get(key)
    if (row && row.until > Date.now()) return row.value
    this.records.delete(key)
    return null
  }

  getDel(key) {
    const value = this.get(key)
    this.records.delete(key)
    return value
  }

  exists(key) {
    return this.get(key) !== null
  }
}

export const local = new InMemoryBanStore()
export const peers = new WeakMap()
export const random = () => randomBytes(32).toString('base64url')
export const banKey = (kind, value) => 'phaseline:ban:' + kind + ':' + value
export const sessionKey = value => 'phaseline:session:' + digest(value)
export const sessionName = '__Host-phaseline'
export const cookie = (name, value, seconds) => name + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + seconds

export function normalizeIP(raw) {
  const ip = raw?.trim()
  if (!ip || ip.includes('%') || !isIP(ip)) throw Error('Missing address')
  if (isIP(ip) === 4) return ip
  const canonical = new URL('http://[' + ip + ']').hostname.slice(1, -1)
  const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(canonical)
  if (!mapped) return canonical
  return mapped.slice(1).flatMap(hex => [parseInt(hex, 16) >> 8, parseInt(hex, 16) & 255]).join('.')
}

export function readCookie(headers, name) {
  const item = (headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))
  const value = item?.slice(name.length + 1)
  return /^[\w-]{43}$/.test(value || '') ? value : null
}

export const lifetime = 7 * 86400
export const csrfToken = secret => digest('csrf:' + secret)

export function addSession(tx, request, secret, id, gen, created, legacy = false) {
  const ua = request.headers.get('user-agent') || ''
  const browser = /Edg\//.test(ua) ? 'Edge' : ua.match(/Firefox|Chrome|Safari/)?.[0] || 'Browser'
  const os = ua.match(/Windows|iPhone|iPad|Android|Mac OS|Linux/i)?.[0]
  const device = os ? browser + ' on ' + os : browser
  const session = { id, created, device, csrfDigest: digest(csrfToken(secret)), gen }
  tx.set(sessionKey(secret), JSON.stringify(session), legacy ? { KEEPTTL: true } : { EX: lifetime })
  tx.sAdd(indexKey(id), digest(secret))
  tx.expire(indexKey(id), lifetime)
  return session
}

async function resolveSession(db, request, secret) {
  const key = sessionKey(secret)
  const raw = await db.get(key)
  if (!raw) return null
  if (/^\d{1,20}$/.test(raw)) {
    return atomic(db, [key, generation(raw)], async (client, tx) => {
      const row = await client.get(key)
      if (!row || Number(await client.get(generation(raw)))) return null
      if (row !== raw) return JSON.parse(row)
      const ttl = await client.pTTL(key)
      if (ttl === -2) return null
      return addSession(tx, request, secret, raw, 0, ttl < 0 ? null : Date.now() + ttl - lifetime * 1000, true)
    })
  }
  const session = JSON.parse(raw)
  return session.gen === Number(await db.get(generation(session.id))) ? session : null
}

export async function access(request, verifiedID) {
  try {
    const hosted = process.env.VERCEL === '1'
    const production = hosted || process.env.NODE_ENV === 'production'
    if (production && (!hosted || !ready())) return { status: 503 }
    const ip = normalizeIP(hosted ? request.headers.get('x-vercel-forwarded-for') : peers.get(request))
    const db = ready() ? await redis() : local
    if (await db.exists(banKey('ip', ip))) return { status: 403 }
    const session = readCookie(request.headers, sessionName)
    const record = !verifiedID && session ? await resolveSession(db, request, session) : null
    const id = verifiedID || record?.id
    if (id && await db.exists(banKey('discord', id))) return { status: 403 }
    return { status: id ? 200 : 401, db, ip, id, record, secret: session }
  } catch {
    return { status: 503 }
  }
}

export async function denied(request) {
  const { status } = await access(request)
  if (status !== 200) return reply({ error: status === 503 ? 'unavailable' : 'denied' }, status)
}
