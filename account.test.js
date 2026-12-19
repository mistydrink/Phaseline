import test from 'node:test'
import assert from 'node:assert/strict'
import { banKey, local, peers, random, sessionKey, sessionName, lifetime } from './api/_access.js'
import { digest, generation, indexKey, userKey, prefsKey } from './api/_store.js'
import { login, callback } from './api/_discord.js'
import { GET, POST } from './api/account.js'

const origin = 'https://example.org'
const hook = 'https://discord.com/api/webhooks/123/test'
const ip = '192.0.2.55'
const id = '123456789012345678'
const username = '@test_*'
const provider = { id, username, global_name: 'Test', avatar: null }
const prefs = { board: 'blank', ui: 'miro', hints: true, calm: false }
const secret = random()

function setup(t, deliver = () => new Response(null, { status: 204 })) {
  local.records.clear()
  Object.assign(process.env, { NODE_ENV: 'test', VERCEL: '', REDIS_URL: '', DISCORD_CLIENT_ID: '1',
    DISCORD_CLIENT_SECRET: secret, DISCORD_REDIRECT_URI: origin + '/api/callback', DISCORD_LOGIN_WEBHOOK_URL: hook })
  const sent = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/token')) return Response.json({ access_token: secret, refresh_token: secret })
    if (url.endsWith('/users/@me')) return Response.json(provider)
    sent.push({ url, payload: JSON.parse(options.body) })
    return deliver(options)
  })
  return sent
}

function req(path, cookie, body, headers = {}) {
  const request = new Request(origin + path, {
    method: body ? 'POST' : 'GET', body, headers: { cookie, origin, 'user-agent': 'TestAgent', ...headers }
  })
  peers.set(request, ip)
  return request
}

async function start() {
  const response = await login(req('/api/login', '', 'next=/'))
  const state = new URL(response.headers.get('location')).searchParams.get('state')
  const cookie = response.headers.get('set-cookie').split(';')[0]
  return () => callback(req('/api/callback?state=' + state + '&code=sample', cookie))
}

const get = cookie => GET(req('/api/account', cookie))
const post = (who, body, headers) => POST(req('/api/account', who.cookie, JSON.stringify(body), {
  'content-type': 'application/json', 'x-phaseline-csrf': who.csrf, ...headers
}))

async function signIn() {
  const result = await (await start())()
  assert.equal(result.status, 303)
  assert.equal(result.headers.get('location'), '/')
  const cookie = result.headers.get('set-cookie').split(';')[0]
  assert.ok(cookie.startsWith(sessionName + '='))
  const response = await get(cookie)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  return { cookie, ...await response.json() }
}

test('registration and returning embeds contain only the approved fields, refresh is silent', async t => {
  const sent = setup(t)
  const now = 1800000000000
  t.mock.method(Date, 'now', () => now)
  const first = await signIn()
  await get(first.cookie)
  assert.equal(sent.length, 1)
  const stamp = '<t:1800000000:F> (<t:1800000000:R>)'
  const expected = (fresh, count) => ({ url: hook, payload: { allowed_mentions: { parse: [] }, embeds: [{
    title: fresh ? 'New Account Registered' : 'User Logged In', color: fresh ? 0x57F287 : 0x5865F2,
    fields: [
      { name: 'Discord Username', value: '\\@test\\_\\*' }, { name: 'Discord User ID', value: id },
      { name: fresh ? 'Account Created' : 'Previous Login', value: stamp },
      { name: fresh ? 'Login Timestamp' : 'Current Login', value: stamp }, { name: 'Total Logins', value: String(count) }
    ],
    thumbnail: { url: 'https://cdn.discordapp.com/embed/avatars/' + ((BigInt(id) >> 22n) % 6n) + '.png' },
    footer: { text: 'Phaseline \u2022 Authentication' }, timestamp: new Date(now).toISOString()
  }] } })
  await signIn()
  assert.deepEqual(sent, [expected(true, 1), expected(false, 2)])
  for (const raw of [secret, first.cookie.split('=')[1], first.csrf, ip, 'TestAgent']) assert.ok(!JSON.stringify(sent).includes(raw))
})

