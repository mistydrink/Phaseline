import { denied } from './_access.js'
import { foreign } from './_origin.js'
import { del } from '@vercel/blob'
import { cleanOps } from '../js/clean.js'
import { ready, redis, token, digest, matches, keyOf, chatOf, room, keep, allow, address, reply } from './_store.js'

const most = 100
const full = 22 * 1024 * 1024
const blobHost = /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/

export const ownFile = (id, value) => {
  const url = typeof value === 'string' ? URL.parse(value) : null
  return url?.protocol === 'https:' && blobHost.test(url.hostname) && url.pathname.startsWith('/boards/' + id + '-')
}

export async function GET(request) {
  const block = await denied(request)
  if (block) return block
  return reply({ ready: ready() })
}

export async function POST(request) {
  const block = await denied(request) || foreign(request)
  if (block) return block
  if (!ready()) return reply({ error: 'offline' }, 503)
  const text = await request.text()
  if (text.length > 1500000) return reply({ error: 'large' }, 413)
  let ops
  try {
    ops = cleanOps(JSON.parse(text).ops)
  } catch {
    return reply({ error: 'bad' }, 400)
  }
  if (!ops.some(([kind, key]) => kind === 'm' && key === 'phases')) return reply({ error: 'bad' }, 400)
  const db = await redis()
  if (!await allow(db, 'create', address(request.headers), 10, 3600)) return reply({ error: 'slow' }, 429)
  await db.zRemRangeByScore('phaseline:boards', 0, Date.now())
  const used = Number(/used_memory:(\d+)/.exec(await db.info('memory'))?.[1] || 0)
  if (await db.zCard('phaseline:boards') >= most || used > full) return reply({ error: 'full' }, 507)
  const id = token(12)
  const key = token(24)
  const owner = token(24)
  const fields = { key: digest(key), owner: digest(owner) }
  for (const [kind, name, value] of ops) if (value !== null) fields[`${kind}:${name}`] = JSON.stringify(value)
  await db.hSet(keyOf(id), fields)
  await keep(db, id)
  return reply({ id, key, owner })
}

export async function DELETE(request) {
  const block = await denied(request) || foreign(request)
  if (block) return block
  if (!ready()) return reply({ error: 'offline' }, 503)
  const { id, owner } = await request.json().catch(() => ({}))
  if (!/^[a-z0-9]{12}$/.test(id)) return reply({ error: 'bad' }, 400)
  const db = await redis()
  if (!matches(owner, await db.hGet(keyOf(id), 'owner'))) return reply({ error: 'denied' }, 403)
  const all = await db.hGetAll(keyOf(id))
  const files = Object.entries(all).filter(([name]) => name.startsWith('m:file.')).map(([, v]) => JSON.parse(v)).filter(v => ownFile(id, v))
  await db.publish(room(id), JSON.stringify({ end: true }))
  await Promise.all([db.del(keyOf(id)), db.del(chatOf(id)), db.zRem('phaseline:boards', id)])
  if (files.length) await del(files).catch(() => {})
  return reply({ ok: true })
}
