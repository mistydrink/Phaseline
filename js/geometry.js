export const lerp = (a, b, t) => a + (b - a) * t
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
export const angled = (a, p) => {
  const step = Math.PI / 12
  const t = Math.round(Math.atan2(p[1] - a[1], p[0] - a[0]) / step) * step
  const d = dist(a, p)
  return [a[0] + Math.cos(t) * d, a[1] + Math.sin(t) * d]
}
export const box = pts => {
  const xs = pts.map(p => p[0])
  const ys = pts.map(p => p[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

export const curve = ([a, m, b], n = 32) => {
  const c = [2 * m[0] - (a[0] + b[0]) / 2, 2 * m[1] - (a[1] + b[1]) / 2]
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n
    const u = 1 - t
    return [0, 1].map(k => u * u * a[k] + 2 * u * t * c[k] + t * t * b[k])
  })
}

export const trim = (pts, cut) => {
  const out = [...pts]
  let left = cut
  while (out.length > 2) {
    const d = dist(out.at(-1), out.at(-2))
    if (d > left) {
      const t = left / d
      const [p, q] = [out.at(-1), out.at(-2)]
      out[out.length - 1] = [lerp(p[0], q[0], t), lerp(p[1], q[1], t)]
      return out
    }
    left -= d
    out.pop()
  }
  return out
}

const normal = (p, q) => {
  const d = dist(p, q) || 1
  return [-(q[1] - p[1]) / d, (q[0] - p[0]) / d]
}

export const offset = (pts, by) => pts.map((p, i) => {
  const n = normal(pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)])
  return [p[0] + n[0] * by, p[1] + n[1] * by]
})

export const head = (pts, tip, size, spread = 0.55) => {
  const base = pts.at(-1)
  const n = normal(base, tip)
  return [[base[0] + n[0] * size * spread, base[1] + n[1] * size * spread], tip, [base[0] - n[0] * size * spread, base[1] - n[1] * size * spread]]
}

export const path = (pts, close) => pts.length ? 'M' + pts.map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L') + (close ? 'z' : '') : ''

export const smooth = pts => {
  if (pts.length < 3) return path(pts)
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const m = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2]
    d += `Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`
  }
  const e = pts.at(-1)
  return d + `L${e[0].toFixed(1)} ${e[1].toFixed(1)}`
}

export const recognize = pts => {
  const b = box(pts)
  const size = Math.hypot(b.w, b.h)
  if (size < 8 || pts.length < 5) return null
  const a = pts[0]
  const z = pts.at(-1)
  if (dist(a, z) > size * 0.3) {
    const len = pts.slice(1).reduce((s, p, i) => s + dist(p, pts[i]), 0)
    if (dist(a, z) / len > 0.93) return { type: 'line', pts: [a, [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2], z] }
    const far = pts.reduce((m, p, i) => dist(p, a) > dist(pts[m], a) ? i : m, 0)
    const shaft = pts.slice(0, far + 1)
    const run = shaft.slice(1).reduce((s, p, i) => s + dist(p, shaft[i]), 0)
    const reach = dist(a, pts[far])
    if (far < pts.length - 3 && reach / run > 0.85 && dist(z, pts[far]) < reach * 0.45) {
      const mid = shaft[Math.floor(shaft.length / 2)]
      return { type: 'arrow', pts: [a, mid, pts[far]] }
    }
    return null
  }
  const area = Math.abs(pts.reduce((s, p, i) => {
    const q = pts[(i + 1) % pts.length]
    return s + p[0] * q[1] - q[0] * p[1]
  }, 0) / 2)
  const fill = area / (b.w * b.h || 1)
  if (fill < 0.6) return null
  return { type: fill > 0.88 ? 'rect' : 'ellipse', pts: [[b.x, b.y], [b.x + b.w, b.y + b.h]] }
}

const coarse = matchMedia('(pointer: coarse)')
export const grab = z => (coarse.matches ? 22 : 14) / z

export const knobs = (type, pts) => type === 'poly'
  ? pts.map((p, n) => ({ n, p, kind: 'point' }))
  : pts.map((p, n) => ({ n, p, kind: n === 1 ? 'bend' : n ? (['arrow', 'axis'].includes(type) ? 'head' : 'end') : 'start' }))
