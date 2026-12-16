import { resolve, sorted, pack } from './store.js'
import { body, bounds } from './render.js'
import { box } from './geometry.js'
import { blobOf, levels } from './assets.js'

const small = new Map()

const bitmap = async (src, level, files) => {
  if (level !== levels[0]) {
    const blob = await blobOf(src, level, files)
    return blob && createImageBitmap(blob)
  }
  if (!small.has(src)) {
    const blob = await blobOf(src, level, files)
    if (!blob) return null
    small.set(src, await createImageBitmap(blob))
    if (small.size > 10) {
      const [old, map] = small.entries().next().value
      map.close()
      small.delete(old)
    }
  }
  return small.get(src)
}

const picture = src => new Promise((done, fail) => {
  const img = new Image()
  img.onload = () => done(img)
  img.onerror = fail
  img.src = src
})

const shown = (board, focus) => sorted([...board.items]).filter(i => !i.hide && (!focus || i.id === focus || i.on === focus))

export const frame = (board, focus) => {
  const map = focus && board.items.find(i => i.id === focus)
  if (map) return box(map.k[0])
  const all = shown(board).flatMap(i => Object.values(i.k).map(p => bounds(i, p)))
  if (!all.length) return { x: 0, y: 0, w: 1600, h: 1000 }
  const b = box(all.flatMap(q => [[q.x, q.y], [q.x + q.w, q.y + q.h]]))
  return { x: b.x - 20, y: b.y - 20, w: b.w + 40, h: b.h + 40 }
}

export const paint = async (c, board, phase, { focus, level = levels[0], sight, cover } = {}) => {
  let b = frame(board, focus)
  if (cover) {
    const want = c.width / c.height
    const [w, h] = b.w / b.h > want ? [b.w, b.w / want] : [b.h * want, b.h]
    b = { x: b.x - (w - b.w) / 2, y: b.y - (h - b.h) / 2, w, h }
  }
  const s = c.width / b.w
  const items = shown(board, focus)
  const drawn = []
  for (const i of items) if (i.type === 'image') drawn.push([i, await bitmap(i.src, level, board.files).catch(() => null)])
  const marks = items.map(i => {
    const pts = resolve(i, phase)
    return pts ? body(i, pts, { grow: 1, sight }) : ''
  }).join('')
  const url = marks && URL.createObjectURL(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="${c.width}" height="${c.height}" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" font-family="IBM Plex Sans, Arial, sans-serif">${marks}</svg>`], { type: 'image/svg+xml' }))
  const over = url && await picture(url).catch(() => null)
  const g = c.getContext('2d')
  g.fillStyle = '#000'
  g.fillRect(0, 0, c.width, c.height)
  for (const [i, map] of drawn) {
    if (!map) continue
    const at = box(i.k[0])
    const [x, y, w, h] = i.crop || [0, 0, 1, 1]
    g.filter = `brightness(${i.light}) contrast(${i.contrast}) saturate(${i.tone})`
    g.drawImage(map, x * map.width, y * map.height, w * map.width, h * map.height, (at.x - b.x) * s, (at.y - b.y) * s, at.w * s, at.h * s)
    if (level !== levels[0]) map.close()
  }
  g.filter = 'none'
  if (over) g.drawImage(over, 0, 0, c.width, c.height)
  if (url) URL.revokeObjectURL(url)
}

let line = Promise.resolve()
export const thumb = (c, board, phase, options) => {
  const turn = c.turn = {}
  line = line.then(() => c.turn === turn && paint(c, board, phase, { cover: true, ...options })).catch(() => {})
  return line
}

const canvas = async (board, phase, options, width) => {
  const b = frame(board, options.focus)
  const s = Math.min(width / b.w, 5000 / b.h)
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(b.w * s), height: Math.round(b.h * s) })
  await paint(c, board, phase, { ...options, level: 0 })
  return c
}

const save = (blob, name) => {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

const flat = (c, type, q) => new Promise(done => c.toBlob(done, type, q))
const file = t => t.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'board'

const orderPages = board => {
  const names = { situation: 'Situation', mission: 'Mission', execution: 'Execution', sustainment: 'Sustainment', command: 'Command and signal' }
  const [w, h, m] = [1240, 1754, 120]
  const pages = []
  let c, g, y
  const open = () => {
    c = Object.assign(document.createElement('canvas'), { width: w, height: h })
    g = c.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, w, h)
    y = m
    pages.push(c)
  }
  const write = (text, size, weight, after) => {
    g.font = `${weight} ${size}px "IBM Plex Sans", Arial, sans-serif`
    g.fillStyle = '#111'
    for (const line of String(text).split('\n')) {
      let row = ''
      for (const word of [...line.split(' '), null]) {
        if (word !== null && g.measureText(row + ' ' + word).width < w - m * 2) {
          row = row ? row + ' ' + word : word
          continue
        }
        if (y + size * 1.5 > h - m) {
          open()
          g.font = `${weight} ${size}px "IBM Plex Sans", Arial, sans-serif`
          g.fillStyle = '#111'
        }
        g.fillText(row, m, y + size)
        y += size * 1.5
        row = word || ''
      }
    }
    y += after
  }
  open()
  write(board.title, 52, 700, 40)
  Object.entries(names).forEach(([key, name], n) => {
    write(`${n + 1}. ${name}`, 32, 600, 8)
    if (board.order[key]) write(board.order[key], 26, 400, 24)
    if (key === 'execution') for (const p of board.phases) {
      write(p.name, 26, 600, 2)
      write(p.task, 26, 400, 18)
    }
    y += 20
  })
  return pages
}

const pdf = async pages => {
  const enc = new TextEncoder()
  const parts = []
  const at = []
  let size = 0
  const push = v => {
    const b = typeof v === 'string' ? enc.encode(v) : v
    parts.push(b)
    size += b.length
  }
  const obj = (n, fn) => {
    at[n] = size
    push(`${n} 0 obj\n`)
    fn()
    push('\nendobj\n')
  }
  push('%PDF-1.4\n')
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'))
  obj(2, () => push(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`))
  for (const [i, c] of pages.entries()) {
    const n = 3 + i * 3
    const tall = c.height > c.width
    const pw = tall ? 595 : 842
    const ph = Math.round(pw * c.height / c.width)
    const jpg = new Uint8Array(await (await flat(c, 'image/jpeg', 0.9)).arrayBuffer())
    const draw = `q ${pw} 0 0 ${ph} 0 0 cm /I Do Q`
    obj(n, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Contents ${n + 1} 0 R /Resources << /XObject << /I ${n + 2} 0 R >> >> >>`))
    obj(n + 1, () => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`))
    obj(n + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`)
      push(jpg)
      push('\nendstream')
    })
  }
  const start = size
  const count = 3 + pages.length * 3
  push(`xref\n0 ${count}\n0000000000 65535 f \n${at.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`)
  return new Blob(parts, { type: 'application/pdf' })
}

export const exportBoard = async (board, { type, phases, order, focus, sight }) => {
  await document.fonts?.ready
  const name = file(board.title)
  const options = { focus, sight }
  if (type === 'file') return save(new Blob([JSON.stringify(await pack(board))], { type: 'application/json' }), `${name}.phaseline`)
  if (type === 'png') {
    for (const n of phases) save(await flat(await canvas(board, n, options, 2600), 'image/png'), phases.length > 1 ? `${name} ${file(board.phases[n].name)}.png` : `${name}.png`)
    return
  }
  const pages = order ? orderPages(board) : []
  for (const n of phases) pages.push(await canvas(board, n, options, 2000))
  save(await pdf(pages), `${name}.pdf`)
}
