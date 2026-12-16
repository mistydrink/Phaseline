import { prefs, boards, blank, pack, unpack, uid } from './store.js'
import { icon } from './icons.js'
import { esc } from './render.js'
import { thumb } from './export.js'
import { confirmDialog, noticeDialog } from './dialogs.js'

export const home = async root => {
  let only = false
  let find = ''
  let list = await boards.all()
  const shown = () => list.filter(b => (!only || b.star) && b.title.toLowerCase().includes(find))
  const cards = () => shown().map((b, n) => `<article class="card" style="--n:${n}">
      <a href="#/b/${b.id}"><canvas width="480" height="300" data-thumb="${b.id}"></canvas><strong>${esc(b.title)}</strong></a>
      <time>${new Date(b.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}${b.live ? '<em>Live</em>' : ''}</time>
      <button type="button" data-star="${b.id}" class="plain star${b.star ? ' on' : ''}" aria-label="Star ${esc(b.title)}" aria-pressed="${b.star}">${icon('star', 18)}</button>
      <button type="button" data-twin="${b.id}" class="plain" aria-label="Duplicate ${esc(b.title)}">${icon('copy', 18)}</button>
      <button type="button" data-drop="${b.id}" class="plain" aria-label="Delete ${esc(b.title)}">${icon('trash', 18)}</button>
    </article>`).join('') || '<p class="none">No boards</p>'
  root.innerHTML = `<div class="home">
    <header><a class="brand" href="#/boards"><img src="assets/icon.svg" alt="" width="28" height="28">Phaseline</a>
      <label class="search">${icon('search', 18)}<input type="search" aria-label="Search boards" placeholder="Search"></label>
      <div class="segment ui"><button type="button" data-ui="miro" class="${prefs.ui === 'miro' ? 'on' : ''}">Miro</button><button type="button" data-ui="strat" class="${prefs.ui === 'strat' ? 'on' : ''}">StratSketch</button></div></header>
    <main><div class="top"><h1>Boards</h1><div class="segment"><button type="button" data-only="0" class="on">All</button><button type="button" data-only="1">Starred</button></div><button type="button" class="openfile" data-open>Open file</button><button type="button" class="primary" data-new>${icon('plus', 18)}<span>New board</span></button></div><div class="cards"></div></main><input type="file" accept=".phaseline,application/json" hidden></div>`
  const draw = async fresh => {
    if (fresh) list = await boards.all()
    const box = root.querySelector('.cards')
    if (!box) return
    box.innerHTML = cards()
    for (const c of box.querySelectorAll('canvas')) thumb(c, list.find(b => b.id === c.dataset.thumb), 0)
  }
  root.querySelector('[type=file]').onchange = async e => {
    const made = await e.target.files[0].text().then(JSON.parse).then(unpack).catch(() => null)
    if (!made) return noticeDialog('That file is not a Phaseline board')
    await boards.save(made)
    location.hash = `#/b/${made.id}`
  }
  root.querySelector('input').oninput = e => {
    find = e.target.value.toLowerCase()
    draw()
  }
  root.onclick = async e => {
    const b = e.target.closest('button')
    if (!b) return
    const d = b.dataset
    const of = id => list.find(x => x.id === id)
    if (d.ui) {
      prefs.ui = d.ui
      for (const x of root.querySelectorAll('[data-ui]')) x.classList.toggle('on', x === b)
    } else if ('open' in d) root.querySelector('[type=file]').click()
    else if (d.twin) {
      const { live, ...from } = of(d.twin)
      await boards.save({ ...structuredClone(from), id: uid(), title: `${from.title} copy`.slice(0, 80), star: false, at: Date.now() })
      draw(true)
    } else if ('new' in d) {
      const made = blank()
      await boards.save(made)
      location.hash = `#/b/${made.id}`
    } else if (d.only) {
      only = d.only === '1'
      for (const x of root.querySelectorAll('[data-only]')) x.classList.toggle('on', x === b)
      draw()
    } else if (d.star) {
      of(d.star).star = !of(d.star).star
      await boards.save(of(d.star))
      draw()
    } else if (d.drop && await confirmDialog(`Delete ${esc(of(d.drop).title)}?`, 'Delete')) {
      const card = b.closest('.card')
      card.classList.add('out')
      await boards.remove(d.drop)
      setTimeout(() => draw(true), 160)
    }
  }
  draw()
}
