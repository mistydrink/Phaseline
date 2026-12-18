import { symbolBody, symbolBounds } from './symbols.js'
import { box, curve, trim, offset, head, path, smooth, grab } from './geometry.js'

export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

const label = (text, x, y, size, color = '#fff', anchor = 'middle') => text
  ? `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="600" fill="${color}" stroke="#111" stroke-width="${size * 0.22}" paint-order="stroke" stroke-linejoin="round">${esc(text)}</text>`
  : ''

const wrap = (text, width, size) => {
  const max = Math.max(1, Math.floor(width / (size * 0.54)))
  return String(text || '').split('\n').flatMap(line => {
    const rows = ['']
    for (const word of line.split(' ')) {
      const next = rows.at(-1) ? rows.at(-1) + ' ' + word : word
      if (next.length > max && rows.at(-1)) rows.push(word)
      else rows[rows.length - 1] = next
    }
    return rows
  })
}

const part = (c, ctx) => ctx.grow < 1 ? c.slice(0, Math.max(2, Math.ceil(c.length * ctx.grow))) : c
const hit = (d, w) => `<path d="${d}" fill="none" stroke="transparent" stroke-width="${Math.max(w, 22)}"/>`
const line = (d, i, extra = '') => `<path d="${d}" fill="none" stroke="${i.color}" stroke-width="${i.w}" stroke-linecap="round" stroke-linejoin="round" ${i.dash ? `stroke-dasharray="${i.w * 3} ${i.w * 2.5}"` : ''} ${extra}/>`

