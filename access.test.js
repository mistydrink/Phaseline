import * as account from './api/account.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { local, peers, normalizeIP, random, sessionKey, sessionName, banKey, access } from './api/_access.js'
import { login, callback } from './api/_discord.js'
import { GET as page } from './api/page.js'
import * as boards from './api/boards.js'
import * as miro from './api/miro.js'
import * as image from './api/image.js'
import live from './api/live.js'
import { WebSocket } from 'ws'

const origin = 'https://example.org'
const ip = '192.0.2.1'
const id = '123456789012345678'
const session = random()
const cookie = sessionName + '=' + session
Object.assign(process.env, { DISCORD_LOGIN_WEBHOOK_URL: '', NODE_ENV: 'test', VERCEL: '', REDIS_URL: '', DISCORD_CLIENT_ID: '1',
  DISCORD_CLIENT_SECRET: random(), DISCORD_REDIRECT_URI: origin + '/api/callback' })

function request(path, headers = {}, body) {
  const req = new Request(origin + path, { headers, body, method: body ? 'POST' : 'GET' })
  peers.set(req, '::ffff:' + ip)
  return req
}

local.set(sessionKey(session), id)

test('IP and Discord bans apply independently to direct pages and APIs', async () => {
  assert.equal(normalizeIP('2001:0db8:0:0::1'), '2001:db8::1')
  const headers = { cookie, 'x-vercel-forwarded-for': '1.1.1.1', 'x-forwarded-for': '1.1.1.1' }
  for (const key of [banKey('ip', ip), banKey('discord', id)]) {
    local.set(key, '1')
    for (const path of ['/', '/index.html', '/api/page']) {
      const response = await page(request(path, headers))
      assert.equal(response.status, 403)
      const body = await response.text()
      assert.match(body, /You have been barred for using Phaseline\./)
      assert.match(body, /DM misty_drink on Discord to appeal\./)
      assert.doesNotMatch(body, /main\.js/)
    }
    for (const handler of [account.GET, account.POST, boards.GET, boards.POST, boards.DELETE, image.POST, miro.GET]) {
      const result = await handler(request('/', headers))
      assert.equal(result.status, 403)
      assert.equal(result.headers.get('cache-control'), 'no-store')
    }
    local.getDel(key)
    assert.match(await (await page(request('/', headers))).text(), /main\.js/)
  }
  assert.doesNotMatch(await (await page(request('/index.html'))).text(), /main\.js/)
  for (const path of ['/terms', '/privacy']) assert.match(await (await page(request(path))).text(), /<article>/)
})

async function start(next = '/#/join/abcdefghijkl') {
  const response = await login(request('/api/login', { origin }, new URLSearchParams({ next })))
  const params = new URL(response.headers.get('location')).searchParams
  assert.equal(params.get('scope'), 'identify')
  assert.equal(params.get('code_challenge_method'), 'S256')
  const state = params.get('state')
  const browser = response.headers.get('set-cookie').split(';')[0]
  return { challenge: params.get('code_challenge'), run: (s = state, value = browser) =>
    callback(request('/api/callback?code=sample&state=' + s, { cookie: value })) }
}

test('browser-bound PKCE, expiry, concurrent replay, safe destination and post-login ban', async t => {
  const expired = await start()
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now + 301000)
  assert.equal((await expired.run()).status, 400)
  clock.mock.restore()
  let flow = await start()
  let count = 0
  const secret = random()
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/token')) {
      count++
      const verifier = options.body.get('code_verifier')
      assert.equal(createHash('sha256').update(verifier).digest('base64url'), flow.challenge)
      return Response.json({ access_token: secret, refresh_token: secret })
    }
    return Response.json({ id, username: 'test', avatar: null })
  })
  assert.equal((await flow.run(random())).status, 400)
  assert.equal((await flow.run('', '')).status, 400)
  assert.equal((await flow.run(undefined, '__Host-phaseline-oauth=' + random())).status, 400)
  const results = await Promise.all([flow.run(), flow.run()])
  assert.deepEqual(results.map(r => r.status).sort(), [303, 400])
  assert.equal(count, 1)
  const result = results.find(r => r.status === 303)
  assert.equal(result.headers.get('location'), '/#/join/abcdefghijkl')
  assert.match(result.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Lax/)
  assert.ok(!JSON.stringify([...local.records]).includes(secret))
  flow = await start('//example.net')
  assert.equal((await flow.run()).headers.get('location'), '/')
  local.set(banKey('discord', id), '1')
  flow = await start()
  assert.equal((await flow.run()).status, 403)
  local.getDel(banKey('discord', id))
})

test('authenticated Miro proxy keeps the board request and authorization intact', async t => {
  const authorization = 'Bearer ' + random()
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.miro.com/v2/boards/abcd/items?limit=50')
    assert.equal(options.headers.authorization, authorization)
    return Response.json({ data: [] })
  })
  const result = await miro.GET(request('/api/miro?board=abcd&path=items', { cookie, authorization }))
  assert.deepEqual(await result.json(), { data: [] })
  assert.deepEqual(await (await boards.GET(request('/', { cookie }))).json(), { ready: false })
})

test('blocked upgrade never connects', async t => {
  local.set(banKey('ip', '127.0.0.1'), '1')
  live.listen(0, '127.0.0.1')
  await new Promise(resolve => live.once('listening', resolve))
  t.after(() => live.close())
  const ws = new WebSocket('ws://127.0.0.1:' + live.address().port + '/api/live', { origin, headers: { cookie } })
  const err = await new Promise(resolve => ws.once('error', resolve))
  assert.match(err.message, /403/)
})

test('production never falls back, including on Redis failure', async () => {
  process.env.VERCEL = '1'
  assert.equal((await access(request('/', { cookie }))).status, 503)
  process.env.REDIS_URL = 'redis://127.0.0.1:1'
  assert.equal((await access(request('/', { cookie, 'x-forwarded-for': ip }))).status, 503)
  assert.equal((await access(request('/', { cookie, 'x-vercel-forwarded-for': ip }))).status, 503)
})