test('legacy fields survive rollout, concurrent callbacks increment once each, replay is silent', async t => {
  const sent = setup(t)
  local.set(userKey(id), JSON.stringify({ joined: 12, other: { keep: true } }))
  const run = await start()
  assert.equal((await run()).status, 303)
  assert.equal((await run()).status, 400)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].payload.embeds[0].fields[2].value, 'Unknown')
  assert.equal(JSON.parse(local.get(userKey(id))).previousLoginAt, null)
  await Promise.all([signIn(), signIn(), signIn()])
  const profile = JSON.parse(local.get(userKey(id)))
  assert.equal(profile.joined, 12)
  assert.equal(profile.global_name, 'Test')
  assert.deepEqual(profile.other, { keep: true })
  assert.equal(profile.loginCount, 4)
  assert.equal(sent.length, 4)
  assert.ok(sent.every(v => v.payload.embeds[0].title === 'User Logged In'))
})

test('both bans and failed session creation suppress notifications', async t => {
  const sent = setup(t)
  for (const key of [banKey('ip', ip), banKey('discord', id)]) {
    const run = await start()
    local.set(key, '1')
    assert.equal((await run()).status, 403)
    local.del(key)
  }
  const set = local.set.bind(local)
  t.mock.method(local, 'set', (key, ...args) => {
    if (key.startsWith('phaseline:session:')) throw Error('write failed')
    return set(key, ...args)
  })
  assert.equal((await (await start())()).status, 503)
  assert.equal(local.get(userKey(id)), null)
  assert.equal(sent.length, 0)
})

test('request checks, session-bound CSRF, strict profile and preference validation and rate limits', async t => {
  setup(t)
  const a = await signIn()
  const b = await signIn()
  const body = { action: 'profile', name: '  a\u0001b ' }
  assert.equal((await get('')).status, 401)
  for (const headers of [{ origin: 'https://other.org' }, { 'x-phaseline-csrf': '' }, { 'x-phaseline-csrf': b.csrf }]) {
    assert.equal((await post(a, body, headers)).status, 403)
  }
  assert.equal((await post(a, body, { 'content-type': 'text/plain' })).status, 415)
  assert.equal((await post(a, { ...body, name: 'x'.repeat(4100) })).status, 413)
  for (const invalid of [{ ...body, id: '99' }, { ...body, name: '  ' }, { ...body, name: 'x'.repeat(33) },
    { action: 'prefs', prefs: { ...prefs, hints: 1 } }, { action: 'logout-all', id: '99' }]) {
    assert.equal((await post(a, invalid)).status, 400)
  }
  assert.equal((await post(a, body)).status, 200)
  assert.equal((await post(a, { action: 'prefs', prefs })).status, 200)
  const data = await (await get(a.cookie)).json()
  assert.equal(data.user.name, 'ab')
  assert.deepEqual(data.prefs, { ...prefs, name: 'ab' })
  assert.equal(local.get(userKey('99')), null)
  local.set('phaseline:rate:account:' + id, '30')
  assert.equal((await post(b, body)).status, 429)
})

test('current logout, legacy KEEPTTL upgrade, expired index pruning and generation revocation', async t => {
  setup(t)
  const a = await signIn()
  const b = await signIn()
  assert.equal(b.count, 2)
  assert.match((await post(a, { action: 'logout' })).headers.get('set-cookie'), /Max-Age=0/)
  assert.equal((await get(a.cookie)).status, 401)
  const legacy = random()
  const missed = random()
  local.set(sessionKey(legacy), id, { EX: 20 })
  local.set(sessionKey(missed), id, { EX: lifetime })
  const until = local.records.get(sessionKey(legacy)).until
  const cookie = sessionName + '=' + legacy
  assert.equal((await get(cookie)).status, 200)
  assert.equal(local.records.get(sessionKey(legacy)).until, until)
  assert.equal(JSON.parse(local.get(sessionKey(legacy))).gen, 0)
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 21000)
  assert.equal((await get(cookie)).status, 401)
  assert.equal((await (await get(b.cookie)).json()).count, 1)
  assert.ok(!local.sMembers(indexKey(id)).includes(digest(legacy)))
  const c = await signIn()
  local.sRem(indexKey(id), digest(c.cookie.split('=')[1]))
  assert.equal((await post(b, { action: 'logout-all' })).status, 200)
  for (const value of [b.cookie, c.cookie, sessionName + '=' + missed]) assert.equal((await get(value)).status, 401)
  assert.equal(local.pTTL(generation(id)), -1)
  await signIn()
})

