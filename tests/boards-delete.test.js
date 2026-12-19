import test from 'node:test'
import assert from 'node:assert/strict'
import { boot, origin } from './_setup.js'

const env = await boot()
const boards = await import('../api/boards.js')
test.after(env.stop)

const blob = 'https://store1.public.blob.vercel-storage.com'

test('deleting a shared board removes only blobs that board uploaded', async () => {
  const id = 'aaaaaaaaaaaa'
  const other = 'bbbbbbbbbbbb'
  const mine = `${blob}/boards/${id}-Xy12.webp`
  const theirs = `${blob}/boards/${other}-Zz99.webp`
  const lookalike = `https://evil.example/boards/${id}-Xy12.webp`
  const { owner } = env.board(id, {
    'm:file.one': JSON.stringify(mine),
    'm:file.two': JSON.stringify(theirs),
    'm:file.three': JSON.stringify(lookalike),
    'm:phases': '[]'
  })
  const response = await boards.DELETE(env.request('/api/boards', {
    method: 'DELETE', headers: { cookie: env.user('111111111111111111'), origin }, body: JSON.stringify({ id, owner })
  }))
  assert.equal(response.status, 200)
  assert.deepEqual(env.deleted, [mine])
  assert.equal(env.store.data.has('phaseline:b:' + id), false)
})

test('ownFile accepts only this board\'s blob paths', () => {
  const id = 'aaaaaaaaaaaa'
  assert.equal(boards.ownFile(id, `${blob}/boards/${id}-abc.png`), true)
  assert.equal(boards.ownFile(id, `${blob}/boards/bbbbbbbbbbbb-abc.png`), false)
  assert.equal(boards.ownFile(id, `${blob}/boards/${id}.png`), false)
  assert.equal(boards.ownFile(id, `${blob}/other/${id}-abc.png`), false)
  assert.equal(boards.ownFile(id, `http://store1.public.blob.vercel-storage.com/boards/${id}-abc.png`), false)
  assert.equal(boards.ownFile(id, '/local/abc.webp'), false)
  assert.equal(boards.ownFile(id, null), false)
})

test('a wrong owner token cannot delete the board or its blobs', async () => {
  const id = 'cccccccccccc'
  env.board(id, { 'm:file.one': JSON.stringify(`${blob}/boards/${id}-a.webp`) })
  const before = env.deleted.length
  const response = await boards.DELETE(env.request('/api/boards', {
    method: 'DELETE', headers: { cookie: env.user('111111111111111111'), origin }, body: JSON.stringify({ id, owner: 'wrong' })
  }))
  assert.equal(response.status, 403)
  assert.equal(env.deleted.length, before)
  assert.equal(env.store.data.has('phaseline:b:' + id), true)
})
