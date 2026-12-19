import { account, cached, current, keep, send, forget, stored } from './prefs.js'
import { prefs } from './store.js'
import { esc } from './render.js'

const lines = {
  gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  out: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
  user: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21a8 7 0 0116 0',
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 016 0v3',
  close: 'M6 6l12 12M18 6L6 18',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  check: 'M5 12l5 5 9-10'
}
const line = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${lines[name]}"/></svg>`

for (const href of ['/css/account.css', '/css/account-theme.css']) {
  if (document.querySelector(`link[href="${href}"]`)) continue
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href }))
}

let me = cached()

const fallback = id => {
  let n = 0
  try { n = id ? Number((BigInt(id) >> 22n) % 6n) : 0 } catch {}
  return `https://cdn.discordapp.com/embed/avatars/${n}.png`
}
const picture = (who, size = 64) => who?.avatar
  ? `https://cdn.discordapp.com/avatars/${who.id}/${who.avatar}.${who.avatar.startsWith('a_') ? 'gif' : 'png'}?size=${size}`
  : fallback(who?.id)
const face = (who, size, px) => `<img class="account-face" src="${esc(picture(who, size))}" data-fallback="${esc(fallback(who?.id))}" alt="" width="${px}" height="${px}" referrerpolicy="no-referrer" decoding="async">`
const named = who => who?.display || who?.username || 'Discord user'

export const avatar = () => `<button type="button" class="account-trigger" data-account aria-haspopup="menu" aria-expanded="false" aria-controls="account-menu" aria-label="Account" title="Account">${face(me, 64, 32)}</button>`

document.addEventListener('error', e => {
  const img = e.target
  if (!(img instanceof HTMLImageElement) || !img.classList.contains('account-face')) return
  if (img.src !== img.dataset.fallback) img.src = img.dataset.fallback
  else img.classList.add('broken')
}, true)

const paint = () => {
  for (const img of document.querySelectorAll('.account-face')) {
    const size = img.width > 40 ? 160 : 64
    img.classList.remove('broken')
    img.dataset.fallback = fallback(me?.id)
    img.src = picture(me, size)
  }
  for (const n of document.querySelectorAll('[data-who=name]')) n.textContent = named(me)
  for (const n of document.querySelectorAll('[data-who=user]')) n.textContent = me?.username ? '@' + me.username : ''
}

const load = (fresh = false) => account(fresh).then(found => {
  if (found) me = found
  paint()
  return found
})
load()

const day = n => n ? new Date(n).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' }) : 'Unavailable'
const when = n => n ? new Date(n).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Unavailable'

const device = () => {
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  const os = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Unknown OS'
  return `${browser} on ${os}`
}

const leaveTo = () => location.replace('/login')

const signOut = async (action = 'logout') => {
  try {
    await send(action)
  } catch (e) {
    if (e.status !== 401) throw e
  }
  leaveTo()
}

let menu
let opener

const rows = () => [...menu.querySelectorAll('[role=menuitem]')]

const shut = (focus = true) => {
  if (!menu || menu.inert) return
  menu.inert = true
  document.removeEventListener('pointerdown', outside, true)
  removeEventListener('hashchange', quiet)
  removeEventListener('resize', quiet)
  for (const t of document.querySelectorAll('.account-trigger')) t.setAttribute('aria-expanded', 'false')
  const back = opener?.isConnected ? opener : document.querySelector('.account-trigger')
  if (focus) back?.focus({ preventScroll: true })
}
const quiet = () => shut(false)
const outside = e => {
  if (!menu.contains(e.target) && !e.target.closest?.('.account-trigger')) shut(false)
}

