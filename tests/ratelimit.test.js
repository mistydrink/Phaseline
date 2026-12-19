import test from 'node:test'
import assert from 'node:assert/strict'
import { boot } from './_setup.js'

const env = await boot()
const { allow, redis } = await import('../api/_store.js')
test.after(env.stop)

test('a rate-limit key left without a TTL gets one on the next over-limit call', async () => {
  const db = await redis()
  const key = 'phaseline:rate:create:198.51.100.7'
  env.store.data.set(key, '50')
  env.store.until.delete(key)
  assert.equal(await db.pTTL(key), -1)
  assert.equal(await allow(db, 'create', '198.51.100.7', 10, 3600), false)
  const ttl = await db.pTTL(key)
  assert.ok(ttl > 3590000 && ttl <= 3600000, String(ttl))
})

test('the window opens again after the TTL expires', async t => {
  const db = await redis()
  const who = '198.51.100.8'
  for (let i = 0; i < 3; i++) assert.equal(await allow(db, 'x', who, 3, 60), true)
  assert.equal(await allow(db, 'x', who, 3, 60), false)
  env.store.until.set('phaseline:rate:x:' + who, Date.now() - 1)
  assert.equal(await allow(db, 'x', who, 3, 60), true)
})

test('an existing TTL is not extended while the caller stays over the limit', async () => {
  const db = await redis()
  const key = 'phaseline:rate:y:198.51.100.9'
  for (let i = 0; i < 3; i++) await allow(db, 'y', '198.51.100.9', 1, 60)
  const end = env.store.until.get(key)
  await allow(db, 'y', '198.51.100.9', 1, 60)
  assert.equal(env.store.until.get(key), end)
})

test('the in-memory fallback store also recovers a key without a TTL', async () => {
  const { InMemoryBanStore } = await import('../api/_access.js')
  const local = new InMemoryBanStore()
  local.set('phaseline:rate:z:a', '9')
  assert.equal(await allow(local, 'z', 'a', 2, 60), false)
  assert.ok(local.pTTL('phaseline:rate:z:a') > 0)
})
