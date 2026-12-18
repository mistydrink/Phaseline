import * as db from './db.js'
import { icon } from './icons.js'
import { esc } from './render.js'
import { prefs } from './store.js'
import { thumb, exportBoard } from './export.js'
import { share, unshare } from './live.js'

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

const stamp = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export const historyDialog = async (doc, phase, focus) => {
  await doc.snaps
  const list = await db.versions.list(doc.board.id)
  const d = open('Version history', `<div class="history" aria-label="Versions"><canvas width="1120" height="700"></canvas><div class="side"><ol></ol><button type="button" class="primary" disabled>Restore version</button></div></div>`, 'big')
  const now = JSON.stringify(doc.state())
  let state = null
  const show = async n => {
    const row = list[n]
    state = row ? JSON.parse((await db.versions.get(row.key)).data) : JSON.parse(now)
    for (const b of d.querySelectorAll('ol button')) b.classList.toggle('on', Number(b.dataset.n) === n)
    d.querySelector('.primary').disabled = doc.locked || JSON.stringify(state) === now
    thumb(d.querySelector('canvas'), { ...state, files: doc.board.files }, Math.min(phase, state.phases.length - 1), { focus: state.items.some(i => i.id === focus) ? focus : null, level: 1280 })
  }
  d.querySelector('ol').innerHTML = (list.length ? list : [{ label: 'Opened', by: 'You', t: Date.now() }]).map((x, n) => `<li><button type="button" data-n="${n}"><span><b>${esc(x.label)}</b><small>${esc(x.by || 'You')}</small></span><time>${stamp(x.t)}</time></button></li>`).join('')
  d.querySelector('ol').onclick = e => {
    const b = e.target.closest('[data-n]')
    if (b) show(Number(b.dataset.n))
  }
  d.querySelector('.primary').onclick = () => {
    doc.restore(state)
    d.leave()
  }
  show(0)
}

export const exportDialog = (doc, phase, focus, sight) => {
  const board = { ...doc.board, items: doc.items }
  const d = open('Export', `<form class="export">
    <div class="segment"><label><input type="radio" name="type" value="png" checked><span>PNG</span></label><label><input type="radio" name="type" value="pdf"><span>PDF</span></label><label><input type="radio" name="type" value="file"><span>Phaseline</span></label></div>
    <div class="sheets">${board.phases.map((p, n) => `<label class="sheet"><input type="checkbox" name="phase" value="${n}" ${n === phase ? 'checked' : ''}><canvas width="320" height="200"></canvas><span>${esc(p.name)}</span></label>`).join('')}</div>
    <label class="check withorder"><input type="checkbox" name="order" checked><span>Operation order</span></label>
    <button class="primary">Export</button></form>`)
  d.querySelectorAll('canvas').forEach((c, n) => thumb(c, board, n, { focus }))
  const form = d.querySelector('form')
  const sync = () => {
    const f = new FormData(form)
    form.querySelector('.withorder').hidden = f.get('type') !== 'pdf'
    form.querySelector('.sheets').hidden = f.get('type') === 'file'
    form.querySelector('.primary').disabled = f.get('type') !== 'file' && !f.getAll('phase').length
  }
  form.onchange = e => {
    if (e.target.name === 'type') for (const c of form.querySelectorAll('[name=phase]')) c.checked = e.target.value !== 'png' || Number(c.value) === phase
    sync()
  }
  form.onsubmit = async e => {
    e.preventDefault()
    const f = new FormData(form)
    const go = form.querySelector('.primary')
    go.disabled = true
    go.textContent = 'Exporting'
    try {
      await exportBoard(board, { type: f.get('type'), phases: f.getAll('phase').map(Number), order: f.has('order'), focus, sight })
      d.leave()
    } catch {
      go.disabled = false
      go.textContent = 'Export failed. Try again'
    }
  }
  sync()
}

const reasons = { offline: 'Sharing is offline right now', full: 'Live storage is full', large: 'This board is too big to share', slow: 'Too many boards shared. Try again in an hour' }

export const shareDialog = (session, changed) => {
  const { doc } = session
  const d = open('Share', '')
  const draw = () => {
    const live = doc.board.live
    const link = key => `${location.origin}/#/join/${live.id}${key ? `/${key}` : ''}`
    const row = (name, url) => `<div class="url"><label><span>${name}</span><input readonly value="${url}"></label><button type="button" data-copy="${url}" aria-label="Copy ${name}">Copy</button></div>`
    d.querySelector('.inner').innerHTML = `<label class="field name"><span>Your name</span><input maxlength="24" value="${esc(prefs.name)}" autocomplete="nickname"></label>${live
      ? `${live.key ? row('Edit link', link(live.key)) : ''}${row('View link', link())}<ul class="crowd"></ul>${live.owner ? '<button type="button" class="wide stop">Stop sharing</button>' : ''}`
      : '<button type="button" class="primary wide go">Go live</button>'}<p class="problem" role="alert"></p>`
    people()
  }
  const people = () => {
    const box = d.querySelector('.crowd')
    if (box) box.innerHTML = (session.live?.people || []).map(p => `<li><i style="--c:${p.color}"></i><span>${esc(p.name)}</span><small>${p.edit ? 'Edit' : 'View'}</small></li>`).join('')
  }
  d.update = people
  d.addEventListener('change', e => {
    if (!e.target.closest('.name')) return
    prefs.name = e.target.value.trim()
    if (session.live) changed()
  })
  d.addEventListener('click', async e => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.copy) {
      await navigator.clipboard.writeText(b.dataset.copy).catch(() => b.previousElementSibling.querySelector('input').select())
      b.textContent = 'Copied'
      setTimeout(() => { b.textContent = 'Copy' }, 1400)
    }
    if (b.classList.contains('go')) {
      const name = d.querySelector('.name input')
      if (!name.value.trim()) return name.focus()
      prefs.name = name.value.trim()
      b.disabled = true
      b.textContent = 'Going live'
      try {
        doc.board.live = await share(doc)
        await doc.flush()
        changed()
        draw()
      } catch (error) {
        b.disabled = false
        b.textContent = 'Go live'
        d.querySelector('.problem').textContent = reasons[error.message] || reasons.offline
      }
    }
    if (b.classList.contains('stop')) {
      b.disabled = true
      if (await unshare(doc.board.live).catch(() => false)) {
        doc.board.live = undefined
        await doc.flush()
        changed()
        draw()
      } else {
        b.disabled = false
        d.querySelector('.problem').textContent = reasons.offline
      }
    }
  })
  draw()
  return d
}

export const nameDialog = () => new Promise(done => {
  const d = open('Your name', `<form class="row"><input name="name" aria-label="Your name" maxlength="24" required autocomplete="nickname"><button class="primary">Join</button></form>`, 'small')
  d.querySelector('form').onsubmit = e => {
    e.preventDefault()
    prefs.name = e.target.name.value.trim()
    d.leave()
  }
  d.addEventListener('close', () => done(prefs.name || 'Guest'))
  d.querySelector('form input').focus()
})

export const noticeDialog = title => open(title, '', 'small')

export const confirmDialog = (title, action) => new Promise(done => {
  const d = open(title, `<div class="row end"><button type="button" class="no">Cancel</button><button type="button" class="danger">${action}</button></div>`, 'small')
  let yes = false
  d.querySelector('.no').onclick = d.leave
  d.querySelector('.danger').onclick = () => {
    yes = true
    d.leave()
  }
  d.addEventListener('close', () => done(yes))
})
