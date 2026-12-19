import { access } from './_access.js'
import { complete, miroToken, status } from './_miro.js'
export { POST } from './_miro.js'
import { address, allow, digest, ready, redis } from './_store.js'

const base = 'https://api.miro.com/v2/boards/'
const most = 4 * 1024 * 1024
const pages = { items: 'items', connectors: 'connectors' }
const miroHost = host => /(^|\.)(miro\.com|miroapp\.com|miro-static\.com)$/i.test(host)
const visitors = new Map()
const permitted = async key => {
  if (ready()) {
    try {
      return await allow(await redis(), 'miro', key, 30, 60)
    } catch {}
  }
  const now = Date.now()
  for (const [id, entry] of visitors) if (entry.until <= now) visitors.delete(id)
  const entry = visitors.get(key) || { n: 0, until: now + 60000 }
  visitors.set(key, entry)
  return ++entry.n <= 30
}
const kinds = /^image\/(png|jpeg|webp|gif)$/

const send = (body, status = 200, type = 'application/json') => new Response(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body), {
  status,
  headers: { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }
})

const fail = status => send({ error: { 401: 'token', 403: 'permission', 404: 'missing', 429: 'slow', 413: 'large' }[status] || 'offline' }, [401, 403, 404, 429, 413].includes(status) ? status : 502)

const capped = async response => {
  const size = Number(response.headers.get('content-length'))
  if (size > most) return null
  const reader = response.body.getReader()
  const parts = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > most) {
      await reader.cancel().catch(() => {})
      return null
    }
    parts.push(value)
  }
  return Buffer.concat(parts)
}

const image = async (board, id, auth) => {
  const meta = await fetch(`${base}${encodeURIComponent(board)}/resources/images/${id}?format=original&redirect=false`, { headers: { authorization: auth, accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(8000) })
  if (!meta.ok) return fail(meta.status)
  const { url } = await meta.json().catch(() => ({}))
  let target = new URL(url)
  let file
  for (let hops = 0; ; hops++) {
    if (target.protocol !== 'https:' || !miroHost(target.hostname)) return fail(502)
    const headers = target.hostname === 'api.miro.com' ? { authorization: auth } : {}
    file = await fetch(target, { headers, redirect: 'manual', signal: AbortSignal.timeout(8000) })
    if (![301, 302, 303, 307, 308].includes(file.status)) break
    await file.body?.cancel()
    const location = file.headers.get('location')
    if (!location || hops >= 3) return fail(502)
    target = new URL(location, target)
  }
  if (!file.ok) return fail(file.status)
  const type = String(file.headers.get('content-type')).split(';')[0].trim().toLowerCase()
  if (!kinds.test(type)) return fail(502)
  const body = await capped(file)
  return body ? send(body, 200, type) : fail(413)
}

export async function GET(request) {
  const ctx = await access(request)
  if (ctx.status !== 200) return send({ error: 'denied' }, ctx.status)
  if (request.method !== 'GET') return send({ error: 'method' }, 405)
  const query = new URL(request.url).searchParams
  if (query.has('state') || query.has('code') || query.has('error')) return complete(ctx, query)
  if (query.get('action') === 'status') return status(ctx)
  let auth = request.headers.get('authorization') || ''
  if (!auth && request.headers.get('x-phaseline') === 'miro') {
    try {
      const token = await miroToken(ctx)
      if (!token) return send({error: 'reconnect'}, 401)
      auth = 'Bearer ' + token
    } catch { return fail(502) }
  }
  const board = query.get('board') || ''
  if (!/^Bearer [\w.~+/=-]{16,400}$/.test(auth) || !/^[\w=-]{4,40}$/.test(board)) return send({ error: 'bad' }, 400)
  try {
    const limitKey = address(request.headers) + ':' + digest(auth.slice(7)).slice(0, 16)
    if (!await permitted(limitKey)) return send({ error: 'limited' }, 429)
    const picture = query.get('image')
    if (picture) return /^\d{1,30}$/.test(picture) ? await image(board, picture, auth) : send({ error: 'bad' }, 400)
    const what = query.get('path')
    const cursor = query.get('cursor') || ''
    if (cursor && !/^[\w.~+/=-]{1,500}$/.test(cursor)) return send({ error: 'bad' }, 400)
    let url = `${base}${encodeURIComponent(board)}`
    if (what !== 'board') {
      if (!Object.hasOwn(pages, what)) return send({ error: 'bad' }, 400)
      url += `/${pages[what]}?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
    }
    const r = await fetch(url, { headers: { authorization: auth, accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(8000) })
    if (!r.ok) return fail(r.status)
    const body = await capped(r)
    return body ? send(body) : fail(413)
  } catch {
    return fail(502)
  }
}
