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

const problems = { token: 'Token rejected', missing: 'Board not found', slow: 'Miro is rate limiting. Try again in a minute', offline: 'Miro could not be reached. Try again' }

const pool = async (list, size, fn) => {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => {
    while (next < list.length) await fn(list[next++])
  }))
}

export const miroDialog = () => {
  const d = open('Import from Miro', `<form class="miroin" novalidate>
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
  const stop = new AbortController()
  let busy = false
  let made = null
  d.addEventListener('close', () => {
    stop.abort()
    key.value = ''
  })
  const sync = () => { go.disabled = busy || (!made && !(boardId(link.value) && goodToken(key.value))) }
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
      throw new Error(problems[error] || error === 'large' ? error : 'offline')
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

  const run = async () => {
    const board = boardId(link.value)
    const auth = `Bearer ${key.value.trim()}`
    busy = true
    form.classList.add('busy')
    link.readOnly = key.readOnly = true
    sync()
    go.textContent = 'Importing'
    try {
      state.textContent = 'Reading board'
      const meta = await (await ask(board, auth, 'path=board')).json()
      const items = await every(board, auth, 'items', n => { state.textContent = `Reading ${n} items` })
      const connectors = await every(board, auth, 'connectors', n => { state.textContent = `Reading ${items.length + n} items` })
      const pictures = items.filter(i => i.type === 'image')
      const images = {}
      const assets = {}
      let done = 0
      if (pictures.length) state.textContent = `Saving images 0/${pictures.length}`
      await pool(pictures, 3, async i => {
        const id = String(i.data?.imageUrl || '').match(/images\/(\d+)/)?.[1]
        try {
          if (!id) throw new Error('bad')
          const { src } = await add(await (await ask(board, auth, `image=${id}`)).blob())
          assets[src.slice(6)] = await encode(await blobOf(src))
          images[i.id] = src
        } catch (error) {
          if (stop.signal.aborted) throw error
          if (error.message === 'large') images[i.id] = null
        }
        state.textContent = `Saving images ${++done}/${pictures.length}`
      })
      const { raw, kept, skipped } = fromMiro({ board: meta, items, connectors, images })
      made = await unpack({ ...raw, assets })
      if (!made) throw new Error('offline')
      await boards.save(made)
      const note = lost(skipped)
      if (!note) {
        d.leave()
        location.hash = `#/b/${made.id}`
        return
      }
      state.textContent = `Imported ${kept} items. ${note}`
      form.classList.add('done')
      go.textContent = 'Open board'
      busy = false
      sync()
      go.focus()
    } catch (error) {
      if (stop.signal.aborted) return
      state.textContent = problems[error.message] || problems.offline
      go.textContent = 'Try again'
      busy = false
      link.readOnly = key.readOnly = false
      form.classList.remove('busy')
      sync()
    }
  }

  form.onsubmit = e => {
    e.preventDefault()
    if (made) {
      d.leave()
      location.hash = `#/b/${made.id}`
      return
    }
    if (busy || go.disabled) return
    run()
  }
  link.focus()
  return d
}