const draw = {
  sym: (i, [p]) => {
    const b = symbolBounds(i.aff)
    return `<g transform="translate(${p[0]} ${p[1]}) scale(${i.size}) rotate(${i.rot || 0})"><rect x="${-b.x}" y="${-b.y}" width="${b.x * 2}" height="${b.y * 2}" fill="transparent"/>${symbolBody(i)}${label(i.label, b.x + 8, 7, 20, '#fff', 'start')}</g>`
  },
  image: (i, pts) => {
    if (!i.grid) return ''
    const b = box(pts)
    const s = b.w / i.grid
    const rows = Math.ceil(b.h / s - 0.001)
    const f = Math.min(s * 0.22, b.w / 60)
    const name = n => (n > 25 ? String.fromCharCode(64 + Math.floor(n / 26)) : '') + String.fromCharCode(65 + n % 26)
    const lines = [...Array.from({ length: i.grid - 1 }, (_, n) => `M${b.x + s * (n + 1)} ${b.y}v${b.h}`), ...Array.from({ length: rows - 1 }, (_, n) => `M${b.x} ${b.y + s * (n + 1)}h${b.w}`)].join('')
    const marks = [...Array.from({ length: i.grid }, (_, n) => `<text x="${b.x + s * (n + 0.5)}" y="${b.y + f * 1.2}" text-anchor="middle">${name(n)}</text>`), ...Array.from({ length: rows }, (_, n) => `<text x="${b.x + f * 0.5}" y="${Math.min(b.y + b.h - f * 0.4, b.y + s * (n + 0.5) + f * 0.35)}">${n + 1}</text>`)].join('')
    return `<g pointer-events="none"><path d="${lines}" fill="none" stroke="#fff" stroke-opacity=".38" stroke-width="${b.w / 1200}"/><g font-size="${f}" font-weight="600" fill="#fff" stroke="#000" stroke-width="${f * 0.2}" paint-order="stroke">${marks}</g></g>`
  },
  arrow: (i, pts, ctx) => {
    const c = part(curve(pts), ctx)
    const shaft = trim(c, i.head * 0.9)
    return hit(path(c), i.w) + `<path d="${path(shaft)}" fill="none" stroke="${i.color}" stroke-width="${i.w}" ${i.dash ? `stroke-dasharray="${i.w * 3} ${i.w * 2}"` : ''}/><path d="${path(head(shaft, c.at(-1), i.head), true)}" fill="${i.color}"/>`
  },
  line: (i, pts, ctx) => hit(path(curve(pts)), i.w) + line(path(part(curve(pts), ctx)), i),
  pen: (i, pts, ctx) => hit(smooth(pts), i.w) + line(smooth(part(pts, ctx)), i),
  rect: (i, pts) => {
    const b = box(pts)
    return `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${i.color}" fill-opacity="${i.fill ?? 0.15}" stroke="${i.color}" stroke-width="${i.w}" ${i.dash ? `stroke-dasharray="${i.w * 3} ${i.w * 2}"` : ''}/>${label(i.label, b.x + b.w / 2, b.y + b.h / 2 + 8, 24)}`
  },
  ellipse: (i, pts) => {
    const b = box(pts)
    return `<ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" fill="${i.color}" fill-opacity="${i.fill ?? 0.15}" stroke="${i.color}" stroke-width="${i.w}" ${i.dash ? `stroke-dasharray="${i.w * 3} ${i.w * 2}"` : ''}/>${label(i.label, b.x + b.w / 2, b.y + b.h / 2 + 8, 24)}`
  },
  poly: (i, pts) => `<path d="${path(pts, true)}" fill="${i.color}" fill-opacity="${i.fill ?? 0.15}" stroke="${i.color}" stroke-width="${i.w}" stroke-linejoin="round"/>`,
  text: (i, [p]) => {
    const rows = String(i.text || '').split('\n')
    const s = i.size * 32
    return `<rect x="${p[0] - 6}" y="${p[1] - 4}" width="${Math.max(...rows.map(r => r.length), 2) * s * 0.58 + 12}" height="${rows.length * s * 1.25 + 8}" fill="transparent"/>` + rows.map((r, n) => label(r, p[0], p[1] + s * (0.95 + n * 1.25), s, i.color, 'start')).join('')
  },
  note: (i, pts) => {
    const b = box(pts)
    const s = Math.max(12, Math.min(24, b.w / 9))
    const rows = wrap(i.text, b.w - s * 1.4, s)
    return `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="3" fill="${i.color}"/>` + rows.map((r, n) => `<text x="${b.x + s * 0.7}" y="${b.y + s * (1.5 + n * 1.3)}" font-size="${s}" fill="#17191b">${esc(r)}</text>`).join('')
  },
  pl: (i, pts, ctx) => {
    const c = part(curve(pts), ctx)
    const [a, z] = [c[0], c.at(-1)]
    const flat = Math.abs(a[0] - z[0]) > Math.abs(a[1] - z[1])
    const [p, q] = flat ? (a[0] < z[0] ? [a, z] : [z, a]) : (a[1] < z[1] ? [a, z] : [z, a])
    return hit(path(c), i.w) + line(path(c), i) + (flat
      ? label(i.label, p[0] - 10, p[1] + 8, 24, '#fff', 'end') + label(i.label, q[0] + 10, q[1] + 8, 24, '#fff', 'start')
      : label(i.label, p[0], p[1] - 12, 24) + label(i.label, q[0], q[1] + 30, 24))
  },
  bdy: (i, pts) => {
    const c = curve(pts, 40)
    const m = c[20]
    const angle = Math.atan2(c[22][1] - c[18][1], c[22][0] - c[18][0]) * 180 / Math.PI
    const marks = { squad: 1, section: 2, platoon: 3 }[i.ech || 'platoon']
    const inner = marks
      ? Array.from({ length: marks }, (_, n) => `<circle cx="${(n - (marks - 1) / 2) * 14}" r="4.5" fill="${i.color}"/>`).join('')
      : Array.from({ length: { company: 1, battalion: 2 }[i.ech] || 1 }, (_, n, all) => `<path d="M${(n - ((i.ech === 'battalion' ? 2 : 1) - 1) / 2) * 11}-12V12" stroke="${i.color}" stroke-width="4"/>`).join('')
    const gap = 30
    const d = path(trim(c.slice(0, 21), gap)) + path(trim(c.slice(20).reverse(), gap))
    return hit(path(c), i.w) + line(d, i) + `<g transform="translate(${m[0]} ${m[1]}) rotate(${angle})">${inner}</g>`
  },
  axis: (i, pts, ctx) => {
    const c = part(curve(pts), ctx)
    const shaft = trim(c, i.head)
    const l = offset(shaft, i.w / 2)
    const r = offset(shaft, -i.w / 2)
    const h = head(shaft, c.at(-1), i.head, 0.85)
    return `<path d="${path([...l, ...h, ...r.reverse()])}" fill="${i.color}" fill-opacity=".18" stroke="${i.color}" stroke-width="4" stroke-linejoin="round"/>${ctx.grow < 1 ? '' : label(i.label, c[16][0], c[16][1] + 8, 22)}`
  },
  obj: (i, pts) => {
    const b = box(pts)
    return `<ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" fill="none" stroke="transparent" stroke-width="${Math.max(i.w, 24)}"/><ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" fill="none" stroke="${i.color}" stroke-width="${i.w}"/>${label(i.label, b.x + b.w / 2, b.y - 12, 24)}`
  },
  aa: (i, pts) => {
    const b = box(pts)
    return `<ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" fill="none" stroke="transparent" stroke-width="${Math.max(i.w, 24)}"/><ellipse cx="${b.x + b.w / 2}" cy="${b.y + b.h / 2}" rx="${b.w / 2}" ry="${b.h / 2}" fill="none" stroke="${i.color}" stroke-width="${i.w}" stroke-dasharray="${i.w * 4} ${i.w * 3}"/>${label(i.label, b.x + b.w / 2, b.y - 12, 24)}`
  },
  los: (i, [p], ctx) => {
    const seen = ctx.sight?.(i, p)
    return (seen ? `<image href="${seen.src}" x="${seen.x}" y="${seen.y}" width="${seen.w}" height="${seen.h}" preserveAspectRatio="none" pointer-events="none"/>` : '')
      + `<circle cx="${p[0]}" cy="${p[1]}" r="${i.range}" fill="none" stroke="${i.color}" stroke-width="2.5" stroke-dasharray="10 8" pointer-events="none"/><circle cx="${p[0]}" cy="${p[1]}" r="17" fill="#17191b" stroke="${i.color}" stroke-width="3"/><circle cx="${p[0]}" cy="${p[1]}" r="5" fill="${i.color}"/>`
  }
}

