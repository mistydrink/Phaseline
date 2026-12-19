import { prefs, boards, fresh, unpack, uid } from './store.js'
import { avatar } from './account.js'
import { icon } from './icons.js'
import { esc } from './render.js'
import { thumb } from './export.js'
import { confirmDialog, noticeDialog } from './dialogs.js'
import { importImage } from './imageimport.js'

const sources = `<div class="sources">
  <button type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="import-menu">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M3 14v6h18v-6"/></svg>
    Import ${icon('down', 14)}
  </button>
  <div id="import-menu" role="menu" aria-label="Import" inert>
    <button role="menuitem" tabindex="-1" data-source="miro">${icon('board', 18)}Miro board<small>API, editable</small></button>
    <button role="menuitem" tabindex="-1" data-source="image">${icon('image', 18)}Miro or StratSketch image<small>JPG/PNG</small></button>
    <button role="menuitem" tabindex="-1" data-source="strat">${icon('image', 18)}StratSketch image<small>JPG</small></button>
  </div>
</div>`

const bindSources = root => {
  const group = root.querySelector('.sources')
  const trigger = group.querySelector('button')
  const menu = group.querySelector('[role=menu]')
  const rows = [...menu.children]
  const outside = e => {
    if (!group.contains(e.target)) close()
  }
  const close = () => {
    document.removeEventListener('click', outside, true)
    window.removeEventListener('hashchange', close)
    trigger.setAttribute('aria-expanded', 'false')
    menu.inert = true
    trigger.focus({ preventScroll: true })
  }
  const open = index => {
    trigger.setAttribute('aria-expanded', 'true')
    menu.inert = false
    rows.at(index).focus()
    document.addEventListener('click', outside, true)
    window.addEventListener('hashchange', close)
  }
  trigger.onclick = () => menu.inert ? open(0) : close()
  group.onkeydown = e => {
    if (e.key === 'Escape' && !menu.inert) return close()
    if (e.key === 'Tab' && !menu.inert) return close()
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const down = e.key === 'ArrowDown'
    if (e.key === 'Home' || e.key === 'End') return open(e.key === 'Home' ? 0 : -1)
    if (menu.inert) return open(down ? 0 : -1)
    open((rows.indexOf(e.target) + (down ? 1 : -1) + rows.length) % rows.length)
  }
  menu.onclick = async e => {
    const source = e.target.closest('button')?.dataset.source
    if (!source) return
    close()
    if (source !== 'miro') return importImage(source)
    let dialogs
    try {
      dialogs = await import('./importdialogs.js')
    } catch {
      return importImage('image')
    }
    dialogs.miroDialog({ onImage: importImage })
  }
}

export const home = async root => {
  let only = false
  let find = ''
  let list = await boards.listed()
  const shown = () => list.filter(b => (!only || b.star) && b.title.toLowerCase().includes(find))
  const cards = () => shown().map((b, n) => `<article class="card" style="--n:${n}">
      <a href="#/b/${b.id}"><canvas width="480" height="300" data-thumb="${b.id}"></canvas><strong>${esc(b.title)}</strong></a>
      <time>${new Date(b.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}${b.live ? '<em>Live</em>' : ''}</time>
      <button type="button" data-star="${b.id}" class="plain star${b.star ? ' on' : ''}" aria-label="Star ${esc(b.title)}" aria-pressed="${b.star}">${icon('star', 18)}</button>
      <button type="button" data-twin="${b.id}" class="plain" aria-label="Duplicate ${esc(b.title)}">${icon('copy', 18)}</button>
      <button type="button" data-drop="${b.id}" class="plain" aria-label="Delete ${esc(b.title)}">${icon('trash', 18)}</button>
    </article>`).join('') || `<p class="none">${find ? 'No matching boards' : only ? 'No starred boards' : 'No boards'}</p>`
  root.innerHTML = `<div class="home">
    <header><a class="brand" href="#/boards">${icon('logo',28)}Phaseline</a>
      <a class="learn-link" href="#/tutorial">Tutorial</a>\n      <label class="search">${icon('search', 18)}<input type="search" aria-label="Search boards" placeholder="Search"></label>
      <div class="segment ui"><button type="button" data-ui="miro" class="${prefs.ui === 'miro' ? 'on' : ''}">Miro</button><button type="button" data-ui="strat" class="${prefs.ui === 'strat' ? 'on' : ''}">StratSketch</button></div>${avatar()}</header>
    <main><div class="top"><h1>Boards</h1><div class="segment"><button type="button" data-only="0" class="on">All</button><button type="button" data-only="1">Starred</button></div>
      <button type="button" class="openfile" data-open>Open file</button>
      ${sources}
      <button type="button" class="primary" data-new>${icon('plus', 18)}<span>New board</span></button></div><div class="cards" aria-live="polite"></div></main><input type="file" accept=".phaseline,application/json" hidden></div>`
  bindSources(root)
  const draw = async fresh => {
    if (fresh) list = await boards.listed()
    const box = root.querySelector('.cards')
    if (!box) return
    box.innerHTML = cards()
    for (const c of box.querySelectorAll('canvas')) thumb(c, list.find(b => b.id === c.dataset.thumb), 0)
  }
  root.querySelector('[type=file]').onchange = async e => {
    if (!e.target.files.length) return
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
      const { board, path } = fresh()
      await boards.save(board)
      location.hash = path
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
  if (location.hash.startsWith('#/miro/')) {
    const result = location.hash.split('/')[2]
    history.replaceState(null, '', '#/boards')
    const { miroDialog } = await import('./importdialogs.js')
    if (root.querySelector('.home .cards')) miroDialog({ onImage: importImage, result })
  }
}
