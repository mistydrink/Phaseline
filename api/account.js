import { access, csrfToken, cookie, sessionKey, sessionName } from './_access.js'
import { allow, atomic, digest, generation, indexKey, matches, notifications, prefsKey, reply, userKey } from './_store.js'

const deny = status => reply({ error: status === 503 ? 'unavailable' : 'denied' }, status)
const sessionPrefix = 'phaseline:session:'

async function active(db, id) {
  const key = indexKey(id)
  const members = await db.sMembers(key)
  const stale = []
  await Promise.all(members.map(async hash => {
    if (!await db.exists(sessionPrefix + hash)) stale.push(hash)
  }))
  if (stale.length) await db.sRem(key, stale)
  return members.length - stale.length
}

export async function GET(request) {
  const { status, id, db, record, secret } = await access(request)
  if (status !== 200) return deny(status)
  try {
    const [raw, prefs, count, ttl] = await Promise.all([
      db.get(userKey(id)), db.get(prefsKey(id)), active(db, id), db.pTTL(sessionKey(secret))
    ])
    if (ttl === -2) return deny(401)
    const { username, avatar, global_name, joined, firstLoginAt, previousLoginAt, lastLoginAt, loginCount, name } = JSON.parse(raw) || {}
    const user = { id, username, avatar, global_name, joined, firstLoginAt, previousLoginAt, lastLoginAt,
      previous: previousLoginAt, last: lastLoginAt, loginCount, name }
    const settings = prefs || name ? { ...JSON.parse(prefs), name } : null
    return reply({ user, prefs: settings, count, csrf: csrfToken(secret),
      session: { created: record.created, device: record.device, expires: ttl < 0 ? null : Date.now() + ttl } })
  } catch {
    return deny(503)
  }
}

const exact = (obj, keys) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  keys.length === Object.keys(obj).length && keys.every(k => Object.hasOwn(obj, k))

function valid(body) {
  switch (body?.action) {
    case 'profile':
      if (!exact(body, ['action', 'name']) || typeof body.name !== 'string') return false
      body.name = body.name.replace(/\p{Cc}/gu, '').trim()
      return body.name && [...body.name].length <= 32
    case 'prefs': {
      const p = body.prefs
      return exact(body, ['action', 'prefs']) && exact(p, ['board', 'ui', 'hints', 'calm']) &&
        ['blank', 'image'].includes(p.board) && ['miro', 'strat'].includes(p.ui) &&
        typeof p.hints === 'boolean' && typeof p.calm === 'boolean'
    }
    case 'delete':
      return exact(body, ['action', 'username']) && typeof body.username === 'string' && body.username.length > 0
    case 'logout':
    case 'logout-all':
      return exact(body, ['action'])
    default:
      return false
  }
}

async function update({ db, id, record, secret }, body) {
  const key = userKey(id)
  const sessions = indexKey(id)
  const current = sessionKey(secret)
  const gen = generation(id)
  const notify = notifications(id)
  const deleting = body.action === 'delete'
  const all = deleting || body.action === 'logout-all'
  const watch = [key, current, gen]
  if (all) watch.push(sessions)
  if (deleting) watch.push(notify)
  const result = await atomic(db, watch, async (client, tx) => {
    if (!await client.exists(current) || record.gen !== Number(await client.get(gen))) return 401
    const profile = JSON.parse(await client.get(key))
    if (body.action === 'profile') {
      if (!profile) return 401
      tx.set(key, JSON.stringify({ ...profile, name: body.name }))
    } else if (body.action === 'prefs') {
      tx.set(prefsKey(id), JSON.stringify(body.prefs))
    } else if (all) {
      if (deleting) {
        if (profile?.username !== body.username) return 400
        const keys = (await client.sMembers(notify)).filter(k => k.startsWith('phaseline:notify:' + id + ':'))
        tx.del([key, prefsKey(id), 'phaseline:miro:' + id, notify, ...keys])
      }
      const hashes = await client.sMembers(sessions)
      tx.incr(gen)
      tx.del([sessions, current, ...hashes.map(hash => sessionPrefix + hash)])
      tx.publish?.('phaseline:revoke', JSON.stringify({ id, gen: record.gen }))
    } else {
      tx.del(current)
      tx.sRem(sessions, digest(secret))
    }
    return 200
  })
  if (result !== 200) return deny(result)
  const response = reply({ ok: true })
  if (all || body.action === 'logout') response.headers.set('set-cookie', cookie(sessionName, '', 0))
  return response
}

export async function POST(request) {
  const auth = await access(request)
  if (auth.status !== 200) return deny(auth.status)
  try {
    const h = request.headers
    if (h.get('origin') !== new URL(process.env.DISCORD_REDIRECT_URI).origin ||
        !matches(h.get('x-phaseline-csrf'), auth.record.csrfDigest)) return deny(403)
    if (h.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return deny(415)
    if (!await allow(auth.db, 'account', auth.id, 30, 60)) return deny(429)
    const chunks = []
    let size = 0
    for await (const chunk of request.body || []) {
      size += chunk.length
      if (size > 4096) return deny(413)
      chunks.push(chunk)
    }
    let body
    try {
      body = JSON.parse(Buffer.concat(chunks).toString())
    } catch {
      return deny(400)
    }
    if (!valid(body)) return deny(400)
    return await update(auth, body)
  } catch {
    return deny(503)
  }
}
