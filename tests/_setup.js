import http from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { fakeRedis } from './_redis.js'

export const origin = 'https://example.org'
export const digest = value => createHash('sha256').update(String(value)).digest('hex')
export const secret = () => randomBytes(32).toString('base64url')

export async function boot() {
  const store = fakeRedis()
  const deleted = []
  const blob = http.createServer((req, res) => {
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' })
      if (req.url.includes('delete')) {
        deleted.push(...JSON.parse(body).urls)
        return res.end('{}')
      }
      const pathname = new URL(req.url, 'http://local').searchParams.get('pathname') || ''
      const named = pathname.replace(/(\.\w+)$/, '-r4nd0m$1')
      res.end(JSON.stringify({ url: 'https://store1.public.blob.vercel-storage.com/' + named, pathname: named, contentType: req.headers['x-content-type'] || '', contentDisposition: '' }))
    })
  })
  await new Promise(resolve => blob.listen(0, '127.0.0.1', resolve))
  Object.assign(process.env, {
    NODE_ENV: 'test', VERCEL: '', DISCORD_LOGIN_WEBHOOK_URL: '', DISCORD_CLIENT_ID: '1', DISCORD_CLIENT_SECRET: secret(),
    DISCORD_REDIRECT_URI: origin + '/api/callback', REDIS_URL: await store.start(),
    BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_store_' + 'x'.repeat(20), VERCEL_BLOB_API_URL: 'http://127.0.0.1:' + blob.address().port,
    VERCEL_BLOB_RETRIES: '0'
  })
  const { peers } = await import('../api/_access.js')
  const user = (id, gen = 0) => {
    const value = secret()
    store.data.set('phaseline:session:' + digest(value), JSON.stringify({ id, created: Date.now(), gen, csrfDigest: digest('x') }))
    return '__Host-phaseline=' + value
  }
  const request = (path, { method = 'GET', headers = {}, body, ip = '192.0.2.10' } = {}) => {
    const req = new Request(origin + path, { method, headers, body })
    peers.set(req, ip)
    return req
  }
  const board = (id, fields) => {
    const key = secret()
    const owner = secret()
    store.data.set('phaseline:b:' + id, new Map(Object.entries({ key: digest(key), owner: digest(owner), ...fields })))
    return { key, owner }
  }
  return { store, deleted, user, request, board, stop: async () => {
    const { redis } = await import('../api/_store.js')
    await (await redis()).destroy?.()
    store.stop()
    blob.close()
  } }
}
