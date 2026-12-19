import * as db from './db.js'

export const levels = [480, 1280]
const urls = new Map()
const asking = new Map()
const id = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6)

const draw = async (source, w, h, type = 'image/webp', quality = 0.86) => {
  const c = new OffscreenCanvas(w, h)
  const g = c.getContext('2d')
  g.imageSmoothingQuality = 'high'
  g.drawImage(source, 0, 0, w, h)
  return c.convertToBlob({ type, quality })
}

export const prepareImage = async (file, { most = 2600, exact = false } = {}) => {
  const bitmap = await createImageBitmap(file)
  const { width, height } = bitmap
  const s = Math.min(1, most / Math.max(width, height))
  const blob = await draw(bitmap, Math.round(width * s), Math.round(height * s), exact ? 'image/png' : 'image/webp')
  bitmap.close()
  return { blob, width, height }
}

export const add = async (file, options) => {
  const { blob, width, height } = await prepareImage(file, options)
  const key = id()
  await db.put('blobs', blob, key)
  return { src: `asset:${key}`, w: width, h: height }
}

const full = async (src, files) => {
  if (!src.startsWith('asset:')) return (await fetch(src)).blob()
  const key = src.slice(6)
  const mine = await db.get('blobs', key)
  if (mine) return mine
  const from = files?.[key]
  if (!from) return null
  const r = await fetch(from)
  if (!r.ok) return null
  const blob = await r.blob()
  db.put('blobs', blob, key).catch(() => {})
  return blob
}

export const blobOf = async (src, level = 0, files) => {
  if (!level) return full(src, files)
  const key = `${src.replace('asset:', '')}@${level}`
  const saved = await db.get('blobs', key)
  if (saved) return saved
  const whole = await full(src, files)
  if (!whole) return null
  const bitmap = await createImageBitmap(whole)
  const s = Math.min(1, level / Math.max(bitmap.width, bitmap.height))
  const blob = s === 1 ? whole : await draw(bitmap, Math.round(bitmap.width * s), Math.round(bitmap.height * s), 'image/webp', 0.8)
  bitmap.close()
  db.put('blobs', blob, key).catch(() => {})
  return blob
}

export const take = async (src, level, files) => {
  const key = `${src}@${level}`
  const held = urls.get(key)
  if (held) {
    held.uses++
    return { key, url: held.url }
  }
  if (!asking.has(key)) asking.set(key, blobOf(src, level, files).finally(() => asking.delete(key)))
  const blob = await asking.get(key)
  if (!blob) return null
  const now = urls.get(key)
  if (now) {
    now.uses++
    return { key, url: now.url }
  }
  const url = URL.createObjectURL(blob)
  urls.set(key, { url, uses: 1 })
  return { key, url }
}

export const release = key => {
  const held = urls.get(key)
  if (!held || --held.uses) return
  URL.revokeObjectURL(held.url)
  urls.delete(key)
}

export const encode = async blob => new Promise(done => {
  const r = new FileReader()
  r.onload = () => done(r.result)
  r.readAsDataURL(blob)
})

export const decode = async (data, key) => {
  if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(data)) return false
  await db.put('blobs', await (await fetch(data)).blob(), key)
  return true
}

export const sweep = async used => {
  for (const key of await db.keys('blobs')) if (!used.has(String(key).split('@')[0])) await db.drop('blobs', key)
}
