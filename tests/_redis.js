import net from 'node:net'

const encode = value => {
  if (value === null || value === undefined) return '$-1\r\n'
  if (typeof value === 'number') return ':' + value + '\r\n'
  if (value instanceof Error) return '-' + value.message + '\r\n'
  if (value?.status) return '+' + value.status + '\r\n'
  if (value?.pairs) return '%' + value.pairs.length / 2 + '\r\n' + value.pairs.map(encode).join('')
  if (value?.pushed) return '>' + value.pushed.length + '\r\n' + value.pushed.map(encode).join('')
  if (Array.isArray(value)) return '*' + value.length + '\r\n' + value.map(encode).join('')
  const text = String(value)
  return '$' + Buffer.byteLength(text) + '\r\n' + text + '\r\n'
}

function parse(buffer) {
  const out = []
  let at = 0
  for (;;) {
    if (buffer[at] !== 42) break
    const head = buffer.indexOf('\r\n', at)
    if (head < 0) break
    const count = Number(buffer.toString('latin1', at + 1, head))
    let pos = head + 2
    const args = []
    for (let i = 0; i < count; i++) {
      const line = buffer.indexOf('\r\n', pos)
      if (line < 0) return [out, at]
      const size = Number(buffer.toString('latin1', pos + 1, line))
      if (buffer.length < line + 2 + size + 2) return [out, at]
      args.push(buffer.toString('utf8', line + 2, line + 2 + size))
      pos = line + 2 + size + 2
    }
    out.push(args)
    at = pos
  }
  return [out, at]
}

