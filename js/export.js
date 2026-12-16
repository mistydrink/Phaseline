import { resolve } from './store.js'
import { itemSVG, stacked, bounds } from './render.js'
import { box } from './geometry.js'

const data = async src => {
  if (src.startsWith('data:')) return src
  const blob = await (await fetch(src)).blob()
  return new Promise(done => {
    const r = new FileReader()
    r.onload = () => done(r.result)
    r.readAsDataURL(blob)
  })
}

const picture = src => new Promise((done, fail) => {
  const img = new Image()
  img.onload = () => done(img)
  img.onerror = fail
  img.src = src
})

export const frame = board => {
  const all = board.phases.flatMap((_, n) => board.items.map(i => [i, resolve(i, n)]).filter(([, p]) => p).map(([i, p]) => bounds(i, p)))
  if (!all.length) return { x: 0, y: 0, w: 1600, h: 900 }
  const b = box(all.flatMap(q => [[q.x, q.y], [q.x + q.w, q.y + q.h]]))
  return { x: b.x - 20, y: b.y - 20, w: b.w + 40, h: b.h + 40 }
}

export const still = (board, phase, ctx, area) => {
  const b = area || frame(board)
  const body = stacked(board.items).map(i => {
    const pts = resolve(i, phase)
    return pts ? itemSVG(i, pts, ctx) : ''
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x} ${b.y} ${b.w} ${b.h}" font-family="IBM Plex Sans, Arial, sans-serif" preserveAspectRatio="xMidYMid slice"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="#1b1d1f"/>${body}</svg>`
}

export const asset = board => src => src.startsWith('asset:') ? board.assets?.[src.slice(6)] || '' : src

const canvas = async (board, phase, ctx, width) => {
  const found = new Map()
  const find = asset(board)
  for (const i of board.items) if (i.type === 'image') found.set(i.src, await data(find(i.src)))
  const b = frame(board)
  const c = Object.assign(document.createElement('canvas'), { width, height: Math.round(width * b.h / b.w) })
  const svg = still(board, phase, { ...ctx, asset: s => found.get(s) }, b).replace('<svg ', `<svg width="${c.width}" height="${c.height}" `)
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  c.getContext('2d').drawImage(await picture(url), 0, 0, c.width, c.height)
  URL.revokeObjectURL(url)
  return c
}

const save = (blob, name) => {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

const blobOf = (c, type, q) => new Promise(done => c.toBlob(done, type, q))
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
    const jpg = new Uint8Array(await (await blobOf(c, 'image/jpeg', 0.9)).arrayBuffer())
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

export const exportBoard = async (board, { type, phases, order }, ctx) => {
  await document.fonts?.ready
  const name = file(board.title)
  if (type === 'file') return save(new Blob([JSON.stringify(board)], { type: 'application/json' }), `${name}.phaseline`)
  if (type === 'png') {
    for (const n of phases) save(await blobOf(await canvas(board, n, ctx, 2400), 'image/png'), phases.length > 1 ? `${name} ${file(board.phases[n].name)}.png` : `${name}.png`)
    return
  }
  const pages = order ? orderPages(board) : []
  for (const n of phases) pages.push(await canvas(board, n, ctx, 2000))
  save(await pdf(pages), `${name}.pdf`)
}
