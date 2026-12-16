import { icon } from './icons.js'
import { esc } from './render.js'
import { prefs } from './store.js'
import { still, asset, exportBoard } from './export.js'

const open = (title, body, cls = '') => {
  const d = document.createElement('dialog')
  d.className = `dialog ${cls} ${prefs.ui || 'strat'}`
  d.setAttribute('aria-label', title)
  d.innerHTML = `<header><h2>${title}</h2><button type="button" class="close" aria-label="Close">${icon('close')}</button></header>${body}`
  document.body.append(d)
  d.querySelector('.close').onclick = () => d.close()
  d.addEventListener('click', e => e.target === d && d.close())
  d.addEventListener('close', () => d.remove())
  d.showModal()
  return d
}

const stamp = t => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export const historyDialog = (doc, phase) => {
  if (!doc.versions.length) doc.versions.push({ t: Date.now(), label: 'Opened', data: doc.now })
  const d = open('Version history', `<div class="history"><div class="preview"></div><div class="side"><ol></ol><button type="button" class="primary">Restore</button></div></div>`, 'big')
  let at = 0
  const draw = () => {
    const v = doc.versions[at]
    const b = JSON.parse(v.data)
    d.querySelector('.preview').innerHTML = still(b, Math.min(phase, b.phases.length - 1), { asset: asset(b) })
    d.querySelector('ol').innerHTML = doc.versions.map((x, n) => `<li><button type="button" data-n="${n}" class="${n === at ? 'on' : ''}" aria-pressed="${n === at}"><span>${esc(x.label)}</span><time>${stamp(x.t)}</time></button></li>`).join('')
    d.querySelector('.primary').disabled = v.data === doc.now
  }
  d.querySelector('ol').onclick = e => {
    const b = e.target.closest('[data-n]')
    if (!b) return
    const top = d.querySelector('ol').scrollTop
    at = Number(b.dataset.n)
    draw()
    d.querySelector('ol').scrollTop = top
  }
  d.querySelector('.primary').onclick = () => {
    doc.restore(doc.versions[at])
    d.close()
  }
  draw()
}

export const exportDialog = (board, phase, ctx) => {
  const d = open('Export', `<form class="export">
    <div class="segment"><label><input type="radio" name="type" value="png" checked><span>PNG</span></label><label><input type="radio" name="type" value="pdf"><span>PDF</span></label><label><input type="radio" name="type" value="file"><span>Board file</span></label></div>
    <div class="sheets">${board.phases.map((p, n) => `<label class="sheet"><input type="checkbox" name="phase" value="${n}" ${n === phase ? 'checked' : ''}><span class="thumb">${still(board, n, { asset: asset(board) })}</span><span>${esc(p.name)}</span></label>`).join('')}</div>
    <label class="check withorder"><input type="checkbox" name="order" checked><span>Operation order</span></label>
    <button class="primary">Export</button></form>`)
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
      await exportBoard(board, { type: f.get('type'), phases: f.getAll('phase').map(Number), order: f.has('order') }, ctx)
      d.close()
    } catch {
      go.disabled = false
      go.textContent = 'Export failed. Try again'
    }
  }
  sync()
}

export const accessDialog = () => {
  const d = open('Access', `<button type="button" class="discord" disabled>Continue with Discord</button><div class="roles"></div><form class="addrole"><input name="role" aria-label="Role name" placeholder="Role name" required maxlength="60"><button class="primary">Add role</button></form>`)
  const draw = () => {
    d.querySelector('.roles').innerHTML = prefs.roles.map((r, n) => `<div class="role"><span>${esc(r.name)}</span><div class="segment"><button type="button" data-n="${n}" data-edit="0" class="${r.edit ? '' : 'on'}" aria-pressed="${!r.edit}">View</button><button type="button" data-n="${n}" data-edit="1" class="${r.edit ? 'on' : ''}" aria-pressed="${r.edit}">Edit</button></div><button type="button" class="plain" data-drop="${n}" aria-label="Remove ${esc(r.name)}">${icon('close', 16)}</button></div>`).join('')
  }
  d.querySelector('.roles').onclick = e => {
    const b = e.target.closest('button')
    if (!b) return
    const roles = prefs.roles
    if (b.dataset.drop) roles.splice(Number(b.dataset.drop), 1)
    else roles[Number(b.dataset.n)].edit = b.dataset.edit === '1'
    prefs.roles = roles
    draw()
  }
  d.querySelector('.addrole').onsubmit = e => {
    e.preventDefault()
    prefs.roles = [...prefs.roles, { name: e.target.role.value.trim(), edit: false }]
    e.target.reset()
    draw()
  }
  draw()
}

export const noticeDialog = title => open(title, '', 'small')

export const confirmDialog = (title, action) => new Promise(done => {
  const d = open(title, `<div class="row end"><button type="button" class="no">Cancel</button><button type="button" class="danger">${action}</button></div>`, 'small')
  let yes = false
  d.querySelector('.no').onclick = () => d.close()
  d.querySelector('.danger').onclick = () => {
    yes = true
    d.close()
  }
  d.addEventListener('close', () => done(yes))
})
