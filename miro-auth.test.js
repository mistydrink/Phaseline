import test from 'node:test'
import assert from 'node:assert/strict'
import { local, peers, random, sessionKey, sessionName } from './api/_access.js'
import { GET, POST } from './api/miro.js'

const origin = 'https://example.org'
Object.assign(process.env, { NODE_ENV:'test', VERCEL:'', REDIS_URL:'',
  MIRO_CLIENT_ID:'123', MIRO_CLIENT_SECRET:random(), DISCORD_REDIRECT_URI:origin + '/api/callback' })
const session = random()
const other = random()
local.set(sessionKey(session), '123')
local.set(sessionKey(other), '456')
function call(params, secret = session, from = origin) {
  const post = ['action=connect','action=disconnect'].includes(params)
  const req = new Request(origin + '/api/miro?' + params, {
    method:post ? 'POST' : 'GET',
    headers:{ cookie:sessionName + '=' + secret, 'x-phaseline':'miro', origin:from }
  })
  peers.set(req,'192.0.2.1')
  return post ? POST(req) : GET(req)
}
test('Miro grants are session bound at sign in, encrypted, refreshed and removable', async t => {
  const token = random()
  const refresh = random()
  let calls = 0
  t.mock.method(globalThis,'fetch',async (url,options) => {
    calls++
    if (calls === 1) {
      assert.equal(url.searchParams.get('code'),'ok')
      return Response.json({ access_token:token, refresh_token:refresh, expires_in:30 })
    }
    if (calls === 2) {
      assert.equal(options.body.get('refresh_token'),refresh)
      return Response.json({ access_token:token, refresh_token:random(), expires_in:3600 })
    }
    assert.equal(options.headers.authorization,'Bearer ' + token)
    return Response.json({ name:'Test' })
  })
  assert.equal((await call('action=connect',session,'https://example.net')).status,403)
  const { url } = await (await call('action=connect')).json()
  const params = new URL(url).searchParams
  assert.equal(params.get('redirect_uri'),origin + '/api/miro')
  assert.equal(params.has('client_secret'),false)
  const cb = 'code=ok&state=' + params.get('state')
  assert.equal((await call(cb,other)).headers.get('location'),'/#/miro/expired')
  assert.equal((await call(cb)).headers.get('location'),'/#/miro/connected')
  assert.equal((await call(cb)).headers.get('location'),'/#/miro/expired')
  assert.equal(local.get('phaseline:miro:123').includes(token),false)
  assert.deepEqual(await (await call('action=status')).json(),{ enabled:true, connected:true })
  const board = 'board=abcd&path=board'
  assert.equal((await call(board,other)).status,401)
  assert.deepEqual(await (await call(board)).json(),{ name:'Test' })
  assert.equal(calls,3)
  assert.equal((await call('action=disconnect')).status,200)
  assert.equal((await call(board)).status,401)
})
