import test from 'node:test'
import assert from 'node:assert/strict'
import { boot, origin } from './_setup.js'

const env = await boot()
const boards = await import('../api/boards.js')
const image = await import('../api/image.js')
const { foreign } = await import('../api/_origin.js')
test.after(env.stop)

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)])
const create = headers => boards.POST(env.request('/api/boards', { method: 'POST', headers, body: JSON.stringify({ ops: [['m', 'phases', [{ name: 'One' }]]] }) }))

test('foreign helper allows only the configured app origin', () => {
  const at = value => new Request(origin + '/api/boards', { method: 'POST', headers: value ? { origin: value } : {} })
  assert.equal(foreign(at(origin)), undefined)
  for (const bad of ['https://evil.example', 'https://example.org.evil.example', 'http://example.org', 'null', undefined]) {
    assert.equal(foreign(at(bad))?.status, 403, String(bad))
  }
  const saved = process.env.DISCORD_REDIRECT_URI
  process.env.DISCORD_REDIRECT_URI = ''
  assert.equal(foreign(at(origin))?.status, 403)
  process.env.DISCORD_REDIRECT_URI = saved
})

test('board create rejects a foreign or missing Origin and accepts the app origin', async () => {
  const cookie = env.user('222222222222222222')
  assert.equal((await create({ cookie, origin: 'https://evil.example' })).status, 403)
  assert.equal((await create({ cookie })).status, 403)
  const ok = await create({ cookie, origin })
  assert.equal(ok.status, 200)
  assert.match((await ok.json()).id, /^[a-z0-9]{12}$/)
})

test('board delete rejects a foreign Origin even with the owner token', async () => {
  const id = 'dddddddddddd'
  const { owner } = env.board(id, {})
  const cookie = env.user('222222222222222222')
  const send = headers => boards.DELETE(env.request('/api/boards', { method: 'DELETE', headers, body: JSON.stringify({ id, owner }) }))
  assert.equal((await send({ cookie, origin: 'https://evil.example' })).status, 403)
  assert.equal(env.store.data.has('phaseline:b:' + id), true)
  assert.equal((await send({ cookie, origin })).status, 200)
  assert.equal(env.store.data.has('phaseline:b:' + id), false)
})

test('image upload rejects a foreign Origin before touching the board', async () => {
  const id = 'eeeeeeeeeeee'
  const { key } = env.board(id, {})
  const cookie = env.user('222222222222222222')
  const send = headers => image.POST(env.request('/api/image?b=' + id, { method: 'POST', headers: { cookie, 'x-key': key, 'content-type': 'image/png', ...headers }, body: png }))
  assert.equal((await send({ origin: 'https://evil.example' })).status, 403)
  assert.equal(env.store.data.get('phaseline:b:' + id).has('images'), false)
  const ok = await send({ origin })
  assert.equal(ok.status, 200)
  assert.match((await ok.json()).url, /boards\/eeeeeeeeeeee/)
})

test('signed-out requests are refused before the Origin check', async () => {
  assert.equal((await create({ origin })).status, 401)
})
