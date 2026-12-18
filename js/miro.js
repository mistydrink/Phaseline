const notes = { gray: '#e6e6e6', light_yellow: '#fff9b1', yellow: '#f5d128', orange: '#ff9d48', light_green: '#d5f692', green: '#c9df56', dark_green: '#93d275', cyan: '#67c6c0', light_pink: '#ffcee0', pink: '#ea94bb', violet: '#c6a2d2', red: '#f0939d', light_blue: '#a6ccf5', blue: '#6cd8fa', dark_blue: '#9ea9ff', black: '#e6e6e6', white: '#ffffff' }

const names = {
  embed: ['embed', 'embeds'],
  document: ['document', 'documents'],
  drawing: ['drawing', 'drawings'],
  mindmap_node: ['mind map node', 'mind map nodes'],
  table: ['table', 'tables'],
  kanban: ['kanban', 'kanbans'],
  app_card: ['app card', 'app cards'],
  preview: ['link preview', 'link previews'],
  tag: ['tag', 'tags'],
  style: ['text style', 'text styles'],
  rotation: ['rotation', 'rotations'],
  curve: ['curved connector', 'curved connectors'],
  large: ['image over 4MB', 'images over 4MB'],
  image: ['image', 'images'],
  connector: ['connector', 'connectors'],
  other: ['other item', 'other items']
}
const aliases = { freehand: 'drawing', sketch: 'drawing', mindmap: 'mindmap_node', grid: 'table' }

const hex = v => /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null
const light = c => {
  const n = parseInt(c.slice(1), 16)
  return (0.2126 * (n >> 16) + 0.7152 * (n >> 8 & 255) + 0.0722 * (n & 255)) / 255
}
const visible = (v, fallback = '#ffffff') => {
  const c = hex(v)
  return !c || light(c) < 0.2 ? fallback : c
}
const num = (v, fallback) => Number.isFinite(parseFloat(v)) ? parseFloat(v) : fallback
const clamp = (v, low, high) => Math.max(low, Math.min(high, v))

const plain = html => String(html || '')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<\/(p|div|li|h\d)>/gi, '\n')
  .replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/g, ' ')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&#x27;/g, "'")
  .replace(/&amp;/g, '&')
  .replace(/\n{3,}/g, '\n\n')
  .trim()
const styled = html => /<(strong|b|em|i|u|s|span|a|h\d)\b|style=/i.test(String(html || ''))

const regular = (n, inner) => Array.from({ length: n }, (_, k) => {
  const a = -Math.PI / 2 + k * 2 * Math.PI / n
  const r = inner && k % 2 ? inner : 0.5
  return [0.5 + r * Math.cos(a), 0.5 + r * Math.sin(a)]
})
const outlines = {
  triangle: [[0.5, 0], [1, 1], [0, 1]],
  right_triangle: [[0, 0], [1, 1], [0, 1]],
  rhombus: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  parallelogram: [[0.25, 0], [1, 0], [0.75, 1], [0, 1]],
  trapezoid: [[0.2, 0], [0.8, 0], [1, 1], [0, 1]],
  pentagon: regular(5),
  hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
  octagon: regular(8),
  star: regular(10, 0.2),
  wedge_round_rectangle_callout: [[0, 0], [1, 0], [1, 0.8], [0.4, 0.8], [0.2, 1], [0.2, 0.8], [0, 0.8]],
  left_arrow: [[0, 0.5], [0.4, 0], [0.4, 0.25], [1, 0.25], [1, 0.75], [0.4, 0.75], [0.4, 1]],
  right_arrow: [[1, 0.5], [0.6, 0], [0.6, 0.25], [0, 0.25], [0, 0.75], [0.6, 0.75], [0.6, 1]],
  cross: [[0.33, 0], [0.67, 0], [0.67, 0.33], [1, 0.33], [1, 0.67], [0.67, 0.67], [0.67, 1], [0.33, 1], [0.33, 0.67], [0, 0.67], [0, 0.33], [0.33, 0.33]]
}
const ring = regular(24)

const turn = (pts, c, deg) => {
  if (!deg) return pts
  const a = deg * Math.PI / 180
  const [s, k] = [Math.sin(a), Math.cos(a)]
  return pts.map(([x, y]) => [c[0] + (x - c[0]) * k - (y - c[1]) * s, c[1] + (x - c[0]) * s + (y - c[1]) * k])
}

export const lost = skipped => {
  const parts = Object.entries(skipped).filter(([, n]) => n > 0).map(([key, n]) => `${n} ${names[key][n === 1 ? 0 : 1]}`)
  return parts.length ? `Skipped ${parts.join(', ')}.` : ''
}