export function fakeRedis() {
  const data = new Map()
  const until = new Map()
  const subs = new Map()
  const log = []
  const live = key => {
    if (until.has(key) && until.get(key) <= Date.now()) {
      data.delete(key)
      until.delete(key)
    }
    return data.get(key)
  }
  const hash = key => {
    if (!live(key)) data.set(key, new Map())
    return data.get(key)
  }
  const ok = { status: 'OK' }
  const commands = {
    PING: () => ({ status: 'PONG' }),
    HELLO: () => ({ pairs: ['server', 'redis', 'version', '7.4.0', 'proto', 3, 'id', 1, 'mode', 'standalone', 'role', 'master', 'modules', []] }),
    CLIENT: () => ok,
    SELECT: () => ok,
    INFO: () => 'used_memory:1000\r\n',
    GET: k => live(k) ?? null,
    SET: (k, v, ...opts) => {
      const nx = opts.map(o => o.toUpperCase()).includes('NX')
      if (nx && live(k) !== undefined) return null
      data.set(k, v)
      const ex = opts.findIndex(o => o.toUpperCase() === 'EX')
      if (ex >= 0) until.set(k, Date.now() + Number(opts[ex + 1]) * 1000)
      else until.delete(k)
      return ok
    },
    DEL: (...keys) => keys.filter(k => live(k) !== undefined && (data.delete(k), until.delete(k), true)).length,
    EXISTS: (...keys) => keys.filter(k => live(k) !== undefined).length,
    INCR: k => {
      const n = Number(live(k) || 0) + 1
      data.set(k, String(n))
      return n
    },
    EXPIRE: (k, s, mode) => {
      if (live(k) === undefined) return 0
      if (mode?.toUpperCase() === 'NX' && until.has(k)) return 0
      until.set(k, Date.now() + Number(s) * 1000)
      return 1
    },
    PTTL: k => live(k) === undefined ? -2 : until.has(k) ? until.get(k) - Date.now() : -1,
    HSET: (k, ...pairs) => {
      const h = hash(k)
      let added = 0
      for (let i = 0; i < pairs.length; i += 2) {
        if (!h.has(pairs[i])) added++
        h.set(pairs[i], pairs[i + 1])
      }
      return added
    },
    HGET: (k, f) => live(k)?.get?.(f) ?? null,
    HGETALL: k => ({ pairs: [...(live(k) || new Map())].flat() }),
    HVALS: k => [...(live(k) || new Map()).values()],
    HDEL: (k, ...fields) => fields.filter(f => live(k)?.delete(f)).length,
    HINCRBY: (k, f, by) => {
      const h = hash(k)
      const n = Number(h.get(f) || 0) + Number(by)
      h.set(f, String(n))
      return n
    },
    LPUSH: (k, ...values) => {
      if (!live(k)) data.set(k, [])
      data.get(k).unshift(...values.reverse())
      return data.get(k).length
    },
    LTRIM: (k, a, b) => {
      if (live(k)) data.set(k, data.get(k).slice(Number(a), Number(b) + 1))
      return ok
    },
    LRANGE: (k, a, b) => (live(k) || []).slice(Number(a), Number(b) + 1),
    SADD: (k, ...values) => {
      if (!live(k)) data.set(k, new Set())
      const before = data.get(k).size
      for (const v of values) data.get(k).add(v)
      return data.get(k).size - before
    },
    SREM: (k, ...values) => values.filter(v => live(k)?.delete(v)).length,
    SMEMBERS: k => [...(live(k) || [])],
    ZADD: (k, ...pairs) => {
      if (!live(k)) data.set(k, new Map())
      for (let i = 0; i < pairs.length; i += 2) data.get(k).set(pairs[i + 1], Number(pairs[i]))
      return 1
    },
    ZREM: (k, ...members) => members.filter(m => live(k)?.delete(m)).length,
    ZCARD: k => live(k)?.size || 0,
    ZREMRANGEBYSCORE: (k, min, max) => {
      let n = 0
      for (const [m, s] of live(k) || []) if (s >= Number(min) && s <= Number(max)) n += live(k).delete(m)
      return n
    },
    PUBLISH: (channel, message) => {
      log.push(['PUBLISH', channel, message])
      const set = subs.get(channel) || new Set()
      for (const socket of set) socket.write(encode({ pushed: ['message', channel, message] }))
      return set.size
    }
  }

  const sockets = new Set()
  const server = net.createServer(socket => {
    sockets.add(socket)
    let buffer = Buffer.alloc(0)
    let queue = null
    const mine = new Set()
    socket.on('error', () => {})
    socket.on('close', () => {
      for (const channel of mine) subs.get(channel)?.delete(socket)
    })
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk])
      const [list, used] = parse(buffer)
      buffer = buffer.subarray(used)
      for (const [raw, ...args] of list) {
        const name = raw.toUpperCase()
        log.push([name, ...args])
        if (name === 'SUBSCRIBE' || name === 'UNSUBSCRIBE') {
          for (const channel of args) {
            if (!subs.has(channel)) subs.set(channel, new Set())
            if (name === 'SUBSCRIBE') {
              subs.get(channel).add(socket)
              mine.add(channel)
            } else {
              subs.get(channel).delete(socket)
              mine.delete(channel)
            }
            socket.write(encode({ pushed: [name.toLowerCase(), channel, mine.size] }))
          }
          continue
        }
        if (name === 'WATCH' || name === 'UNWATCH') {
          socket.write(encode(ok))
          continue
        }
        if (name === 'MULTI') {
          queue = []
          socket.write(encode(ok))
          continue
        }
        if (name === 'DISCARD') {
          queue = null
          socket.write(encode(ok))
          continue
        }
        if (name === 'EXEC') {
          const results = (queue || []).map(([n, a]) => {
            try {
              return commands[n](...a)
            } catch (error) {
              return error
            }
          })
          queue = null
          socket.write(encode(results))
          continue
        }
        if (!commands[name]) {
          socket.write(encode(new Error('ERR unknown command ' + name)))
          continue
        }
        if (queue) {
          queue.push([name, args])
          socket.write(encode({ status: 'QUEUED' }))
          continue
        }
        socket.write(encode(commands[name](...args)))
      }
    })
  })

  return {
    data,
    until,
    log,
    async start() {
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
      return 'redis://127.0.0.1:' + server.address().port
    },
    stop() {
      for (const socket of sockets) socket.destroy()
      server.close()
    }
  }
}
