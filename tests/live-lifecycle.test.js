import test from 'node:test'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { boot, origin } from './_setup.js'

const env = await boot()
const { default: live } = await import('../api/live.js')
await new Promise(resolve => live.listen(0, '127.0.0.1', resolve))
const url = 'ws://127.0.0.1:' + live.address().port
test.after(async () => {
  live.closeAllConnections?.()
  live.close()
  await env.stop()
  setTimeout(() => process.exit(), 200).unref()
})

const open = (headers, path = '/api/live') => new Promise((resolve, reject) => {
  const ws = new WebSocket(url + path, { headers })
  ws.messages = []
  ws.on('message', raw => ws.messages.push(JSON.parse(raw)))
  ws.once('open', () => resolve(ws))
  ws.once('error', reject)
})
const refused = async (headers, path) => (await open(headers, path).then(() => null, error => error)).message
const next = (ws, type) => new Promise((resolve, reject) => {
  const found = ws.messages.find(m => m.t === type)
  if (found) return resolve(found)
  const timer = setTimeout(() => reject(new Error('no ' + type)), 3000)
  ws.on('message', raw => {
    const m = JSON.parse(raw)
    if (m.t === type) {
      clearTimeout(timer)
      resolve(m)
    }
  })
})
const closed = ws => new Promise(resolve => ws.readyState === 3 ? resolve(ws.closeCode) : ws.once('close', code => resolve(ws.closeCode = code)))
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

test('the upgrade requires a session, the app Origin and the exact path', async () => {
  const cookie = env.user('101010101010101010')
  assert.match(await refused({ origin }), /401/)
  assert.match(await refused({ cookie, origin: 'https://evil.example' }), /403/)
  assert.match(await refused({ cookie }), /403/)
  assert.match(await refused({ cookie, origin }, '/api/other'), /403/)
  env.store.data.set('phaseline:ban:discord:101010101010101010', '1')
  assert.match(await refused({ cookie, origin }), /403/)
  env.store.data.delete('phaseline:ban:discord:101010101010101010')
  const ws = await open({ cookie, origin })
  ws.close()
})

test('room membership: the edit key grants edit, no key joins as viewer and viewer ops are dropped', async () => {
  const id = 'hhhhhhhhhhhh'
  const { key } = env.board(id, { 'm:phases': JSON.stringify([{ id: 'p0', name: 'One', task: '', view: null }]) })
  const editor = await open({ cookie: env.user('131313131313131313'), origin })
  const viewer = await open({ cookie: env.user('141414141414141414'), origin })
  editor.send(JSON.stringify({ t: 'hello', id, key, name: 'Ed' }))
  viewer.send(JSON.stringify({ t: 'hello', id, key: 'wrong', name: 'Vi' }))
  assert.equal((await next(editor, 'init')).me.edit, true)
  assert.equal((await next(viewer, 'init')).me.edit, false)
  viewer.send(JSON.stringify({ t: 'ops', ops: [['m', 'phases', [{ name: 'Hacked' }]]], n: 1 }))
  await wait(150)
  assert.doesNotMatch(env.store.data.get('phaseline:b:' + id).get('m:phases'), /Hacked/)
  editor.send(JSON.stringify({ t: 'ops', ops: [['m', 'phases', [{ name: 'Edited' }]]], n: 1 }))
  await next(viewer, 'ops')
  assert.match(env.store.data.get('phaseline:b:' + id).get('m:phases'), /Edited/)
  editor.close()
  viewer.close()
})

test('joining a missing board ends the session with 4004', async () => {
  const ws = await open({ cookie: env.user('151515151515151515'), origin })
  ws.send(JSON.stringify({ t: 'hello', id: 'zzzzzzzzzzzz', key: 'x' }))
  await next(ws, 'end')
  assert.equal(await closed(ws), 4004)
})

test('a malformed hello closes with 4000 and a second hello is refused', async () => {
  const ws = await open({ cookie: env.user('161616161616161616'), origin })
  ws.send(JSON.stringify({ t: 'hello', id: '../etc' }))
  assert.equal(await closed(ws), 4000)
  const id = 'iiiiiiiiiiii'
  env.board(id, { 'm:phases': '[]' })
  const again = await open({ cookie: env.user('161616161616161616'), origin })
  again.send(JSON.stringify({ t: 'hello', id }))
  await next(again, 'init')
  again.send(JSON.stringify({ t: 'hello', id }))
  assert.equal(await closed(again), 4000)
})

test('deleting the board ends every member session', async () => {
  const id = 'jjjjjjjjjjjj'
  const { owner } = env.board(id, { 'm:phases': '[]' })
  const ws = await open({ cookie: env.user('171717171717171717'), origin })
  ws.send(JSON.stringify({ t: 'hello', id }))
  await next(ws, 'init')
  const boards = await import('../api/boards.js')
  const response = await boards.DELETE(env.request('/api/boards', { method: 'DELETE', headers: { cookie: env.user('171717171717171717'), origin }, body: JSON.stringify({ id, owner }) }))
  assert.equal(response.status, 200)
  assert.equal(await closed(ws), 4004)
})

test('a revocation for the account generation closes its sockets with 4003', async () => {
  env.store.data.set('phaseline:generation:181818181818181818', '2')
  const ws = await open({ cookie: env.user('181818181818181818', 2), origin })
  const other = await open({ cookie: env.user('191919191919191919'), origin })
  const { redis } = await import('../api/_store.js')
  await (await redis()).publish('phaseline:revoke', JSON.stringify({ id: '181818181818181818', gen: 2 }))
  assert.equal(await closed(ws), 4003)
  await wait(50)
  assert.equal(other.readyState, WebSocket.OPEN)
  other.close()
})

test('a session that expires or is signed out after connecting is closed on the next check', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const value = env.user('202020202020202020')
  const ws = await open({ cookie: value, origin })
  await wait(50)
  assert.equal(ws.readyState, WebSocket.OPEN)
  for (const key of [...env.store.data.keys()]) if (key.startsWith('phaseline:session:') && env.store.data.get(key).includes('202020202020202020')) env.store.data.delete(key)
  t.mock.timers.tick(15000)
  assert.equal(await closed(ws), 4003)
})