export const fromMiro = ({ board = {}, items = [], connectors = [], images = {} }) => {
  const skipped = Object.fromEntries(Object.keys(names).map(k => [k, 0]))
  const byId = new Map(items.map(i => [String(i.id), i]))
  const centres = new Map()

  const size = i => {
    const g = i.geometry || {}
    const w = num(g.width, i.type === 'text' ? 300 : 200)
    const lines = Math.max(1, plain(i.data?.content).split('\n').length)
    const h = num(g.height, i.type === 'text' ? num(i.style?.fontSize, 14) * 1.4 * lines : i.type === 'sticky_note' ? w : w * 0.6)
    return [Math.max(1, w), Math.max(1, h)]
  }
  const centre = (i, depth = 0) => {
    if (centres.has(i.id)) return centres.get(i.id)
    const p = i.position || {}
    let c = [num(p.x, 0), num(p.y, 0)]
    const parent = byId.get(String(i.parent?.id))
    if (p.relativeTo === 'parent_top_left' && parent && depth < 8) {
      const pc = centre(parent, depth + 1)
      const [pw, ph] = size(parent)
      c = [pc[0] - pw / 2 + c[0], pc[1] - ph / 2 + c[1]]
    }
    centres.set(i.id, c)
    return c
  }
  const box = i => {
    const c = centre(i)
    const [w, h] = size(i)
    return { x: c[0] - w / 2, y: c[1] - h / 2, w, h, c }
  }
  const corners = b => [[b.x, b.y], [b.x + b.w, b.y + b.h]]
  const fit = (shape, b) => shape.map(([u, v]) => [b.x + u * b.w, b.y + v * b.h])

  const out = []
  const phases = []
  const add = item => out.push(item)
  const centred = (text, c, fontSize, color) => {
    const rows = text.split('\n')
    const size = clamp(fontSize / 32, 0.05, 40)
    const s = size * 32
    const w = Math.max(...rows.map(r => r.length), 1) * s * 0.58
    const h = rows.length * s * 1.25
    add({ type: 'text', text, size, color, k: { 0: [[c[0] - w / 2, c[1] - h / 2]] } })
  }
  const note = (i, text, color) => {
    const b = box(i)
    if (num(i.geometry?.rotation, 0)) skipped.rotation++
    add({ type: 'note', text: text.slice(0, 4000), color, k: { 0: corners(b) } })
  }

  const frames = items.filter(i => i.type === 'frame').map(i => ({ i, b: box(i) }))
  frames.sort((a, z) => Math.round(a.b.y / 400) - Math.round(z.b.y / 400) || a.b.x - z.b.x)
  frames.forEach(({ i, b }, n) => {
    const name = plain(i.data?.title).slice(0, 40) || `Frame ${n + 1}`
    phases.push({ name, view: [b.c[0], b.c[1], Math.max(b.w, b.h * 1.6) * 1.08] })
    add({ type: 'rect', color: '#a3a9ae', w: 2, fill: 0, label: name.slice(0, 60), k: { 0: corners(b) } })
  })

  for (const i of items) {
    const t = aliases[i.type] || i.type
    const d = i.data || {}
    const st = i.style || {}
    if (d.tagIds?.length) skipped.tag += d.tagIds.length
    if (t === 'frame') continue
    if (t === 'sticky_note') {
      if (styled(d.content)) skipped.style++
      note(i, plain(d.content), notes[st.fillColor] || hex(st.fillColor) || notes.light_yellow)
    } else if (t === 'card') {
      note(i, [plain(d.title), plain(d.description)].filter(Boolean).join('\n\n'), '#f4f5f5')
    } else if (t === 'text') {
      const b = box(i)
      if (styled(d.content)) skipped.style++
      if (num(i.geometry?.rotation, 0)) skipped.rotation++
      const text = plain(d.content)
      if (text) add({ type: 'text', text: text.slice(0, 4000), size: clamp(num(st.fontSize, 14) / 32, 0.05, 40), color: visible(st.color), k: { 0: [[b.x, b.y]] } })
    } else if (t === 'shape') {
      const b = box(i)
      const rot = num(i.geometry?.rotation, 0)
      const shape = d.shape || 'rectangle'
      const border = num(st.borderWidth, 2) > 0 && num(st.borderOpacity, 1) > 0 && hex(st.borderColor)
      const filled = num(st.fillOpacity, 1) > 0 && hex(st.fillColor)
      const color = border ? visible(st.borderColor) : filled ? visible(st.fillColor) : '#ffffff'
      const fill = filled && light(filled) < 0.95 && light(filled) > 0.05 ? 0.15 : 0
      const look = { color, w: clamp(num(st.borderWidth, 2), 1, 40), fill, dash: st.borderStyle === 'dashed' || st.borderStyle === 'dotted' }
      if (shape === 'rectangle' || shape === 'round_rectangle') {
        if (rot) add({ type: 'poly', ...look, k: { 0: turn(fit([[0, 0], [1, 0], [1, 1], [0, 1]], b), b.c, rot) } })
        else add({ type: 'rect', ...look, k: { 0: corners(b) } })
      } else if (shape === 'circle' && (!rot || Math.abs(b.w - b.h) < 1)) {
        add({ type: 'ellipse', ...look, k: { 0: corners(b) } })
      } else {
        add({ type: 'poly', ...look, k: { 0: turn(fit(shape === 'circle' ? ring : outlines[shape] || [[0, 0], [1, 0], [1, 1], [0, 1]], b), b.c, rot) } })
      }
      const text = plain(d.content)
      if (styled(d.content)) skipped.style++
      if (text) centred(text.slice(0, 4000), b.c, num(st.fontSize, 14), visible(st.color))
    } else if (t === 'image') {
      const src = images[i.id]
      if (!src) {
        skipped[src === null ? 'large' : 'image']++
        continue
      }
      const b = box(i)
      if (num(i.geometry?.rotation, 0)) skipped.rotation++
      add({ type: 'image', src, label: plain(d.title).slice(0, 60), k: { 0: corners(b) } })
    } else skipped[Object.hasOwn(names, t) && !['tag', 'style', 'rotation', 'curve', 'large', 'image', 'connector'].includes(t) ? t : 'other']++
  }

  const edge = (b, toward) => {
    const dx = toward[0] - b.c[0]
    const dy = toward[1] - b.c[1]
    if (!dx && !dy) return b.c
    const s = Math.min(dx ? b.w / 2 / Math.abs(dx) : Infinity, dy ? b.h / 2 / Math.abs(dy) : Infinity, 1)
    return [b.c[0] + dx * s, b.c[1] + dy * s]
  }
  const pinned = (end, b) => {
    const p = end?.position
    if (!p || p.x == null || p.y == null) return null
    return [b.x + num(p.x, 50) / 100 * b.w, b.y + num(p.y, 50) / 100 * b.h]
  }
  const point = end => {
    const item = byId.get(String(end?.id ?? ''))
    if (!item) return null
    const b = box(item)
    return { fixed: pinned(end, b), b }
  }

  for (const c of connectors) {
    const a = point(c.startItem)
    const z = point(c.endItem)
    if (!a || !z) {
      skipped.connector++
      continue
    }
    const start = a.fixed || edge(a.b, z.fixed || z.b.c)
    const end = z.fixed || edge(z.b, a.fixed || a.b.c)
    const st = c.style || {}
    if (c.shape === 'curved') skipped.curve++
    const elbow = [end[0], start[1]]
    const bend = c.shape === 'elbowed' && start[0] !== end[0] && start[1] !== end[1] ? elbow : [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2]
    const head = st.endStrokeCap ?? 'stealth'
    const tail = st.startStrokeCap ?? 'none'
    const pts = head === 'none' && tail !== 'none' ? [end, bend, start] : [start, bend, end]
    const w = clamp(num(st.strokeWidth, 1) * 2, 3, 40)
    add({
      type: head === 'none' && tail === 'none' ? 'line' : 'arrow',
      color: visible(st.strokeColor),
      w,
      head: Math.max(22, w * 6),
      dash: st.strokeStyle === 'dashed' || st.strokeStyle === 'dotted',
      label: plain(c.captions?.[0]?.content).replace(/\n/g, ' ').slice(0, 60),
      k: { 0: pts }
    })
  }

  const all = out.flatMap(i => i.k[0])
  const dx = all.length ? 40 - Math.min(...all.map(p => p[0])) : 0
  const dy = all.length ? 40 - Math.min(...all.map(p => p[1])) : 0
  const shift = p => [Math.round((p[0] + dx) * 100) / 100, Math.round((p[1] + dy) * 100) / 100]

  return {
    raw: {
      title: plain(board.name).slice(0, 80) || 'Miro board',
      phases: phases.length ? phases.map((p, n) => ({ id: `p${n}`, name: p.name, task: '', view: [...shift(p.view), p.view[2]] })) : [{ id: 'p0', name: 'Phase 1', task: '', view: null }],
      items: out.map((i, n) => ({ ...i, dash: i.dash || undefined, id: `m${n.toString(36)}`, z: n, k: { 0: i.k[0].map(shift) } })),
      order: {}
    },
    kept: Math.min(out.length, 4000),
    skipped
  }
}
