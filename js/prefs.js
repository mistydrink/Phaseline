const root = 'phaseline:'
const idOf = v => typeof v === 'string' && /^\d{1,20}$/.test(v) ? v : null

const read = key => {
  try {
    return JSON.parse(localStorage.getItem(root + key))
  } catch {
    return null
  }
}
const write = (key, value) => {
  try {
    if (value == null) localStorage.removeItem(root + key)
    else localStorage.setItem(root + key, JSON.stringify(value))
  } catch {}
}

export const defaults = Object.freeze({ name: '', board: 'blank', ui: null, hints: true, calm: false })

export const clean = raw => {
  const v = raw && typeof raw === 'object' ? raw : {}
  const name = typeof v.name === 'string' ? v.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24) : ''
  return {
    name,
    board: v.board === 'image' ? 'image' : 'blank',
    ui: ['miro', 'strat'].includes(v.ui) ? v.ui : null,
    hints: v.hints !== false,
    calm: v.calm === true
  }
}

export const owner = () => idOf(read('owner'))
export const own = id => {
  id = idOf(id)
  if (id) write('owner', id)
  return id
}
export const scoped = key => {
  const id = owner()
  return id ? `u:${id}:${key}` : key
}

export const stored = (id = owner()) => idOf(id) && read('prefs:' + id) ? clean(read('prefs:' + id)) : null
export const current = () => stored() || { ...defaults }
export const keep = (id, value) => {
  if (!idOf(id)) return null
  const made = clean(value)
  write('prefs:' + id, made)
  apply(made)
  return made
}

export const apply = (p = current()) => {
  const html = document.documentElement
  if (p.calm) html.dataset.motion = 'reduce'
  else delete html.dataset.motion
  if (p.hints) delete html.dataset.hints
  else html.dataset.hints = 'off'
}

export const toServer = p => {
  const { name, board, ui, hints, calm } = clean(p)
  return { name, board, ui, hints, calm }
}

const at = v => {
  const n = typeof v === 'string' && !/^\d+$/.test(v) ? Date.parse(v) : Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

export const profile = raw => {
  const u = raw?.user || raw || {}
  const s = raw?.session || {}
  const list = Array.isArray(raw?.sessions) ? raw.sessions : null
  const id = idOf(u.id)
  if (!id) return null
  return {
    id,
    username: String(u.username || '').slice(0, 40),
    display: String(u.global_name || u.globalName || u.username || '').slice(0, 40),
    avatar: typeof u.avatar === 'string' && /^(a_)?[a-f0-9]{32}$/.test(u.avatar) ? u.avatar : null,
    joined: at(u.joined ?? u.first),
    last: at(u.last ?? u.lastLogin ?? u.lastSignIn),
    previous: at(u.previous ?? u.previousLogin ?? u.previousSignIn),
    prefs: raw?.prefs || u.prefs ? clean(raw?.prefs || u.prefs) : null,
    session: {
      device: typeof s.device === 'string' ? s.device.slice(0, 60) : '',
      started: at(s.started ?? s.created ?? s.at),
      expires: at(s.expires ?? s.until)
    },
    count: Number.isInteger(raw?.count) ? raw.count : Number.isInteger(raw?.sessions) ? raw.sessions : list ? list.length : null,
    csrf: typeof raw?.csrf === 'string' ? raw.csrf : ''
  }
}

let loading
export const account = (fresh = false) => {
  if (fresh) loading = null
  return loading ??= fetch('/api/account', { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } })
    .then(r => r.ok ? r.json() : null)
    .then(raw => {
      const me = profile(raw)
      if (!me) return null
      const before = owner()
      own(me.id)
      if (me.prefs && !stored(me.id)) keep(me.id, me.prefs)
      else apply()
      write('me:' + me.id, { id: me.id, username: me.username, display: me.display, avatar: me.avatar })
      if (before !== me.id) dispatchEvent(new CustomEvent('phaseline:owner', { detail: me.id }))
      return me
    })
    .catch(() => {
      loading = null
      return null
    })
}

export const cached = () => {
  const id = owner()
  const me = id && read('me:' + id)
  return me && idOf(me.id) === id ? me : null
}

export const send = async (action, body = {}) => {
  const me = await account()
  const r = await fetch('/api/account', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'content-type': 'application/json', 'x-csrf-token': me?.csrf || '' },
    body: JSON.stringify({ action, ...body })
  })
  if (!r.ok) throw Object.assign(Error('account'), { status: r.status })
  return r.status === 204 ? null : r.json().catch(() => null)
}

export const forget = id => {
  if (!idOf(id)) return
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(`${root}u:${id}:`)) localStorage.removeItem(key)
  } catch {}
  write('prefs:' + id, null)
  write('me:' + id, null)
  if (owner() === id) write('owner', null)
}

apply()
