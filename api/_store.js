import { createClient, WatchError } from 'redis'
import { createHash, randomInt, timingSafeEqual } from 'node:crypto'

const life = 60 * 60 * 24 * 60
const letters = 'abcdefghijkmnpqrstuvwxyz23456789'
let client

export const ready = () => Boolean(process.env.REDIS_URL)

export const redis = async () => {
  if (client && !(await client).isOpen) client = null
  client ??= createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 3000, reconnectStrategy: false } })
    .on('error', () => {})
    .connect()
    .catch(error => {
      client = null
      throw error
    })
  return client
}

export const token = size => Array.from({ length: size }, () => letters[randomInt(letters.length)]).join('')
export const digest = key => createHash('sha256').update(String(key)).digest('hex')
export const matches = (key, hash) => typeof key === 'string' && typeof hash === 'string' && hash.length === 64 && timingSafeEqual(Buffer.from(digest(key)), Buffer.from(hash))
export const keyOf = id => `phaseline:b:${id}`
export const chatOf = id => `phaseline:chat:${id}`
export const room = id => `phaseline:room:${id}`

export const keep = async (db, id) => {
  await Promise.all([db.expire(keyOf(id), life), db.expire(chatOf(id), life), db.zAdd('phaseline:boards', { score: Date.now() + life * 1000, value: id })])
}

export const allow = async (db, name, who, limit, seconds) => {
  const key = `phaseline:rate:${name}:${who}`
  const n = await db.incr(key)
  if (n === 1 || n > limit && await db.pTTL(key) === -1) await db.expire(key, seconds)
  return n <= limit
}

export const address = headers => {
  const get = name => headers.get ? headers.get(name) : headers[name]
  return String(get('x-vercel-forwarded-for') || 'local').split(',')[0].trim().slice(0, 60)
}

export const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

export const userKey = id => 'phaseline:user:' + id
export const indexKey = id => 'phaseline:sessions:' + id
export const generation = id => 'phaseline:generation:' + id
export const prefsKey = id => 'phaseline:prefs:' + id
export const notifications = id => 'phaseline:notifications:' + id

export async function atomic(db, keys, work) {
  if (db.transaction) return db.transaction(work)
  const client = await db.duplicate().on('error', () => {}).connect()
  try {
    for (let attempt = 0; ; attempt++) {
      await client.watch(keys)
      const tx = client.multi()
      const result = await work(client, tx)
      try {
        await tx.exec()
        return result
      } catch (error) {
        if (!(error instanceof WatchError) || attempt >= 15) throw error
      }
    }
  } finally {
    if (client.isOpen) client.destroy()
  }
}
