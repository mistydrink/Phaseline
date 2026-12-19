import test from 'node:test'
import assert from 'node:assert/strict'
import { local, peers, random, sessionKey, sessionName } from '../api/_access.js'
import { GET } from '../api/miro.js'

const origin = 'https://example.org'
Object.assign(process.env, { NODE_ENV: 'test', VERCEL: '', REDIS_URL: '', DISCORD_REDIRECT_URI: origin + '/api/callback' })
const session = random()
local.set(sessionKey(session), '777')
const most = 4 * 1024 * 1024
let n = 0
const call = query => {
  const req = new Request(origin + '/api/miro?' + query, { headers: { cookie: sessionName + '=' + session, authorization: 'Bearer ' + random() } })
  peers.set(req, '192.0.2.' + (++n % 250))
  return GET(req)
}
const stream = (total, chunk = 65536) => new ReadableStream({
  sent: 0,
  pull(controller) {
    if (this.sent >= total) return controller.close()
    const size = Math.min(chunk, total - this.sent)
    this.sent += size
    controller.enqueue(new Uint8Array(size).fill(32))
  }
})

test('an oversized board response without content-length returns 413', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(stream(most + 10), { headers: { 'content-type': 'application/json' } }))
  const response = await call('board=abcd1234&path=items')
  assert.equal(response.status, 413)
  assert.deepEqual(await response.json(), { error: 'large' })
})

test('an oversized declared content-length returns 413 without reading the body', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(stream(10), { headers: { 'content-length': String(most + 1) } }))
  assert.equal((await call('board=abcd1234&path=board')).status, 413)
})

test('a normal board response passes through unchanged', async t => {
  const body = JSON.stringify({ data: [{ id: '1' }], cursor: 'x' })
  t.mock.method(globalThis, 'fetch', async () => new Response(body, { headers: { 'content-type': 'application/json' } }))
  const response = await call('board=abcd1234&path=items')
  assert.equal(response.status, 200)
  assert.equal(await response.text(), body)
})

test('every upstream Miro fetch carries an abort signal and a stalled upstream fails closed', async t => {
  const signals = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    signals.push(options.signal)
    if (String(url).includes('/resources/images/')) return Response.json({ url: 'https://images.miro.com/file.png' })
    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
  })
  assert.equal((await call('board=abcd1234&path=items')).status, 502)
  assert.equal((await call('board=abcd1234&image=123')).status, 502)
  assert.equal(signals.length, 3)
  for (const signal of signals) assert.ok(signal instanceof AbortSignal)
})

test('image redirects still refuse non-Miro hosts', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    if (String(url).includes('/resources/images/')) return Response.json({ url: 'https://images.miro.com/file.png' })
    return new Response(null, { status: 302, headers: { location: 'https://169.254.169.254/latest' } })
  })
  assert.equal((await call('board=abcd1234&image=123')).status, 502)
})
