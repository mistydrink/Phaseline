import { prefs, boards, blank, cleanBoard, uid } from './store.js'
import { icon } from './icons.js'
import { esc } from './render.js'
import { still, asset } from './export.js'
import { accessDialog, confirmDialog, noticeDialog } from './dialogs.js'

export const home = root => {
  let only = false
  let find = ''
  const list = () => boards.all().filter(b => (!only || b.star) && b.title.toLowerCase().includes(find))
  const cards = () => list().map(b => `<article class="card">
      <a href="#/b/${b.id}"><span class="thumb">${still(b, 0, { asset: asset(b) })}</span><strong>${esc(b.title)}</strong></a>
      <time>${new Date(b.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</time>
      <button type="button" data-star="${b.id}" class="plain star${b.star ? ' on' : ''}" aria-label="Star ${esc(b.title)}" aria-pressed="${b.star}">${icon('star', 18)}</button>
      <button type="button" data-twin="${b.id}" class="plain" aria-label="Duplicate ${esc(b.title)}">${icon('copy', 18)}</button>
      <button type="button" data-drop="${b.id}" class="plain" aria-label="Delete ${esc(b.title)}">${icon('trash', 18)}</button>
    </article>`).join('') || '<p class="none">No boards</p>'
  root.innerHTML = `<div class="home ${prefs.ui}">
    <header><a class="brand" href="#/boards"><img src="assets/icon.svg" alt="" width="28" height="28">Phaseline</a>
      <label class="search">${icon('search', 18)}<input type="search" aria-label="Search boards" placeholder="Search"></label>
      <div class="segment ui"><button type="button" data-ui="miro" class="${prefs.ui === 'miro' ? 'on' : ''}">Miro</button><button type="button" data-ui="strat" class="${prefs.ui === 'strat' ? 'on' : ''}">StratSketch</button></div>
      <button type="button" data-access>Access</button></header>
    <main><div class="top"><h1>Boards</h1><div class="segment"><button type="button" data-only="0" class="on">All</button><button type="button" data-only="1">Starred</button></div><button type="button" class="openfile" data-open>Open file</button><button type="button" class="primary" data-new>${icon('plus', 18)}<span>New board</span></button></div><div class="cards">${cards()}</div></main><input type="file" accept=".phaseline,application/json" hidden></div>`
  const draw = () => { root.querySelector('.cards').innerHTML = cards() }
  const keep = b => {
    if (boards.save(b)) return true
    boards.remove(b.id)
    noticeDialog('Storage is full')
    return false
  }
  root.querySelector('[type=file]').onchange = async e => {
    const file = e.target.files[0]
    let made = null
    try {
      made = cleanBoard(JSON.parse(await file.text()))
    } catch {}
    e.target.value = ''
    if (!made) return noticeDialog('That file is not a Phaseline board')
    if (keep(made)) location.hash = `#/b/${made.id}`
  }
  root.querySelector('input').oninput = e => {
    find = e.target.value.toLowerCase()
    draw()
  }
  root.onclick = async e => {
    const b = e.target.closest('button')
    if (!b) return
    const d = b.dataset
    if (d.ui) {
      prefs.ui = d.ui
      home(root)
    } else if ('access' in d) accessDialog()
    else if ('open' in d) root.querySelector('[type=file]').click()
    else if (d.twin) {
      const from = boards.get(d.twin)
      keep({ ...from, id: uid(), title: `${from.title} copy`.slice(0, 80), star: false, at: Date.now() })
      draw()
    } else if ('new' in d) {
      const made = blank()
      boards.save(made)
      location.hash = `#/b/${made.id}`
    } else if (d.only) {
      only = d.only === '1'
      for (const x of root.querySelectorAll('[data-only]')) x.classList.toggle('on', x === b)
      draw()
    } else if (d.star) {
      const x = boards.get(d.star)
      x.star = !x.star
      boards.save(x)
      draw()
    } else if (d.drop) {
      if (await confirmDialog(`Delete ${esc(boards.get(d.drop).title)}?`, 'Delete')) {
        boards.remove(d.drop)
        draw()
      }
    }
  }
}
