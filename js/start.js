import { prefs } from './store.js'
import { account, stored } from './prefs.js'
import { body } from './render.js'
import { editorShell } from './shell.js'
import { tools, button } from './panels.js'
import { barPanel, sharePanel, phasePanel, tabsPanel, zoomPanel } from './views.js'

const phases = ['Phase 1', 'Phase 2', 'Phase 3'].map(name => ({ name }))

const map = phase => {
  const draw = (type, pts, style) => body({ type, color:'#fff', w:2, ...style }, pts, { grow:1 })
  const unit = (x, y, aff = 'friend') => draw('sym', [[x,y]], { size:.76, aff, ech:'company', unit:'inf' })
  return `<svg viewBox="0 0 1000 600" class="terrain">
    <image href="assets/map.jpg" width="1000" height="600" preserveAspectRatio="xMidYMid slice"/>
    ${draw('line',[[300,24],[335,300],[275,570]])}
    ${unit(190 + phase*72,202)}${unit(415,470)}${unit(710,145,'hostile')}${unit(670,375,'hostile')}
    ${draw('ellipse',[[434,195],[610,371]],{fill:0})}
    ${draw('arrow',[[100,460],[262,346],[434,306]],{head:32,w:7,color:'var(--accent)'})}
    <g class="dot" stroke-width="3"><circle cx="100" cy="460" r="7"/><circle cx="434" cy="306" r="7"/></g>
  </svg>`
}

const preview = (node, mode) => {
  const strat = mode === 'strat'
  const state = { strat, title:'Board preview', images:[{id:'map',label:'Map'}], past:1 }
  node.innerHTML = editorShell({ chat:'', presenter:'' })
  const fill = (selector, html) => { node.querySelector(selector).innerHTML = html }
  fill('.stage', `<div class="board">${map(1)}</div>`)
  fill('.bar',barPanel(state))
  fill('.share',sharePanel(state))
  fill('.tools',tools.filter(([id]) => id !== 'crop').map(([id,name]) => button('tool:'+id,name,id,{on:id === 'select'})).join(''))
  fill('.zoom',zoomPanel())
  node.querySelector('.pct').textContent = strat ? '125%' : '85%'
  fill('.tabs',tabsPanel(['phases','order','chat','image','layers'],'phases',0))
  fill('.phases',phasePanel(phases,{}))
  node.querySelectorAll('.slide')[1].classList.add('on')
  if (strat) node.querySelectorAll('.slide canvas').forEach((c,n) => { c.outerHTML = map(n) })
}

export const start = async (root, next) => {
  const me = await account()
  const saved = me && stored(me.id)?.ui
  if (saved) {
    prefs.ui = saved
    return void setTimeout(next)
  }
  root.innerHTML = `<main class="start"><h1>What do you primarily use?</h1><div class="choices">
    ${['miro','strat'].map(mode => `<div class="choice"><div class="shot" inert aria-hidden="true"><div class="editor ${mode}"></div></div><button type="button" data-ui="${mode}">${mode === 'miro' ? 'Miro' : 'StratSketch'}</button></div>`).join('')}
  </div></main>`
  for (const b of root.querySelectorAll('[data-ui]')) preview(b.parentNode.querySelector('.editor'), b.dataset.ui)
  root.onclick = e => {
    const b = e.target.closest('[data-ui]')
    if (!b) return
    prefs.ui = b.dataset.ui
    next()
  }
}
