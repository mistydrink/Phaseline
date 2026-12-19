import { createHash } from 'node:crypto'
import { allow, digest, ready, atomic, userKey, generation, notifications } from './_store.js'
import { access, cookie, random, readCookie, addSession, sessionName, lifetime } from './_access.js'
import { failure } from './_pages.js'

const browser = '__Host-phaseline-oauth'
const transaction = (nonce, state) => 'phaseline:oauth:' + digest(nonce + ':' + state)

function config() {
  const { DISCORD_CLIENT_ID: client_id, DISCORD_CLIENT_SECRET: client_secret, DISCORD_REDIRECT_URI: redirect_uri } = process.env
  const url = new URL(redirect_uri)
  if (!client_id || !client_secret || (url.protocol !== 'https:' && url.hostname !== 'localhost')) throw Error('Discord configuration')
  return { client_id, client_secret, redirect_uri }
}

function redirect(location, value) {
  return new Response(null, { status: 303, headers: {
    location, 'set-cookie': value, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer'
  } })
}

function destination(path) {
  return typeof path === 'string' && /^\/(?:#\/(?:b|join)\/[\w-]{1,128}(?:\/[\w-]{1,128})?)?$/.test(path) ? path : '/'
}

export async function login(request) {
  const { db, ip, status } = await access(request)
  if (!db) return failure(status)
  try {
    const { client_id, redirect_uri } = config()
    if (request.headers.get('origin') !== new URL(redirect_uri).origin) return failure(400)
    if (ready() && !await allow(db, 'login', digest(ip), 30, 300)) return failure(429)
    const next = destination(new URLSearchParams(await request.text()).get('next'))
    const state = random()
    const nonce = random()
    const verifier = random()
    const code_challenge = createHash('sha256').update(verifier).digest('base64url')
    const query = new URLSearchParams({ client_id, redirect_uri, response_type: 'code', scope: 'identify',
      state, code_challenge, code_challenge_method: 'S256' })
    await db.set(transaction(nonce, state), JSON.stringify({ verifier, next }), { EX: 300 })
    return redirect('https://discord.com/oauth2/authorize?' + query, cookie(browser, nonce, 300))
  } catch {
    return failure(503)
  }
}

async function discord(path, options) {
  const result = await fetch('https://discord.com/api/v10/' + path, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(8000)
  })
  if (!result.ok) throw Error('Discord unavailable')
  return result.json()
}

export async function callback(request) {
  const { db, status } = await access(request)
  if (!db) return failure(status)
  const params = new URL(request.url).searchParams
  const nonce = readCookie(request.headers, browser)
  const state = params.get('state')
  const code = params.get('code')
  if (!nonce || !code || params.has('error') || !/^[\w-]{43}$/.test(state || '') ||
      params.getAll('state').length !== 1 || params.getAll('code').length !== 1) return failure(400)
  try {
    const raw = await db.getDel(transaction(nonce, state))
    if (!raw) return failure(400)
    const { verifier, next } = JSON.parse(raw)
    const body = new URLSearchParams({ ...config(), code, code_verifier: verifier, grant_type: 'authorization_code' })
    const { access_token } = await discord('oauth2/token', { method: 'POST', body })
    if (!access_token) return failure(400)
    const { id, username, avatar, global_name = null } = await discord('users/@me', { headers: { authorization: 'Bearer ' + access_token } })
    if (!/^\d{1,20}$/.test(id) || typeof id !== 'string') return failure(400)
    const check = await access(request, id)
    if (check.status !== 200) return failure(check.status)
    const key = userKey(id)
    const session = random()
    const { profile, isNew } = await atomic(db, [key, generation(id)], async (client, tx) => {
      const existing = await client.get(key)
      const previous = JSON.parse(existing)
      const gen = Number(await client.get(generation(id)))
      const now = Date.now()
      const profile = {
        ...previous, id, username, avatar, global_name, joined: previous?.joined ?? now,
        firstLoginAt: previous?.firstLoginAt ?? now, previousLoginAt: previous?.lastLoginAt ?? null,
        lastLoginAt: now, loginCount: (previous?.loginCount ?? 0) + 1
      }
      addSession(tx, request, session, id, gen, now)
      tx.set(key, JSON.stringify(profile))
      return { profile, isNew: existing === null }
    })
    const response = redirect(destination(next), cookie(sessionName, session, lifetime))
    response.headers.append('set-cookie', cookie(browser, '', 0))
    await notifyLogin({ ...profile, db, transactionKey: transaction(nonce, state) }, isNew)
    return response
  } catch {
    return failure(503)
  }
}

const date = ms => {
  if (ms == null) return 'Unknown'
  const n = Math.floor(ms / 1000)
  return '<t:' + n + ':F> (<t:' + n + ':R>)'
}

async function notifyLogin(profile, isNew) {
  try {
    const url = process.env.DISCORD_LOGIN_WEBHOOK_URL
    if (!url || !/^https:\/\/discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/.test(url)) return
    const { id, username, avatar, joined, previousLoginAt, lastLoginAt, loginCount, db, transactionKey } = profile
    const key = 'phaseline:notify:' + id + ':' + digest(transactionKey + ':' + loginCount)
    const index = notifications(id)
    const thumb = avatar && /^[\w-]+$/.test(avatar)
      ? 'avatars/' + id + '/' + avatar + '.png'
      : 'embed/avatars/' + ((BigInt(id) >> 22n) % 6n) + '.png'
    const fields = [
      ['Discord Username', username.replace(/[\\@*_~|\x60<>\[\]()#+.!-]/g, '\\$&')],
      ['Discord User ID', id],
      [isNew ? 'Account Created' : 'Previous Login', date(isNew ? joined : previousLoginAt)],
      [isNew ? 'Login Timestamp' : 'Current Login', date(lastLoginAt)],
      ['Total Logins', String(loginCount)]
    ].map(([name, value]) => ({ name, value }))
    const body = JSON.stringify({ allowed_mentions: { parse: [] }, embeds: [{
      title: isNew ? 'New Account Registered' : 'User Logged In',
      color: isNew ? 0x57F287 : 0x5865F2, fields,
      thumbnail: { url: 'https://cdn.discordapp.com/' + thumb },
      footer: { text: 'Phaseline \u2022 Authentication' }, timestamp: new Date(lastLoginAt).toISOString()
    }] })
    const deadline = Date.now() + 2500
    const signal = AbortSignal.timeout(2500)
    const deliver = async () => {
      if (!await db.set(key, '1', { NX: true, EX: 300 })) return
      await db.sAdd(index, key)
      await db.expire(index, 300)
      const post = () => fetch(url, { method: 'POST', signal, redirect: 'error', body,
        headers: { 'content-type': 'application/json' } })
      if (signal.aborted) return
      const response = await post()
      if (response.status !== 429) return
      const { retry_after } = await response.json()
      if (typeof retry_after !== 'number') return
      const delay = retry_after * 1000
      if (!(delay >= 0 && Date.now() + delay < deadline)) return
      await new Promise(resolve => setTimeout(resolve, delay))
      if (!signal.aborted) await post()
    }
    await Promise.race([deliver(), new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }))])
  } catch {}
}
