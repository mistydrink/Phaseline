import test from 'node:test'
import assert from 'node:assert/strict'
import { boot, origin } from './_setup.js'

const env = await boot()
const boards = await import('../api/boards.js')
const image = await import('../api/image.js')
const miro = await import('../api/miro.js')
const account = await import('../api/account.js')
const { GET: page } = await import('../api/page.js')
test.after(env.stop)

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)])
const ops = JSON.stringify({ ops: [['m', 'phases', [{ name: 'One' }]]] })

const routes = {
  'boards GET': headers => boards.GET(env.request('/api/boards', { headers })),
  'boards POST': headers => boards.POST(env.request('/api/boards', { method: 'POST', headers: { origin, ...headers }, body: ops })),
  'boards DELETE': headers => boards.DELETE(env.request('/api/boards', { method: 'DELETE', headers: { origin, ...headers }, body: '{}' })),
  'image POST': headers => image.POST(env.request('/api/image?b=aaaaaaaaaaaa', { method: 'POST', headers: { origin, ...headers }, body: png })),
  'miro GET': headers => miro.GET(env.request('/api/miro?action=status', { headers })),
  'account GET': headers => account.GET(env.request('/api/account', { headers }))
}

test('signed-out callers are refused by every API and see the sign-in page', async () => {
  for (const [name, call] of Object.entries(routes)) assert.equal((await call({})).status, 401, name)
  const response = await page(env.request('/'))
  assert.equal(response.status, 200)
  assert.match(await response.text(), /Sign in with Discord/)
})

test('a forged or unknown session cookie is treated as signed out', async () => {
  const cookie = '__Host-phaseline=' + 'A'.repeat(43)
  for (const [name, call] of Object.entries(routes)) assert.equal((await call({ cookie })).status, 401, name)
})

test('a session from a revoked generation is treated as signed out', async () => {
  const cookie = env.user('333333333333333333', 0)
  env.store.data.set('phaseline:generation:333333333333333333', '1')
  assert.equal((await routes['boards GET']({ cookie })).status, 401)
  env.store.data.delete('phaseline:generation:333333333333333333')
})

test('banned Discord IDs and banned IPs are refused everywhere', async () => {
  const cookie = env.user('444444444444444444')
  env.store.data.set('phaseline:ban:discord:444444444444444444', '1')
  for (const [name, call] of Object.entries(routes)) assert.equal((await call({ cookie })).status, 403, name)
  env.store.data.delete('phaseline:ban:discord:444444444444444444')
  env.store.data.set('phaseline:ban:ip:192.0.2.10', '1')
  for (const [name, call] of Object.entries(routes)) assert.equal((await call({ cookie: env.user('555555555555555555') })).status, 403, name)
  env.store.data.delete('phaseline:ban:ip:192.0.2.10')
})

test('an authenticated user can create a board and receives separate edit and owner tokens', async () => {
  const response = await routes['boards POST']({ cookie: env.user('666666666666666666') })
  assert.equal(response.status, 200)
  const { id, key, owner } = await response.json()
  assert.notEqual(key, owner)
  const stored = env.store.data.get('phaseline:b:' + id)
  assert.notEqual(stored.get('key'), key)
  assert.notEqual(stored.get('owner'), owner)
})

test('only the owner token deletes a board; the edit token and other users cannot', async () => {
  const id = 'ffffffffffff'
  const { key, owner } = env.board(id, { 'm:phases': '[]' })
  const send = (cookie, token) => boards.DELETE(env.request('/api/boards', { method: 'DELETE', headers: { cookie, origin }, body: JSON.stringify({ id, owner: token }) }))
  assert.equal((await send(env.user('777777777777777777'), key)).status, 403)
  assert.equal((await send(env.user('777777777777777777'), undefined)).status, 403)
  assert.equal(env.store.data.has('phaseline:b:' + id), true)
  assert.equal((await send(env.user('888888888888888888'), owner)).status, 200)
})

test('only the edit token uploads images; viewers and the owner token alone cannot', async () => {
  const id = 'gggggggggggg'
  const { key, owner } = env.board(id, {})
  const send = token => image.POST(env.request('/api/image?b=' + id, { method: 'POST', headers: { cookie: env.user('999999999999999999'), origin, ...(token ? { 'x-key': token } : {}) }, body: png }))
  assert.equal((await send()).status, 403)
  assert.equal((await send(owner)).status, 403)
  assert.equal((await send(key)).status, 200)
})

test('malformed board ids are rejected before any lookup', async () => {
  const cookie = env.user('121212121212121212')
  for (const id of ['', 'ABC', '../../x', 'a'.repeat(13)]) {
    assert.equal((await image.POST(env.request('/api/image?b=' + encodeURIComponent(id), { method: 'POST', headers: { cookie, origin }, body: png }))).status, 400)
    assert.equal((await boards.DELETE(env.request('/api/boards', { method: 'DELETE', headers: { cookie, origin }, body: JSON.stringify({ id }) }))).status, 400)
  }
})