export const body = (item, pts, ctx) => draw[item.type](item, pts, ctx)

const bent = new Set(['arrow', 'line', 'axis', 'pl', 'bdy'])
const boxed = new Set(['rect', 'ellipse', 'obj', 'aa', 'image', 'note'])
export const isBent = type => bent.has(type)
export const isBoxed = type => boxed.has(type)

const sel = 'var(--sel, #ffd23f)'
const grip = (h, z) => {
  const r = grab(z)
  const dot = h.kind === 'bend' ? `r="${5 / z}" style="fill:#0b0c0d;stroke:${sel}"` : `r="${6 / z}" style="fill:${sel};stroke:#0b0c0d"`
  return `<g class="grip ${h.kind || 'corner'}" data-grip="${h.n}" style="cursor:${h.cursor || 'move'}"><circle cx="${h.p[0]}" cy="${h.p[1]}" r="${r}" fill="transparent"/><circle cx="${h.p[0]}" cy="${h.p[1]}" ${dot} class="dot" stroke-width="${2 / z}"/></g>`
}

export const marks = (item, pts, z, { color, handles = [] } = {}) => {
  const stroke = color || sel
  const free = bent.has(item.type)
  const frame = free
    ? `<path d="${path(curve(pts))}" class="${color ? 'theirs' : 'guide'}" fill="none" pointer-events="none" style="stroke:${stroke};stroke-opacity:${color ? 1 : 0.6}" stroke-width="${1.5 / z}"/>`
    : (b => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" class="${color ? 'theirs' : 'frame'}" fill="none" pointer-events="none" style="stroke:${stroke}" stroke-width="${1.5 / z}"/>`)(bounds(item, pts))
  return frame + (color ? '' : handles.map(h => grip(h, z)).join(''))
}

export const bounds = (item, pts) => {
  if (item.type === 'sym') {
    const b = symbolBounds(item.aff)
    const r = Math.max(b.x, b.y) + 6
    const s = item.size
    return item.rot ? { x: pts[0][0] - r * s, y: pts[0][1] - r * s, w: r * 2 * s, h: r * 2 * s }
      : { x: pts[0][0] - (b.x + 6) * s, y: pts[0][1] - (b.y + (item.ech === 'none' ? 6 : 22)) * s, w: (b.x * 2 + 12) * s, h: (b.y * 2 + (item.ech === 'none' ? 12 : 28)) * s }
  }
  if (item.type === 'text') {
    const rows = String(item.text || '').split('\n')
    const s = item.size * 32
    return { x: pts[0][0] - 6, y: pts[0][1] - 4, w: Math.max(...rows.map(r => r.length), 2) * s * 0.58 + 12, h: rows.length * s * 1.25 + 8 }
  }
  if (item.type === 'los') return { x: pts[0][0] - 20, y: pts[0][1] - 20, w: 40, h: 40 }
  return box(bent.has(item.type) ? curve(pts) : pts)
}
