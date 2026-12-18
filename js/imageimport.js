import * as assets from './assets.js'
import { drop } from './db.js'
import { blank, boards, uid } from './store.js'
import { cleanItem } from './clean.js'

const most = 4096

const checkSize = (width, height) => {
  if (!width || !height || Math.max(width, height) > 12000 || width * height > 32000000) {
    throw Error('Choose an image up to 32 MP and 12,000 pixels per side.')
  }
  if (Math.max(width, height) > most * Math.min(width, height)) throw Error('Image too narrow to resize.')
}

const inspect = async (file, jpg, image) => {
  if (file.size > 25 * 1024 * 1024) throw Error('Choose a file up to 25 MB.')
  const bytes = new Uint8Array(await file.slice(0, 24).arrayBuffer())
  if (!image.isConnected) return
  const matches = signature => signature.every((b, i) => bytes[i] === b)
  const jpeg = matches([255, 216, 255])
  if (!jpeg && (jpg || !matches([137, 80, 78, 71, 13, 10, 26, 10]))) {
    throw Error(jpg ? 'Choose a JPG file.' : 'Choose a JPG or PNG file.')
  }
  if (!jpeg && bytes.length === 24) {
    const header = new DataView(bytes.buffer)
    checkSize(header.getUint32(16), header.getUint32(20))
  }
  const blob = file.slice(0, file.size, jpeg ? 'image/jpeg' : 'image/png')
  image.src = URL.createObjectURL(blob)
  await image.decode().catch(() => { throw Error('Could not decode this image. Choose another file.') })
  checkSize(image.naturalWidth, image.naturalHeight)
  return blob
}

const save = async (blob, title) => {
  const board = blank()
  board.title = title
  const { src, w, h } = await assets.add(blob, { most })
  try {
    const scale = 1600 / Math.max(w, h)
    const item = cleanItem({ type: 'image', src, label: title, k: { 0: [[0, 0], [w * scale, h * scale]] } }, uid())
    if (!item) throw Error('Invalid image layer')
    board.items.push(item)
    await boards.save(board)
    return board.id
  } catch (error) {
    await drop('blobs', src.slice(6))
    throw error
  }
}

const styles = `
  .image-import form { display: grid; gap: 14px }
  .image-import img { display: block; width: 100%; max-height: 45dvh; object-fit: contain; background: #000; border-radius: 7px }
  .image-import label { display: grid; gap: 6px }
  .image-import input { width: 100%; font-size: 1rem; min-height: var(--hit) }
  .image-import .meta { color: var(--soft); display: flex; justify-content: space-between }
  .image-import [role=alert]:empty { display: none }
  .image-import[open] { animation: image-enter 180ms var(--out) }
  @keyframes image-enter { from { opacity: 0; transform: scale(.97) } }
  @media (prefers-reduced-motion: reduce) {
    .image-import[open], .image-import::backdrop { animation: none }
  }`

export const importImage = (source = 'image') => {
  const jpg = source === 'strat'
  const dialog = document.createElement('dialog')
  dialog.className = 'dialog image-import'
  dialog.setAttribute('aria-labelledby', 'image-heading')
  dialog.innerHTML = `<style>${styles}</style>
    <form>
      <h2 id="image-heading">${jpg ? 'StratSketch image' : 'Import image'}</h2>
      <p class="steps" ${jpg ? '' : 'hidden'}>For each slide, choose Share → Download Screenshot.</p>
      <input type="file" hidden accept="${jpg ? 'image/jpeg' : 'image/jpeg,image/png'}">
      <img hidden alt="Board preview">
      <div class="meta" hidden><span></span><span>1 image layer</span></div>
      <label hidden>Board name<input required maxlength="80" disabled></label>
      <p role="alert"></p>
      <div class="row end"><button type="button">Cancel</button><button type="submit" class="primary">Choose image</button></div>
    </form>`
  const form = dialog.querySelector('form')
  const [picker, title] = form.querySelectorAll('input')
  const [cancel, submit] = form.querySelectorAll('button')
  const image = form.querySelector('img')
  const meta = form.querySelector('.meta')
  const error = form.querySelector('[role=alert]')
  let blob
  let saving = false
  const release = () => {
    if (image.src) URL.revokeObjectURL(image.src)
    image.removeAttribute('src')
  }
  dialog.onclose = () => {
    release()
    dialog.remove()
  }
  dialog.oncancel = e => {
    if (saving) e.preventDefault()
  }
  cancel.onclick = () => dialog.close()
  picker.oncancel = () => {
    if (!jpg && !error.textContent) dialog.close()
  }
  picker.onchange = async () => {
    const file = picker.files[0]
    if (!file) return
    picker.value = ''
    error.textContent = ''
    submit.disabled = true
    try {
      blob = await inspect(file, jpg, image)
      if (!dialog.open) return
      form.querySelector('.steps').hidden = true
      image.hidden = meta.hidden = title.parentElement.hidden = title.disabled = false
      meta.firstElementChild.textContent = `${image.naturalWidth} × ${image.naturalHeight} px`
      title.value = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 80) || 'Untitled'
      submit.textContent = 'Import as image'
      title.focus()
      title.select()
    } catch (e) {
      release()
      error.textContent = e.message
    } finally {
      submit.disabled = false
    }
  }
  title.oninput = () => { submit.disabled = !title.value.trim() }
  form.onsubmit = async e => {
    e.preventDefault()
    if (submit.disabled) return
    if (!blob) return picker.click()
    saving = submit.disabled = cancel.disabled = title.disabled = true
    error.textContent = ''
    try {
      const id = await save(blob, title.value.trim())
      if (!dialog.open) return
      dialog.close()
      location.hash = `#/b/${id}`
    } catch {
      error.textContent = 'Could not save the board. Check available storage and try again.'
      saving = submit.disabled = cancel.disabled = title.disabled = false
    }
  }
  document.body.append(dialog)
  dialog.showModal()
  if (!jpg) picker.click()
}
