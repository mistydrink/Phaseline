import { createHash } from 'node:crypto'
import { allow, digest, ready } from './_store.js'
import { access, cookie, random, readCookie, sessionKey, sessionName } from './_access.js'
import { failure } from './_pages.js'

const browser = '__Host-phaseline-oauth'
const transaction = (nonce, state) => 'phaseline:oauth:' + digest(nonce + ':' + state)
const lifetime = 7 * 86400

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
    const { id, username, avatar } = await discord('users/@me', { headers: { authorization: 'Bearer ' + access_token } })
    if (!/^\d{1,20}$/.test(id) || typeof id !== 'string') return failure(400)
    const check = await access(request, id)
    if (check.status !== 200) return failure(check.status)
    const profile = 'phaseline:user:' + id
    const previous = JSON.parse(await db.get(profile))
    await db.set(profile, JSON.stringify({ id, username, avatar, joined: previous?.joined || Date.now() }))
    const session = random()
    await db.set(sessionKey(session), id, { EX: lifetime })
    const response = redirect(destination(next), cookie(sessionName, session, lifetime))
    response.headers.append('set-cookie', cookie(browser, '', 0))
    return response
  } catch {
    return failure(503)
  }
}
