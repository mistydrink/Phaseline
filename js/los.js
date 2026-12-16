const cache = new Map()

const soften = (data, w, h) => {
  const out = new Float32Array(data.length)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let sum = 0
    let n = 0
    for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) {
      sum += data[j * w + i]
      n++
    }
    out[y * w + x] = sum / n
  }
  return out
}

export const loadHeight = src => new Promise((done, fail) => {
  const img = new Image()
  img.onerror = fail
  img.onload = () => {
    const scale = Math.min(1, 320 / Math.max(img.width, img.height))
    const w = Math.max(2, Math.round(img.width * scale))
    const h = Math.max(2, Math.round(img.height * scale))
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h })
    const g = c.getContext('2d', { willReadFrequently: true })
    g.drawImage(img, 0, 0, w, h)
    const px = g.getImageData(0, 0, w, h).data
    const data = new Float32Array(w * h)
    for (let i = 0; i < data.length; i++) data[i] = (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 765
    done({ w, h, data: soften(soften(data, w, h), w, h), src: c.toDataURL('image/png') })
  }
  img.src = src
})

export const visible = (field, ox, oy, eye, relief, reach, target = 0) => {
  const { w, h, data } = field
  const seen = new Uint8Array(w * h)
  const sx = Math.round(ox)
  const sy = Math.round(oy)
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return seen
  const base = data[sy * w + sx] * relief + eye
  seen[sy * w + sx] = 1
  const rays = Math.ceil(reach * 4 * Math.PI)
  for (let r = 0; r < rays; r++) {
    const a = r / rays * Math.PI * 2
    const dx = Math.cos(a)
    const dy = Math.sin(a)
    let top = -Infinity
    for (let d = 1; d <= reach; d++) {
      const x = Math.round(sx + dx * d)
      const y = Math.round(sy + dy * d)
      if (x < 0 || y < 0 || x >= w || y >= h) break
      const rise = data[y * w + x] * relief - base
      if ((rise + target) / d >= top) seen[y * w + x] = 1
      top = Math.max(top, rise / d)
    }
  }
  return seen
}

export const sight = (field, area, item, p) => {
  const key = [item.id, p, item.range, item.eye, item.relief, item.color, area.x, area.y, area.w, area.h, field.src.length].join()
  const old = cache.get(item.id)
  if (old?.key === key) return old.out
  const unit = field.w / area.w
  const seen = visible(field, (p[0] - area.x) * unit, (p[1] - area.y) * field.h / area.h, item.eye * unit, item.relief * unit, item.range * unit, 2 * unit)
  const c = Object.assign(document.createElement('canvas'), { width: field.w, height: field.h })
  const g = c.getContext('2d')
  const img = g.createImageData(field.w, field.h)
  const [cx, cy, rr] = [(p[0] - area.x) * unit, (p[1] - area.y) * field.h / area.h, (item.range * unit) ** 2]
  for (let i = 0; i < seen.length; i++) {
    if (((i % field.w) - cx) ** 2 + (Math.floor(i / field.w) - cy) ** 2 > rr) continue
    const on = seen[i]
    img.data.set(on ? [255, 211, 63, 105] : [10, 12, 14, 150], i * 4)
  }
  g.putImageData(img, 0, 0)
  const out = { src: c.toDataURL('image/png'), ...area }
  cache.set(item.id, { key, out })
  return out
}
