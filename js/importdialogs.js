import { unpack, boards } from './store.js'
import { add, encode, blobOf } from './assets.js'
import { icon } from './icons.js'
import { fromMiro, lost } from './miro.js'

if (!document.querySelector('link[href="css/importdialogs.css"]')) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'css/importdialogs.css' }))

const open = (title, body, cls = '') => {
  const d = document.createElement('dialog')
  d.className = `dialog ${cls}`
  d.setAttribute('aria-label', title)
  d.innerHTML = `<header><h2>${title}</h2><button type="button" class="close" aria-label="Close">${icon('close')}</button></header><div class="inner">${body}</div>`
  document.body.append(d)
  let leaving = false
  d.leave = () => {
    if (leaving) return
    leaving = true
    d.classList.add('out')
    setTimeout(() => d.close(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 130)
  }
  d.querySelector('.close').onclick = d.leave
  d.addEventListener('mousedown', e => e.target === d && d.leave())
  d.addEventListener('cancel', e => {
    e.preventDefault()
    d.leave()
  })
  d.addEventListener('close', () => d.remove())
  d.showModal()
  return d
}

export const boardId = value => {
  const v = String(value || '').trim()
  const m = v.match(/^(?:https?:\/\/)?(?:[\w-]+\.)?miro\.com\/app\/board\/([^/?#\s]+)/i)
  if (!m && /[/.:\s]/.test(v)) return null
  let id = m ? m[1] : v
  try {
    id = decodeURIComponent(id)
  } catch {
    return null
  }
  return /^[\w=-]{4,40}$/.test(id) ? id : null
}
const goodToken = v => /^[\w.~+/=-]{16,400}$/.test(String(v || '').trim())

const limited = 'Miro is rate limiting. Try again in a minute'
const problems = {
  token: 'Token rejected',
  missing: 'Board not found',
  slow: limited,
  limited,
  offline: 'Network error. Check your connection and try again'
}

const pool = async (list, size, fn) => {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => {
    while (next < list.length) await fn(list[next++])
  }))
}

export const miroDialog = ({ onImage } = {}) => {
  const d = open('Import from Miro', `<style>
    .dialog.importer { max-width: none }
    .dialog.importer .close { min-width: var(--hit) }
    .importer .links a { transition: none }
    @media (prefers-reduced-motion: reduce) {
      .dialog.importer, .dialog.importer::backdrop, .importer * { animation: none !important; transition: none !important; transform: none !important }
    }
  </style><form class="miroin" novalidate>
    <label class="slot"><span>Board link</span><input name="board" inputmode="url" autocomplete="off" spellcheck="false" autocapitalize="off" required><em class="bad" aria-live="polite"></em></label>
    <label class="slot"><span>Access token</span><input name="token" type="password" autocomplete="off" spellcheck="false" autocapitalize="off" required></label>
    <nav class="links"><a href="https://miro.com/app/settings/user-profile/apps" target="_blank" rel="noopener noreferrer">Get a token</a><a href="https://help.miro.com/hc/en-us/articles/360017572754-Board-export" target="_blank" rel="noopener noreferrer">Export as image</a></nav>
    <p class="state" role="status" aria-live="polite"></p>
    <button class="primary go" disabled>Import</button>
  </form>`, 'small importer')
  const form = d.querySelector('form')
  const link = form.elements.board
  const key = form.elements.token
  const go = form.querySelector('.go')
  const state = form.querySelector('.state')
  const bad = form.querySelector('.bad')
  const exportLink = form.querySelector('.links a:last-child')
  if (onImage) {
    exportLink.setAttribute('role', 'button')
    exportLink.onclick = e => {
      e.preventDefault()
      d.addEventListener('close', () => onImage('image'), { once: true })
      d.leave()
    }
    exportLink.onkeydown = e => {
      if (e.key !== ' ') return
      e.preventDefault()
      if (!e.repeat) exportLink.click()
    }
  }
  const retry = document.createElement('button')
  retry.type = 'button'
  retry.textContent = 'Try again'
  const stop = new AbortController()
  let busy = false
  let made = null
  let pending = null
  let source = null
  let failed = []
  let summary = ''
  let savedId = null
  let auth = ''
  d.addEventListener('close', () => {
    stop.abort()
    auth = ''
    source = null
    key.value = ''
  })
  const sync = () => { go.disabled = busy || (!pending && !savedId && !(boardId(link.value) && goodToken(key.value))) }
  const check = () => {
    const wrong = link.value.trim() && !boardId(link.value)
    bad.textContent = wrong ? 'Not a Miro board link' : ''
    link.toggleAttribute('aria-invalid', Boolean(wrong))
  }
  link.addEventListener('blur', check)
  link.addEventListener('input', () => {
    if (bad.textContent && boardId(link.value)) check()
    sync()
  })
  key.addEventListener('input', sync)

  const ask = async (board, auth, query) => {
    const r = await fetch(`/api/miro?board=${encodeURIComponent(board)}&${query}`, { headers: { authorization: auth }, cache: 'no-store', signal: stop.signal })
    if (!r.ok) {
      const { error } = await r.json().catch(() => ({}))
      const known = Object.hasOwn(problems, error) || error === 'large'
      throw new Error(known ? error : 'offline')
    }
    return r
  }
  const every = async (board, auth, path, seen) => {
    const out = []
    let cursor = ''
    for (let n = 0; n < 200; n++) {
      const page = await (await ask(board, auth, `path=${path}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)).json()
      out.push(...(page.data || []))
      seen(out.length)
      if (!page.cursor || out.length >= 6000) break
      cursor = page.cursor
    }
    return out
  }

  const read = async board => {
    state.textContent = 'Reading board'
    const meta = await (await ask(board, auth, 'path=board')).json()
    const items = await every(board, auth, 'items', n => { state.textContent = 'Reading ' + n + ' items' })
    const connectors = await every(board, auth, 'connectors', n => { state.textContent = 'Reading ' + (items.length + n) + ' items' })
    failed = items.filter(i => i.type === 'image').map(i => i.id)
    return { board: meta, items, connectors, images: Object.create(null), assets: {} }
  }

  const build = async board => {
    const { items, images, assets } = source
    const ids = new Set(failed)
    const pictures = items.filter(i => ids.has(i.id) && i.type === 'image')
    failed = []
    let done = 0
    const progress = () => { state.textContent = 'Saving images ' + done + '/' + pictures.length }
    if (pictures.length) progress()
    await pool(pictures, 3, async i => {
      const id = String(i.data?.imageUrl || '').match(/images\/(\d+)/)?.[1]
      try {
        if (!id) throw new Error('bad')
        const { src } = await add(await (await ask(board, auth, 'image=' + id)).blob())
        assets[src.slice(6)] = await encode(await blobOf(src))
        images[i.id] = src
      } catch (error) {
        if (stop.signal.aborted) throw error
        failed.push(i.id)
        if (error.message === 'large') images[i.id] = null
      }
      done++
      progress()
    })
    const { raw, kept, skipped } = fromMiro(source)
    const boardDoc = await unpack({ ...raw, assets })
    if (!boardDoc) throw new Error('unpack')
    if (savedId) boardDoc.id = savedId
    const note = lost({ ...skipped, image: 0, large: 0 })
    const loss = failed.length ? failed.length + (failed.length === 1 ? ' image failed.' : ' images failed.') : ''
    summary = [loss, note].filter(Boolean).join(' ')
    if (summary) summary = `Imported ${kept} ${kept === 1 ? 'item' : 'items'}. ${summary}`
    return boardDoc
  }

  const enter = () => {
    d.leave()
    location.hash = '#/b/' + made.id
  }

  const finish = (message, action) => {
    busy = false
    form.classList.remove('busy')
    state.textContent = message
    go.textContent = action
    sync()
    go.focus()
  }

  const run = async () => {
    if (busy || go.disabled) return
    busy = true
    made = null
    retry.remove()
    form.classList.add('busy')
    link.readOnly = key.readOnly = true
    sync()
    go.textContent = 'Importing'
    if (!pending) {
      const board = boardId(link.value)
      try {
        if (!source) {
          if (!auth) auth = 'Bearer ' + key.value.trim()
          source = await read(board)
        }
        pending = await build(board)
      } catch (error) {
        if (stop.signal.aborted) return
        const message = source ? 'Could not import the board. Try again' : problems[error.message] || problems.offline
        source = null
        if (!savedId) {
          auth = ''
          link.readOnly = key.readOnly = false
        }
        finish(message, 'Try again')
        return
      }
    }
    if (stop.signal.aborted) return
    state.textContent = 'Saving board'
    try {
      await boards.save(pending)
    } catch {
      if (!stop.signal.aborted) finish('Could not save the board. Try again', 'Try again')
      return
    }
    if (stop.signal.aborted) return
    made = pending
    pending = null
    savedId = made.id
    key.value = ''
    if (!failed.length) {
      auth = ''
      source = null
    }
    if (!summary) return enter()
    form.classList.add('done')
    if (failed.length) go.before(retry)
    finish(summary, 'Open board')
  }

  retry.onclick = run
  form.onsubmit = e => {
    e.preventDefault()
    if (made) enter()
    else run()
  }
  link.focus()
  return d
}