test('delete checks exact username, preserves bans, board and rates, then registers again', async t => {
  const sent = setup(t)
  const a = await signIn()
  const b = await signIn()
  await post(a, { action: 'prefs', prefs })
  const keep = [banKey('discord', '99'), banKey('ip', '192.0.2.5'), 'phaseline:b:abc']
  for (const key of keep) local.set(key, '1')
  assert.equal((await post(a, { action: 'delete', username: username.toUpperCase() })).status, 400)
  assert.equal((await post(a, { action: 'delete', username })).status, 200)
  assert.equal((await get(b.cookie)).status, 401)
  for (const key of [...keep, 'phaseline:rate:account:' + id]) assert.ok(local.exists(key))
  for (const key of [userKey(id), prefsKey(id), indexKey(id)]) assert.ok(!local.exists(key))
  assert.ok(![...local.records.keys()].some(k => k.startsWith('phaseline:notify:')))
  assert.equal((await signIn()).user.loginCount, 1)
  assert.equal(sent.at(-1).payload.embeds[0].title, 'New Account Registered')
})

test('disabled and invalid webhook destinations never receive a request', async t => {
  const sent = setup(t)
  for (const url of ['', hook.replace('discord.com', 'discord.com.invalid'), hook.replace('https:', 'http:')]) {
    process.env.DISCORD_LOGIN_WEBHOOK_URL = url
    await signIn()
  }
  assert.equal(sent.length, 0)
})

for (const [name, count, deliver] of [
  ['429 within budget', 2, () => Response.json({ retry_after: 0.001 }, { status: 429 })],
  ['429 over budget', 1, () => Response.json({ retry_after: 3 }, { status: 429 })],
  ['server failure', 1, () => new Response(null, { status: 500 })],
  ['network failure', 1, () => { throw Error('network') }],
  ['timeout', 1, ({ signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)))]
]) {
  test(name + ' preserves the redirect and session', async t => {
    const sent = setup(t, deliver)
    const timer = setTimeout(() => {}, 4000)
    t.after(() => clearTimeout(timer))
    await signIn()
    assert.equal(sent.length, count)
  })
}

test('an authenticated second user cannot read, change or revoke the first account', async t => {
  setup(t)
  const first = await signIn()
  const other = '111111111111111111'
  const token = random()
  local.set(sessionKey(token), other, { EX: lifetime })
  local.set(userKey(other), JSON.stringify({ id: other, username: 'another' }))
  const cookie = sessionName + '=' + token
  const second = { cookie, ...await (await get(cookie)).json() }
  assert.equal(second.user.id, other)
  assert.equal(second.count, 1)
  assert.equal((await post(second, { action: 'profile', name: 'Another', id })).status, 400)
  assert.equal((await post(second, { action: 'logout-all' }, { 'x-phaseline-csrf': first.csrf })).status, 403)
  assert.equal((await post(second, { action: 'logout-all' })).status, 200)
  assert.equal((await get(first.cookie)).status, 200)
  assert.equal((await get(cookie)).status, 401)
})

test('a duplicate marker or notification store failure skips delivery without affecting login', async t => {
  const sent = setup(t)
  const set = local.set.bind(local)
  let claims = 0
  t.mock.method(local, 'set', (key, value, options) => {
    if (key.startsWith('phaseline:notify:') && options.NX) {
      if (++claims === 2) throw Error('unavailable')
      set(key, '1')
    }
    return set(key, value, options)
  })
  await signIn()
  await signIn()
  assert.equal(claims, 2)
  assert.equal(sent.length, 0)
})

test('a seven-day session expires even if the account remains', async t => {
  setup(t)
  const who = await signIn()
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + lifetime * 1000 + 1)
  assert.equal((await get(who.cookie)).status, 401)
  assert.ok(local.exists(userKey(id)))
})
