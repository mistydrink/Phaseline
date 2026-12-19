import { denied } from './_access.js'
import { foreign } from './_origin.js'
import { put } from '@vercel/blob'
import { ready, redis, matches, keyOf, allow, address, reply } from './_store.js'

const kinds = [
  ['image/webp', 'webp', b => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
  ['image/png', 'png', b => b.readUInt32BE(0) === 0x89504e47],
  ['image/jpeg', 'jpg', b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff]
]

export async function POST(request) {
  const block = await denied(request) || foreign(request)
  if (block) return block
  if (!ready()) return reply({ error: 'offline' }, 503)
  const id = new URL(request.url).searchParams.get('b')
  if (!/^[a-z0-9]{12}$/.test(id)) return reply({ error: 'bad' }, 400)
  const db = await redis()
  if (!matches(request.headers.get('x-key'), await db.hGet(keyOf(id), 'key'))) return reply({ error: 'denied' }, 403)
  if (!await allow(db, 'image', address(request.headers), 80, 3600)) return reply({ error: 'slow' }, 429)
  if (Number(request.headers.get('content-length')) > 4300000) return reply({ error: 'large' }, 413)
  const body = Buffer.from(await request.arrayBuffer())
  const kind = body.length > 16 && body.length < 4300000 && kinds.find(k => k[2](body))
  if (!kind) return reply({ error: 'bad' }, 400)
  if (await db.hIncrBy(keyOf(id), 'images', 1) > 80) return reply({ error: 'full' }, 507)
  const { url } = await put(`boards/${id}.${kind[1]}`, body, { access: 'public', addRandomSuffix: true, contentType: kind[0], cacheControlMaxAge: 31536000 })
  return reply({ url })
}