const build = () => {
  menu = document.createElement('div')
  menu.id = 'account-menu'
  menu.className = 'account-menu'
  menu.setAttribute('role', 'menu')
  menu.setAttribute('aria-label', 'Account')
  menu.inert = true
  menu.innerHTML = `<div class="account-who" role="none">${face(me, 64, 36)}<div><strong data-who="name">${esc(named(me))}</strong><span data-who="user">${me?.username ? '@' + esc(me.username) : ''}</span></div></div>
    <hr>
    <button type="button" role="menuitem" tabindex="-1" data-go="settings">${line('gear')}<span>Account Settings</span></button>
    <a role="menuitem" tabindex="-1" href="/privacy">${line('shield')}<span>Privacy Policy</span></a>
    <a role="menuitem" tabindex="-1" href="/terms">${line('file')}<span>Terms of Service</span></a>
    <hr>
    <button type="button" role="menuitem" tabindex="-1" data-go="out">${line('out')}<span>Sign Out</span></button>`
  menu.addEventListener('click', async e => {
    const go = e.target.closest('[data-go]')?.dataset.go
    if (!go) return
    shut(go !== 'settings')
    if (go === 'settings') settings()
    if (go === 'out') signOut().catch(() => leaveTo())
  })
  menu.addEventListener('keydown', e => {
    const list = rows()
    const at = list.indexOf(document.activeElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[e.key]
    if (e.key === 'Escape') shut()
    else if (e.key === 'Tab') shut(false)
    else if (to != null) list.at(to % list.length).focus()
    else return
    if (e.key !== 'Tab') e.preventDefault()
    e.stopPropagation()
  })
  document.body.append(menu)
}

const place = trigger => {
  const r = trigger.getBoundingClientRect()
  const width = menu.offsetWidth
  menu.style.top = `${Math.round(r.bottom + 8)}px`
  menu.style.left = `${Math.round(Math.max(8, Math.min(r.right - width, innerWidth - width - 8)))}px`
}

const show = (trigger, index = 0) => {
  if (!menu) build()
  opener = trigger
  place(trigger)
  paint()
  menu.inert = false
  trigger.setAttribute('aria-expanded', 'true')
  rows().at(index).focus({ preventScroll: true })
  document.addEventListener('pointerdown', outside, true)
  addEventListener('hashchange', quiet)
  addEventListener('resize', quiet)
}

document.addEventListener('click', e => {
  const trigger = e.target.closest?.('.account-trigger')
  if (!trigger) return
  e.stopPropagation()
  if (menu && !menu.inert) return shut()
  show(trigger, 0)
}, true)

document.addEventListener('keydown', e => {
  const trigger = e.target.closest?.('.account-trigger')
  if (!trigger || !['ArrowDown', 'ArrowUp'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  show(trigger, e.key === 'ArrowDown' ? 0 : -1)
}, true)

const sections = [['profile', 'Profile', 'user'], ['prefs', 'Preferences', 'sliders'], ['security', 'Security', 'lock']]

const choice = (name, value, options) => `<div class="account-choice" role="radiogroup" aria-label="${options.label}">${options.list.map(([v, text]) => `<label><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''}><span>${text}</span></label>`).join('')}</div>`
const toggle = (name, label, on) => `<label class="account-switch"><span>${label}</span><input type="checkbox" role="switch" name="${name}" ${on ? 'checked' : ''}></label>`

const profilePane = who => `<h3 class="account-heading" id="account-h-profile">Profile</h3>
  <div class="account-id">${face(who, 160, 72)}<div><strong data-who="name">${esc(named(who))}</strong><span data-who="user">${who?.username ? '@' + esc(who.username) : ''}</span></div></div>
  <dl class="account-rows">
    <div><dt>Discord ID</dt><dd><span class="account-num">${esc(who?.id || 'Unavailable')}</span>${who?.id ? `<button type="button" class="account-icon" data-copy="${esc(who.id)}" aria-label="Copy Discord ID" title="Copy Discord ID">${line('copy', 16)}</button>` : ''}</dd></div>
    <div><dt>Joined</dt><dd class="account-num">${day(who?.joined)}</dd></div>
    <div><dt>Last sign-in</dt><dd class="account-num">${when(who?.last)}</dd></div>
    <div><dt>Previous sign-in</dt><dd class="account-num">${when(who?.previous)}</dd></div>
  </dl>`

const prefsPane = () => {
  const p = (me && stored(me.id)) || { ...current(), name: prefs.name, ui: prefs.ui }
  return `<h3 class="account-heading" id="account-h-prefs">Preferences</h3>
  <form class="account-form" novalidate>
    <label class="account-field"><span>Phaseline display name</span><input name="name" maxlength="24" autocomplete="nickname" value="${esc(p.name || '')}" placeholder="${esc(named(me))}"></label>
    <fieldset class="account-field"><legend>Starting board</legend>${choice('board', p.board, { label: 'Starting board', list: [['blank', 'Blank'], ['image', 'Image']] })}</fieldset>
    <fieldset class="account-field"><legend>Interface</legend>${choice('ui', p.ui || prefs.ui || 'miro', { label: 'Interface', list: [['miro', 'Miro'], ['strat', 'StratSketch']] })}</fieldset>
    <div class="account-toggles">${toggle('hints', 'Shortcut hints', p.hints)}${toggle('calm', 'Reduce motion', p.calm)}</div>
    <div class="account-actions"><p class="account-status" role="status"></p><button type="submit" class="account-save">Save changes</button></div>
  </form>`
}

const securityPane = who => {
  const s = who?.session || {}
  return `<h3 class="account-heading" id="account-h-security">Security</h3>
  <dl class="account-rows">
    <div><dt>This device</dt><dd>${esc(s.device || device())}</dd></div>
    <div><dt>Signed in</dt><dd class="account-num">${when(s.started)}</dd></div>
    <div><dt>Expires</dt><dd class="account-num">${when(s.expires)}</dd></div>
    <div><dt>Active sessions</dt><dd class="account-num">${who?.count ?? 'Unavailable'}</dd></div>
  </dl>
  <div class="account-danger">
    <button type="button" data-do="logout">${line('out', 16)}<span>Sign out</span></button>
    <button type="button" data-do="revoke">Sign out of all sessions</button>
    <button type="button" class="danger" data-do="delete">Delete account</button>
  </div>
  <p class="account-status" role="status"></p>`
}

let dialog

const pick = (name, focus) => {
  for (const tab of dialog.querySelectorAll('[role=tab]')) {
    const on = tab.dataset.tab === name
    tab.setAttribute('aria-selected', on)
    tab.tabIndex = on ? 0 : -1
    if (on && focus) tab.focus()
  }
  for (const pane of dialog.querySelectorAll('[role=tabpanel]')) pane.hidden = pane.dataset.pane !== name
  dialog.querySelector('.account-scroll').scrollTop = 0
}

const fill = () => {
  if (!dialog) return
  const open = dialog.querySelector('[role=tab][aria-selected=true]')?.dataset.tab || 'profile'
  const editing = dialog.querySelector('[data-pane=prefs] form')?.dataset.dirty === '1'
  dialog.querySelector('[data-pane=profile]').innerHTML = profilePane(me)
  if (!editing) dialog.querySelector('[data-pane=prefs]').innerHTML = prefsPane()
  dialog.querySelector('[data-pane=security]').innerHTML = securityPane(me)
  pick(open)
  enhance()
}

const enhance = () => import('./account-forms.js').then(m => m.enhance?.(dialog, { save, signOut })).catch(() => {})

const save = async form => {
  const data = new FormData(form)
  const next = { name: data.get('name'), board: data.get('board'), ui: data.get('ui'), hints: data.has('hints'), calm: data.has('calm') }
  const status = form.querySelector('.account-status')
  const button = form.querySelector('.account-save')
  button.disabled = true
  status.textContent = 'Saving'
  try {
    const who = me || await load(true)
    if (!who) throw Error('account')
    await send('prefs', { prefs: next })
    const made = keep(who.id, next)
    prefs.name = made.name
    if (made.ui) prefs.ui = made.ui
    delete form.dataset.dirty
    status.textContent = 'Saved'
    dispatchEvent(new CustomEvent('phaseline:prefs', { detail: made }))
  } catch {
    status.textContent = 'Could not save. Try again'
  } finally {
    button.disabled = false
  }
}

const act = async (kind, button) => {
  const status = dialog.querySelector('[data-pane=security] .account-status')
  if (kind === 'delete') {
    const { confirmDialog } = await import('./dialogs.js')
    if (!await confirmDialog('Delete your Phaseline account?', 'Delete account')) return
  }
  button.disabled = true
  status.textContent = ''
  try {
    if (kind === 'delete') {
      await send('delete')
      forget(me?.id)
      leaveTo()
    } else await signOut(kind)
  } catch {
    button.disabled = false
    status.textContent = kind === 'delete' ? 'Could not delete your account. Try again' : 'Could not sign out. Try again'
  }
}

const make = () => {
  dialog = document.createElement('dialog')
  dialog.className = 'account-dialog'
  dialog.setAttribute('aria-labelledby', 'account-title')
  dialog.innerHTML = `<div class="account-shell">
    <nav class="account-nav"><h2 id="account-title">Account Settings</h2>
      <div role="tablist" aria-label="Account Settings" aria-orientation="vertical">${sections.map(([key, name, pic]) => `<button type="button" role="tab" id="account-tab-${key}" data-tab="${key}" aria-controls="account-pane-${key}" aria-selected="false" tabindex="-1">${line(pic)}<span>${name}</span></button>`).join('')}</div>
    </nav>
    <div class="account-body">
      <button type="button" class="account-icon account-close" aria-label="Close" title="Close">${line('close')}</button>
      <div class="account-scroll">${sections.map(([key]) => `<section role="tabpanel" id="account-pane-${key}" data-pane="${key}" aria-labelledby="account-tab-${key}" tabindex="0" hidden></section>`).join('')}</div>
    </div>
  </div>`
  const list = dialog.querySelector('[role=tablist]')
  const narrow = matchMedia('(max-width: 640px)')
  const orient = () => list.setAttribute('aria-orientation', narrow.matches ? 'horizontal' : 'vertical')
  orient()
  narrow.addEventListener('change', orient)
  list.addEventListener('keydown', e => {
    const tabs = [...list.querySelectorAll('[role=tab]')]
    const at = tabs.indexOf(document.activeElement)
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : step != null ? (at + step + tabs.length) % tabs.length : null
    if (to == null) return
    e.preventDefault()
    pick(tabs[to].dataset.tab, true)
  })
  dialog.addEventListener('click', e => {
    if (e.target === dialog) return dialog.close()
    const tab = e.target.closest('[role=tab]')
    if (tab) return pick(tab.dataset.tab, true)
    if (e.target.closest('.account-close')) return dialog.close()
    const copy = e.target.closest('[data-copy]')
    if (copy) return navigator.clipboard?.writeText(copy.dataset.copy).then(() => {
      copy.innerHTML = line('check', 16)
      copy.setAttribute('aria-label', 'Copied')
      setTimeout(() => {
        copy.innerHTML = line('copy', 16)
        copy.setAttribute('aria-label', 'Copy Discord ID')
      }, 1400)
    }).catch(() => {})
    const todo = e.target.closest('[data-do]')
    if (todo) act(todo.dataset.do, todo)
  })
  dialog.addEventListener('input', e => {
    const form = e.target.closest('form')
    if (form) {
      form.dataset.dirty = '1'
      form.querySelector('.account-status').textContent = ''
    }
  })
  dialog.addEventListener('submit', e => {
    e.preventDefault()
    save(e.target)
  })
  dialog.addEventListener('close', () => {
    const back = opener?.isConnected ? opener : document.querySelector('.account-trigger')
    back?.focus({ preventScroll: true })
    dialog.remove()
    dialog = null
  })
  document.body.append(dialog)
}

export const settings = (section = 'profile') => {
  if (!dialog) make()
  fill()
  pick(section)
  if (!dialog.open) dialog.showModal()
  dialog.querySelector(`[data-tab=${section}]`).focus()
  load(true).then(fill)
}
