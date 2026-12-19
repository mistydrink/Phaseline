import { calm } from './motion.js'
import { unpack, boards } from './store.js'
import { prepareImage, encode } from './assets.js'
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
    setTimeout(() => d.close(), calm.matches ? 0 : 130)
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
  token: 'Miro rejected this token',
  permission: 'Miro denied access. Check the board permissions and connected team.',
  reconnect: 'Reconnect Miro to continue.',
  denied: 'Your Phaseline session expired. Reload to sign in.',
  cap: 'This board is too large to preview. Export it as an image instead.',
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

const help = '<a href="https://help.miro.com/hc/en-us/articles/360017572754-Board-export" target="_blank" rel="noopener noreferrer">Export as image</a>'
const action = async name => {
  const response = await fetch('/api/miro?action=' + name, {
    method: name === 'status' ? 'GET' : 'POST', cache: 'no-store',
    headers: { 'x-phaseline': 'miro' }
  })
  if (!response.ok) throw Error('offline')
  return response.json()
}

export const miroDialog = ({ onImage, result } = {}) => {
  const d = open('Import from Miro', `<form class="miroin" novalidate>
    <fieldset>
      <div class="connection" hidden>
        <button type="button" class="connect">Sign in with Miro</button>
        <button type="button" class="disconnect" hidden>Disconnect</button>
      </div>
      <label class="slot"><span>Board link</span><input name="board" inputmode="url" autocomplete="off" spellcheck="false" required><em class="bad"></em></label>
      <details class="manual"><summary>Use an access token instead</summary><label class="slot"><span>Access token</span><input name="token" type="password" autocomplete="off" spellcheck="false"><em class="bad"></em></label>
      <nav class="links"><a href="https://miro.com/app/settings/user-profile/apps" target="_blank" rel="noopener noreferrer">Get a token</a></nav></details>\n      <nav class="links">${help}</nav>
    </fieldset>
    <p class="state" role="status"></p>
    <div class="review" hidden><strong></strong><ul></ul></div>
    <button type="button" class="fallback" hidden>Import an image instead</button>
    <button type="button" class="retry" hidden>Try again</button>
    <button class="primary go" disabled>Preview</button>
  </form>`, 'small importer')
  const $ = selector => d.querySelector(selector)
  const form = $('form')
  const link = form.elements.board
  const key = form.elements.token
  const go = $('.go')
  const state = $('.state')
  const review = $('.review')
  const retry = $('.retry')
  const fallback = $('.fallback')
  const connect = $('.connect')
  const disconnect = $('.disconnect')
  let connected = false
  let controller, timer, meta, preview, source
  let busy = true
  let bytes = 0

  const reset = () => {
    clearTimeout(timer)
    controller?.abort()
    controller = new AbortController()
    meta = preview = source = null
    bytes = 0
    review.hidden = retry.hidden = fallback.hidden = go.disabled = true
    state.textContent = ''
    go.textContent = 'Preview'
  }
  const leave = d.leave
  d.leave = () => { reset(); leave() }
  d.addEventListener('close', () => { reset(); key.value = '' })
  const setBusy = value => {
    busy = value
    $('fieldset').disabled = value
    retry.disabled = value
    go.disabled = value || !meta || (preview && !preview.kept)
  }
  const mode = data => {
    connected = data.connected
    $('.connection').hidden = !data.enabled
    disconnect.hidden = !connected
    connect.textContent = connected ? 'Reconnect Miro' : 'Sign in with Miro'
    for (const el of d.querySelectorAll('.manual')) el.hidden = connected
    if (connected) key.value = ''
    if (!data.enabled) $('.manual').open = true
    setBusy(false)
  }
  const ask = async (query, signal) => {
    const headers = connected ? { 'x-phaseline': 'miro' } : { authorization: 'Bearer ' + key.value.trim() }
    const response = await fetch('/api/miro?board=' + encodeURIComponent(boardId(link.value)) + '&' + query,
      { headers, signal, cache: 'no-store' })
    if (!response.ok) {
      const { error } = await response.json().catch(() => ({}))
      if (connected && error === 'token') throw Error('reconnect')
      throw Error(Object.hasOwn(problems, error) || error === 'large' ? error : 'offline')
    }
    return response
  }
  const invalid = (input, message) => {
    input.toggleAttribute('aria-invalid', Boolean(message))
    input.nextElementSibling.textContent = message
  }
  const validate = () => {
    reset()
    const id = boardId(link.value)
    const good = connected || goodToken(key.value)
    invalid(link, link.value.trim() && !id ? 'Not a Miro board link' : '')
    invalid(key, key.value.trim() && !good ? 'Check the access token format' : '')
    if (busy || !id || !good) return
    const { signal } = controller
    state.textContent = 'Checking board access…'
    timer = setTimeout(async () => {
      try {
        const board = await (await ask('path=board', signal)).json()
        if (signal.aborted) return
        meta = board
        state.textContent = 'Ready to preview ' + (board.name || 'this board')
        go.disabled = false
      } catch (e) {
        if (signal.aborted) return
        state.textContent = problems[e.message] || problems.offline
        retry.hidden = false
        if (e.message === 'token') key.setAttribute('aria-invalid','true')
      }
    }, 600)
  }
  link.oninput = key.oninput = validate
  $('.manual').ontoggle = () => {
    if (!$('.manual').open && key.value) {
      key.value = ''
      validate()
    }
  }
  connect.onclick = async () => {
    reset()
    setBusy(true)
    const { signal } = controller
    try {
      const { url } = await action('connect')
      if (signal.aborted) return
      try { sessionStorage.setItem('miro-board', boardId(link.value) || '') } catch {}
      location.assign(url)
    } catch {
      setBusy(false)
      validate()
      state.textContent = 'Could not connect to Miro. Try again.'
    }
  }
  disconnect.onclick = async () => {
    reset()
    setBusy(true)
    try {
      await action('disconnect')
      mode({enabled:true, connected:false})
      validate()
      state.textContent = 'Miro disconnected from Phaseline.'
    } catch { setBusy(false); state.textContent = 'Could not disconnect. Try again.' }
  }
  fallback.onclick = () => {
    d.addEventListener('close', () => onImage('image'), { once:true })
    d.leave()
  }
  const every = async (path, signal) => {
    const rows = []
    let cursor = ''
    for (let n = 0; n < 200; n++) {
      const page = await (await ask('path=' + path + '&cursor=' + encodeURIComponent(cursor), signal)).json()
      rows.push(...(page.data || []))
      signal.throwIfAborted()
      state.textContent = 'Checking ' + rows.length + ' ' + path
      if (!page.cursor) return rows
      if (rows.length >= 6000) break
      cursor = page.cursor
    }
    throw Error('cap')
  }
  const inspect = async signal => {
    if (!source) {
      const items = await every('items', signal)
      const connectors = await every('connectors', signal)
      source = { board:meta, items, connectors, images:Object.create(null), assets:{} }
    }
    const data = source
    const list = data.items.filter(i => i.type === 'image' && data.images[i.id] === undefined)
    let count = 0
    await pool(list, 3, async i => {
      signal.throwIfAborted()
      const id = String(i.data?.imageUrl || '').match(/images\/(\d+)/)?.[1]
      try {
        if (!id) throw Error('bad')
        const file = await (await ask('image=' + id, signal)).blob()
        const { blob } = await prepareImage(file)
        signal.throwIfAborted()
        bytes += blob.size
        if (bytes > 64 * 1024 * 1024) throw Error('cap')
        const name = 'img' + data.items.indexOf(i)
        data.assets[name] = await encode(blob)
        data.images[i.id] = 'asset:' + name
      } catch (e) {
        if (signal.aborted || ['cap','token','reconnect','denied','limited','slow'].includes(e.message)) throw e
        if (e.message === 'large') data.images[i.id] = null
      }
      signal.throwIfAborted()
      state.textContent = 'Checking images ' + (++count) + '/' + list.length
    })
    signal.throwIfAborted()
    preview = fromMiro(data)
    const { raw, kept, skipped } = preview
    review.hidden = false
    $('.review strong').textContent = kept + (kept === 1 ? ' item ready' : ' items ready')
    const ul = $('.review ul')
    ul.replaceChildren()
    const row = message => {
      const li = document.createElement('li')
      li.textContent = message
      ul.append(li)
      return li
    }
    for (const [type,n] of Object.entries(skipped)) if (n) {
      const li = row(lost({[type]:n}).replace('Skipped ', 'Will skip '))
      if (type === 'large') li.insertAdjacentHTML('beforeend', ' ' + help)
    }
    if (raw.items.length > kept) row('Will skip ' + (raw.items.length - kept) + ' items over the 4,000 item limit.')
    state.textContent = ul.children.length ? 'Review before importing' : 'Nothing will be skipped.'
    fallback.hidden = !onImage || !(skipped.image || skipped.large)
    retry.hidden = !skipped.image
    retry.textContent = 'Retry missing images'
    go.textContent = 'Import'
  }
  async function run() {
    if (busy || !meta || !d.open) return
    setBusy(true)
    retry.hidden = fallback.hidden = true
    const {signal} = controller
    try {
      if (!preview) {
        state.textContent = 'Preparing preview…'
        await inspect(signal)
      } else if (preview.kept) {
        state.textContent = 'Saving board…'
        const board = await unpack({ ...preview.raw, assets:source.assets })
        signal.throwIfAborted()
        if (!board) throw Error('save')
        await boards.save(board)
        if (signal.aborted) return
        d.leave()
        location.hash = '#/b/' + board.id
      }
    } catch (e) {
      if (signal.aborted) return
      if (!preview) {
        reset()
        retry.hidden = false
        retry.textContent = 'Check again'
      }
      state.textContent = problems[e.message] || (preview ? 'Could not save. Try again.' : problems.offline)
    } finally {
      if (d.open) setBusy(false)
    }
  }
  retry.onclick = () => {
    if (!meta) return validate()
    preview = null
    review.hidden = true
    run()
  }
  form.onsubmit = e => { e.preventDefault(); if (!go.disabled) run() }
  reset()
  setBusy(true)
  action('status').catch(() => ({ enabled:false, connected:false })).then(data => {
    if (!d.open || d.classList.contains('out')) return
    mode(data)
    if (result) {
      try {
        link.value = sessionStorage.getItem('miro-board') || ''
        sessionStorage.removeItem('miro-board')
      } catch {}
      if (result === 'connected' && connected) validate()
      else state.textContent = 'Miro was not connected. Try signing in again.'
    }
    link.focus()
  })
  return d
}
