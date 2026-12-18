import { isIP } from 'node:net'
import { randomBytes } from 'node:crypto'
import { ready, redis, digest, reply } from './_store.js'

export class InMemoryBanStore {
  records = new Map()

  set(key, value, { EX } = {}) {
    const row = { value, until: EX ? Date.now() + EX * 1000 : Infinity }
    this.records.set(key, row)
    if (EX) setTimeout(() => {
      if (this.records.get(key) === row) this.records.delete(key)
    }, EX * 1000).unref()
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

export async function access(request, verifiedID) {
  try {
    const hosted = process.env.VERCEL === '1'
    const production = hosted || process.env.NODE_ENV === 'production'
    if (production && (!hosted || !ready())) return { status: 503 }
    const ip = normalizeIP(hosted ? request.headers.get('x-vercel-forwarded-for') : peers.get(request))
    const db = ready() ? await redis() : local
    if (await db.exists(banKey('ip', ip))) return { status: 403 }
    const session = readCookie(request.headers, sessionName)
    const id = verifiedID || (session && await db.get(sessionKey(session)))
    if (id && await db.exists(banKey('discord', id))) return { status: 403 }
    return { status: id ? 200 : 401, db, ip, id }
  } catch {
    return { status: 503 }
  }
}

export async function denied(request) {
  const { status } = await access(request)
  if (status !== 200) return reply({ error: status === 503 ? 'unavailable' : 'denied' }, status)
}
