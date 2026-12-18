import http from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { randomUUID } from 'node:crypto'
import live from './api/live.js'
import * as boards from './api/boards.js'
import * as miro from './api/miro.js'

const port = Number(process.env.PORT || 3000)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png' }
const store = join(import.meta.dirname, '.local')
await mkdir(store, { recursive: true })

const read = async req => {
  const parts = []
  for await (const part of req) parts.push(part)
  return Buffer.concat(parts)
}

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://local')
  try {
    if (pathname === '/api/miro') {
      if (req.method !== 'GET') return res.writeHead(405, { allow: 'GET', 'cache-control': 'no-store' }).end()
      const out = await miro.GET(new Request(`http://local${req.url}`, { method: req.method, headers: req.headers }))
      res.writeHead(out.status, Object.fromEntries(out.headers))
      return res.end(Buffer.from(await out.arrayBuffer()))
    }
    if (pathname === '/api/image') {
      const name = `${randomUUID()}.webp`
      await writeFile(join(store, name), await read(req))
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify({ url: `/local/${name}` }))
    }
    if (pathname === '/api/boards') {
      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await read(req)
      const out = await boards[req.method](new Request(`http://local${req.url}`, { method: req.method, headers: req.headers, body }))
      res.writeHead(out.status, Object.fromEntries(out.headers))
      return res.end(await out.text())
    }
    const file = pathname.startsWith('/local/') ? join(store, normalize(pathname.slice(7))) : join(import.meta.dirname, normalize(pathname === '/' ? '/index.html' : pathname))
    res.setHeader('content-type', types[extname(file)] || 'application/octet-stream')
    res.end(await readFile(file))
  } catch {
    res.statusCode = 404
    res.end()
  }
})
server.on('upgrade', (req, socket, head) => live.emit('upgrade', req, socket, head))
server.listen(port, () => console.log(`http://localhost:${port}`))
