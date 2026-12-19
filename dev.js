import * as account from './api/account.js'
import http from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import live from './api/live.js'
import * as boards from './api/boards.js'
import * as miro from './api/miro.js'
import { peers, denied } from './api/_access.js'
import { GET as page } from './api/page.js'
import { login, callback } from './api/_discord.js'

const port = Number(process.env.PORT || 3000)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png' }
const store = join(import.meta.dirname, '.local')
await mkdir(store, { recursive: true })

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL('http://local' + req.url)
    const path = url.pathname
    const headers = new Headers(req.headers)
    headers.set('x-vercel-forwarded-for', req.socket.remoteAddress)
    const request = new Request(url, { headers, method: req.method,
      ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: req, duplex: 'half' }) })
    peers.set(request, req.socket.remoteAddress)
    const send = async response => {
      const fields = Object.fromEntries(response.headers)
      if (response.headers.has('set-cookie')) fields['set-cookie'] = response.headers.getSetCookie()
      res.writeHead(response.status, fields)
      res.end(Buffer.from(await response.arrayBuffer()))
    }
    if (['/', '/index.html', '/login', '/terms', '/privacy', '/api/page'].includes(path)) return await send(await page(request))
    if (path === '/api/login' && req.method === 'POST') return await send(await login(request))
    if (path === '/api/callback' && req.method === 'GET') return await send(await callback(request))
    if (['/api/account', '/account'].includes(path) && ['GET', 'POST'].includes(req.method)) return send(await account[req.method](request))
    if (path === '/api/live') return live.emit('request', req, res)
    if (path.startsWith('/api/') || path.startsWith('/local/')) {
      if (path === '/api/miro' && ['GET', 'POST'].includes(req.method)) return await send(await miro[req.method](request))
      if (path === '/api/boards' && ['GET', 'POST', 'DELETE'].includes(req.method)) return await send(await boards[req.method](request))
      const block = await denied(request)
      if (block) return await send(block)
      if (path === '/api/image' && req.method === 'POST') {
        const name = randomUUID() + '.webp'
        await writeFile(join(store, name), Buffer.from(await request.arrayBuffer()))
        return await send(Response.json({ url: '/local/' + name }))
      }
    }
    if (!/^\/(?:js|css|assets)\/[\w.-]+$/.test(path) && !/^\/local\/[\w-]+\.webp$/.test(path)) return res.writeHead(404).end()
    const file = path.startsWith('/local/') ? join(store, path.slice(7)) : join(import.meta.dirname, path)
    res.setHeader('content-type', types[extname(file)] || 'application/octet-stream')
    res.end(await readFile(file))
  } catch {
    res.statusCode = 404
    res.end()
  }
})
server.on('upgrade', (req, socket, head) => live.emit('upgrade', req, socket, head))
server.listen(port, () => console.log(`http://localhost:${port}`))
