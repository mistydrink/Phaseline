import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { access, random, sessionKey } from './_access.js'
import { allow, atomic, digest, reply } from './_store.js'

const keyFor = id => 'phaseline:miro:' + id
const stateKey = (secret, state) => 'phaseline:miro-state:' + digest(secret + ':' + state)
const lifetime = 60 * 86400
const client = () => ({
  client_id: process.env.MIRO_CLIENT_ID,
  client_secret: process.env.MIRO_CLIENT_SECRET
})
const callback = () => new URL('/api/miro', process.env.DISCORD_REDIRECT_URI)
const configured = () => Boolean(client().client_id && client().client_secret && process.env.DISCORD_REDIRECT_URI)

// Authenticate the owner alongside the encrypted grant so rows cannot be swapped.
const key = () => createHash('sha256').update('phaseline-miro-v1:' + client().client_secret).digest()
function encrypt(id, data) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  cipher.setAAD(Buffer.from(id))
  const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}
function decrypt(id, raw) {
  const b = Buffer.from(raw, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', key(), b.subarray(0,12))
  cipher.setAAD(Buffer.from(id))
  cipher.setAuthTag(b.subarray(12,28))
  return JSON.parse(Buffer.concat([cipher.update(b.subarray(28)), cipher.final()]).toString())
}

async function exchange(fields) {
  const params = new URLSearchParams({ ...client(), ...fields })
  const url = new URL('https://api.miro.com/v1/oauth/token')
  const refresh = fields.grant_type === 'refresh_token'
  if (!refresh) url.search = params
  const response = await fetch(url, {
    method: 'POST', body: refresh ? params : undefined,
    redirect: 'error', signal: AbortSignal.timeout(8000)
  })
  if (!response.ok) {
    if ([400,401,403].includes(response.status)) return null
    throw Error('Miro unavailable')
  }
  const data = await response.json()
  if (!data.access_token || !data.refresh_token || !(Number(data.expires_in) > 0)) return null
  return { token: data.access_token, refresh: data.refresh_token, expires: Date.now() + Number(data.expires_in) * 1000 }
}

export async function status({db, id}) {
  const enabled = configured()
  return reply({ enabled, connected: enabled && Boolean(await db.exists(keyFor(id))) })
}

export async function POST(request) {
  try {
    const ctx = await access(request)
    if (ctx.status !== 200) return reply({ error: 'denied' }, ctx.status)
    if (!configured()) return reply({ error: 'offline' }, 503)
    const origin = callback().origin
    if (request.headers.get('origin') !== origin || request.headers.get('x-phaseline') !== 'miro')
      return reply({ error: 'denied' }, 403)
    const { db, id, secret } = ctx
    const action = new URL(request.url).searchParams.get('action')
    if (action === 'disconnect') {
      await db.del(keyFor(id))
      return reply({ connected: false })
    }
    if (action !== 'connect') return reply({ error: 'bad' }, 400)
    if (!await allow(db, 'miro-connect', id, 10, 300)) return reply({ error: 'limited' }, 429)
    const state = random()
    await db.set(stateKey(secret, state), id, { EX: 600 })
    const params = new URLSearchParams({ client_id: client().client_id, response_type: 'code', redirect_uri: callback().href, state })
    return reply({ url: 'https://miro.com/oauth/authorize?' + params })
  } catch { return reply({ error: 'offline' }, 503) }
}

export async function complete({ db, id, secret }, query) {
  const back = result => new Response(null, { status: 303, headers: {
    location: '/#/miro/' + result, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer'
  } })
  try {
    const state = query.get('state') || ''
    if (!configured() || !/^[\w-]{43}$/.test(state) || await db.getDel(stateKey(secret,state)) !== id)
      return back('expired')
    const code = query.get('code')
    if (!code || query.has('error')) return back('cancelled')
    const grant = await exchange({ grant_type: 'authorization_code', code, redirect_uri: callback().href })
    if (!grant) return back('failed')
    const session = sessionKey(secret)
    const saved = await atomic(db, [session], async (c, tx) => {
      if (!await c.exists(session)) return false
      tx.set(keyFor(id), encrypt(id, grant), { EX: lifetime })
      return true
    })
    return back(saved ? 'connected' : 'expired')
  } catch { return back('failed') }
}

export async function miroToken({ db, id }) {
  const name = keyFor(id)
  if (!configured()) return null
  const raw = await db.get(name)
  if (!raw) return null
  const grant = decrypt(id, raw)
  if (grant.expires > Date.now() + 60000) return grant.token
  // Only one request may rotate a refresh token at a time.
  const lock = name + ':refresh:' + digest(raw)
  if (!await db.set(lock, '1', { NX: true, EX: 12 })) throw Error('Refresh in progress')
  const next = await exchange({ grant_type: 'refresh_token', refresh_token: grant.refresh })
  return atomic(db, [name], async (c, tx) => {
    if (await c.get(name) !== raw) return null
    if (next) tx.set(name, encrypt(id, next), { EX: lifetime })
    else tx.del(name)
    return next?.token
  })
}
