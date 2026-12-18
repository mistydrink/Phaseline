const base = 'https://api.miro.com/v2/boards/'
const most = 4 * 1024 * 1024
const pages = { items: 'items', connectors: 'connectors' }
const miroHost = host => /(^|\.)(miro\.com|miroapp\.com|miro\.medium\.com|miro-static\.com)$/i.test(host)
const kinds = /^image\/(png|jpeg|webp|gif)$/

const send = (body, status = 200, type = 'application/json') => new Response(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body), {
  status,
  headers: { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }
})

const fail = status => send({ error: { 401: 'token', 403: 'token', 404: 'missing', 429: 'slow', 413: 'large' }[status] || 'offline' }, [401, 403, 404, 429, 413].includes(status) ? status : 502)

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
  const meta = await fetch(`${base}${encodeURIComponent(board)}/resources/images/${id}?format=original&redirect=false`, { headers: { authorization: auth, accept: 'application/json' }, redirect: 'manual' })
  if (!meta.ok) return fail(meta.status)
  const { url } = await meta.json().catch(() => ({}))
  let target
  try {
    target = new URL(url)
  } catch {
    return fail(502)
  }
  if (target.protocol !== 'https:' || !miroHost(target.hostname)) return fail(502)
  const headers = target.hostname === 'api.miro.com' ? { authorization: auth } : {}
  const file = await fetch(target, { headers, redirect: 'follow' })
  if (!file.ok) return fail(file.status)
  if (!miroHost(new URL(file.url).hostname)) return fail(502)
  const type = String(file.headers.get('content-type')).split(';')[0].trim().toLowerCase()
  if (!kinds.test(type)) return fail(502)
  const body = await capped(file)
  return body ? send(body, 200, type) : fail(413)
}

export async function GET(request) {
  const query = new URL(request.url).searchParams
  const auth = request.headers.get('authorization') || ''
  const board = query.get('board') || ''
  if (!/^Bearer [\w.~+/=-]{16,400}$/.test(auth) || !/^[\w=-]{4,40}$/.test(board)) return send({ error: 'bad' }, 400)
  try {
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
    const r = await fetch(url, { headers: { authorization: auth, accept: 'application/json' }, redirect: 'manual' })
    if (!r.ok) return fail(r.status)
    return send(await r.text())
  } catch {
    return fail(502)
  }
}
