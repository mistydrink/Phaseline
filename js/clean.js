import { affiliations, units, echelons } from './symbols.js'

const number = (v, low, high, fallback) => Number.isFinite(v) ? Math.max(low, Math.min(high, v)) : fallback
const words = (v, max) => typeof v === 'string' ? v.slice(0, max) : ''
const points = { sym: 1, text: 1, los: 1, rect: 2, ellipse: 2, obj: 2, aa: 2, image: 2, note: 2, pen: 2, poly: 3, arrow: 3, line: 3, axis: 3, pl: 3, bdy: 3 }
const place = v => Number.isFinite(v) && Math.abs(v) < 1e7 ? Math.round(v * 100) / 100 : null

export const sections = ['situation', 'mission', 'execution', 'sustainment', 'command']
export const isId = v => typeof v === 'string' && /^[a-z0-9]{1,24}$/.test(v)
export const isFile = v => typeof v === 'string' && v.length < 400 && /^(https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/[\w./%-]+|\/local\/[\w.-]+)$/i.test(v)

export const cleanPoints = (type, pts) => {
  if (!Object.hasOwn(points, type) || !Array.isArray(pts) || pts.length < points[type] || pts.length > 4000) return null
  if (type !== 'pen' && type !== 'poly') pts = pts.slice(0, points[type])
  const out = pts.map(p => Array.isArray(p) ? [place(p[0]), place(p[1])] : [null])
  return out.every(p => p[0] !== null && p[1] !== null) ? out : null
}

export const cleanLook = i => {
  if (!i || !Object.hasOwn(points, i.type)) return null
  const t = i.type
  const out = { type: t, label: words(i.label, 60) }
  if (/^#[0-9a-f]{6}$/i.test(i.color)) out.color = i.color
  else if (t !== 'sym' && t !== 'image') out.color = '#ffffff'
  if (t === 'note' || t === 'text') out.text = words(i.text, 4000)
  if (t === 'sym') Object.assign(out, { unit: Object.hasOwn(units, i.unit) ? i.unit : 'any', aff: Object.hasOwn(affiliations, i.aff) ? i.aff : 'friend', rot: number(i.rot, -360, 360, 0) })
  if (t === 'sym' || t === 'bdy') out.ech = Object.hasOwn(echelons, i.ech) ? i.ech : 'squad'
  if (t === 'sym' || t === 'text') out.size = number(i.size, 0.05, 40, 1)
  if (!['sym', 'text', 'note', 'image', 'los'].includes(t)) out.w = number(i.w, 0.2, 400, 5)
  if (t === 'arrow' || t === 'axis') out.head = number(i.head, 1, 800, 30)
  if (i.fill != null && ['rect', 'ellipse', 'poly'].includes(t)) out.fill = number(i.fill, 0, 1, 0.15)
  if (t === 'los') Object.assign(out, { range: number(i.range, 10, 8000, 320), eye: number(i.eye, 0, 400, 4), relief: number(i.relief, 1, 4000, 120) })
  if (t === 'image') {
    if (typeof i.src !== 'string' || !/^(assets\/map\.jpg|asset:[a-z0-9]{1,24})$/.test(i.src)) return null
    Object.assign(out, { src: i.src, light: number(i.light, 0.2, 3, 1), contrast: number(i.contrast, 0.2, 3, 1), tone: number(i.tone, 0, 2, 1), grid: Math.round(number(i.grid, 0, 40, 0)) })
    if (Array.isArray(i.crop) && i.crop.length === 4 && i.crop.every(Number.isFinite)) {
      const [x, y, w, h] = i.crop
      if (x >= 0 && y >= 0 && w > 0.01 && h > 0.01 && x + w <= 1.001 && y + h <= 1.001) out.crop = [x, y, w, h]
    }
    if (isId(i.height)) out.height = i.height
  }
  for (const key of ['dash', 'lockSize', 'lockPos', 'hide']) if (i[key] === true) out[key] = true
  for (const key of ['group', 'on']) if (isId(i[key])) out[key] = i[key]
  return out
}

export const cleanItem = (i, id) => {
  const out = isId(id) && cleanLook(i)
  if (!out) return null
  const k = {}
  for (const [key, pts] of Object.entries(i.k || {}).slice(0, 100)) {
    const good = /^\d{1,2}$/.test(key) && cleanPoints(out.type, pts)
    if (good) k[key] = good
  }
  if (!Object.keys(k).length) return null
  if (Number.isInteger(i.only) && k[i.only]) out.only = i.only
  return { ...out, id, z: number(i.z, -1e6, 1e6, 0), k }
}

export const cleanPhases = list => {
  if (!Array.isArray(list) || !list.length) return null
  return list.slice(0, 100).map((p, n) => ({
    id: isId(p?.id) ? p.id : `p${n}`,
    name: words(p?.name, 40) || `Phase ${n + 1}`,
    task: words(p?.task, 8000),
    view: Array.isArray(p?.view) && p.view.length === 3 && p.view.every(Number.isFinite) && p.view[2] > 0 ? p.view : null
  }))
}

export const cleanMeta = (key, value) => {
  if (key === 'title') return words(value, 80) || 'Untitled'
  if (key === 'phases') return cleanPhases(value)
  if (sections.some(s => key === `order.${s}`)) return words(value, 12000)
  if (/^file\.[a-z0-9]{1,24}$/.test(key)) return isFile(value) ? value : null
  return null
}

export const cleanOps = list => (Array.isArray(list) ? list.slice(0, 4000) : []).map(op => {
  if (!Array.isArray(op)) return null
  const [kind, key, value] = op
  if (kind === 'i' && isId(key)) {
    if (value === null) return ['i', key, null]
    const item = cleanItem(value, key)
    return item && ['i', key, item]
  }
  if (kind === 'm' && typeof key === 'string') {
    const good = cleanMeta(key, value)
    return good === null ? null : ['m', key, good]
  }
  return null
}).filter(Boolean)
