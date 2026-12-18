import { icon } from './icons.js'
import { units, affiliations, echelons, symbolIcon } from './symbols.js'
import { esc } from './render.js'
import { nameOf } from './board.js'

import { button, colors, tactical, spans } from './panels.js'

const sketches = {
  pl: 'M4 20C18 6 28 30 42 16S62 10 68 18',
  axis: 'M4 26C18 24 28 20 42 17V9L66 18 46 34V27C32 29 20 32 6 34z',
  obj: 'M36 5c18 0 30 6 30 14S54 33 36 33 6 27 6 19 18 5 36 5z',
  bdy: 'M4 19H24M48 19H68M30 19h.01M36 19h.01M42 19h.01',
  aa: 'M36 5c18 0 30 6 30 14S54 33 36 33 6 27 6 19 18 5 36 5z'
}

const range = (name, key, value, min, max, step = 1, fmt = v => v) =>
  `<label class="range"><span>${name}</span><input type="range" data-live="${key}" min="${min}" max="${max}" step="${step}" value="${value}"><output>${fmt(value)}</output></label>`
const pick = (name, key, value, options) =>
  `<label class="field"><span>${name}</span><select data-live="${key}">${Object.entries(options).map(([k, v]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`
const check = (name, key, on) => `<label class="check"><input type="checkbox" data-live="${key}" ${on ? 'checked' : ''}><span>${name}</span></label>`
const segment = (act, value, options) => `<div class="segment">${Object.entries(options).map(([k, v]) => `<button type="button" data-act="${act}:${k}" class="${k === value ? 'on' : ''}" aria-pressed="${k === value}">${v}</button>`).join('')}</div>`

const spanOf = i => i.only != null ? 'one' : i.k[0] ? 'all' : 'on'

const toolOptions = board => {
  const s = board.style
  if (board.tool === 'sym') return `
    ${segment('aff', s.aff, Object.fromEntries(Object.entries(affiliations).map(([k, v]) => [k, v.name])))}
    <div class="palette">${Object.entries(units).map(([k, v]) => `<button type="button" data-act="unit:${k}" class="${k === s.unit ? 'on' : ''}" aria-label="${v.name}" title="${v.name}" aria-pressed="${k === s.unit}">${symbolIcon({ unit: k, aff: s.aff, color: s.symColor }, 46)}</button>`).join('')}</div>
    ${pick('Size', 'ech', s.ech, echelons)}
    ${colors(s.symColor || affiliations[s.aff].color, 'symcolor')}`
  if (board.tool === 'tac') return `<div class="graphics">${Object.entries(tactical).map(([k, v]) => `<button type="button" data-act="graphic:${k}" class="${k === s.tac ? 'on' : ''}" aria-pressed="${k === s.tac}"><svg width="72" height="38" viewBox="0 0 72 38" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" ${k === 'aa' ? 'stroke-dasharray="6 6"' : ''} aria-hidden="true"><path d="${sketches[k]}"/></svg><span>${v}</span></button>`).join('')}</div>${colors(s.color)}`
  if (board.tool === 'note') return colors(s.note, 'notecolor')
  if (['pen', 'arrow', 'line', 'rect', 'ellipse', 'poly', 'text', 'ping'].includes(board.tool)) return `
    ${colors(s.color)}
    ${['text', 'ping'].includes(board.tool) ? '' : range('Width', 'w', s.w, 1, 40)}
    ${board.tool === 'arrow' ? range('Head', 'head', s.head, 8, 120) : ''}
    ${['arrow', 'line', 'rect', 'ellipse'].includes(board.tool) ? check('Dashed', 'dash', s.dash) : ''}
    ${board.tool === 'poly' ? `<div class="row"><button type="button" data-act="unpoint" ${board.corners ? '' : 'disabled'}>Undo point</button><button type="button" class="primary" data-act="finish" ${board.corners?.length > 2 ? '' : 'disabled'}>Finish</button></div>` : ''}
    ${board.tool === 'pen' ? check('Clean shapes', 'clean', s.clean) : ''}`
  return ''
}

const big = v => v >= 100 ? Math.round(v) : Math.round(v * 10) / 10

const selectionOptions = board => {
  const picked = [...board.sel].map(id => board.doc.item(id)).filter(Boolean)
  if (!picked.length) return ''
  const i = picked[0]
  const one = picked.length === 1
  const t = i.type
  const all = key => picked.every(p => p[key])
  const u = board.unit()
  const height = board.doc.item(i.on)?.height
  if (board.doc.locked) return one && t === 'image' ? `<button type="button" class="primary wide" data-act="open">Open image</button>` : ''
  return `
    ${one && t === 'image' ? `<button type="button" class="primary wide" data-act="open">Edit image</button>` : ''}
    ${t !== 'image' ? colors(i.color || (t === 'sym' ? affiliations[i.aff].color : '')) : ''}
    ${one && ['image', 'sym', 'rect', 'ellipse', 'pl', 'axis', 'obj', 'aa'].includes(t) ? `<label class="field"><span>Label</span><input data-live="label" value="${esc(i.label)}" maxlength="60"></label>` : ''}
    ${one && t === 'sym' ? pick('Size', 'ech', i.ech, echelons) : ''}
    ${one && t === 'bdy' ? pick('Size', 'ech', i.ech, { squad: 'Squad', section: 'Section', platoon: 'Platoon', company: 'Company', battalion: 'Battalion' }) : ''}
    ${one && ['arrow', 'line', 'pen', 'rect', 'ellipse', 'poly', 'pl', 'bdy', 'obj', 'aa'].includes(t) ? range('Width', 'w', i.w, u, 60 * u, u / 2, big) : ''}
    ${one && t === 'axis' ? range('Width', 'w', i.w, 10 * u, 120 * u, u, big) : ''}
    ${one && ['arrow', 'axis'].includes(t) ? range('Head', 'head', i.head, 8 * u, 200 * u, u, big) : ''}
    ${one && ['rect', 'ellipse', 'poly'].includes(t) ? range('Fill', 'fill', i.fill ?? 0.15, 0, 1, 0.05, v => `${Math.round(v * 100)}%`) : ''}
    ${one && ['arrow', 'line', 'rect', 'ellipse', 'pen'].includes(t) ? check('Dashed', 'dash', i.dash) : ''}
    ${one && t === 'los' ? range('Range', 'range', i.range, 40 * u, 1600 * u, u, big) + range('Eye height', 'eye', i.eye, 0, 60 * u, u / 2, big) + range('Relief', 'relief', i.relief, 10 * u, 600 * u, u, big) + (i.on ? `<button type="button" class="wide" data-act="height">${icon('image')}<span>${height ? 'Replace heightmap' : 'Add heightmap'}</span></button>` : '') : ''}
    ${board.doc.board.phases.length > 1 && t !== 'image' ? pick('Show in', 'span', spanOf(i), spans) : ''}
    <div class="locks">
      <button type="button" data-act="lockSize" class="${all('lockSize') ? 'on' : ''}" aria-pressed="${all('lockSize')}">${icon('lock', 16)}<span>Lock size</span></button>
      <button type="button" data-act="lockPos" class="${all('lockPos') ? 'on' : ''}" aria-pressed="${all('lockPos')}">${icon('lock', 16)}<span>Lock position</span></button>
    </div>
    <div class="row">
      ${button('copy', 'Duplicate', 'copy')}
      <button type="button" data-act="front" title="Bring to front">Front</button>
      <button type="button" data-act="behind" title="Send to back">Back</button>
      ${button('delete', 'Delete', 'trash', { off: all('lockPos') })}
    </div>`
}

export const orderPanel = (board, phase, locked) => {
  const off = locked ? 'readonly' : ''
  const area = (key, value, name, rows) => `<textarea data-order="${key}" rows="${rows}" aria-label="${name}" ${off}>${esc(value)}</textarea>`
  return `<div class="order">
    <section><h3>1. Situation</h3>${area('situation', board.order.situation, 'Situation', 3)}</section>
    <section><h3>2. Mission</h3>${area('mission', board.order.mission, 'Mission', 2)}</section>
    <section><h3>3. Execution</h3>${area('execution', board.order.execution, 'Execution', 2)}
      ${board.phases.map((p, n) => `<div class="task${n === phase ? ' on' : ''}" data-phase="${n}"><div class="taskbar"><button type="button" class="jump" aria-label="Jump to ${esc(p.name)}" title="Jump to ${esc(p.name)}" data-act="jump:${n}">${icon('flag', 15)}<span>${esc(p.name)}</span></button>${locked ? '' : `<button type="button" class="pin${p.view ? ' set' : ''}" data-act="setview:${n}">Set view</button>`}</div><textarea data-task="${n}" rows="3" aria-label="${esc(p.name)} tasks" ${off}>${esc(p.task)}</textarea></div>`).join('')}
    </section>
    <section><h3>4. Sustainment</h3>${area('sustainment', board.order.sustainment, 'Sustainment', 2)}</section>
    <section><h3>5. Command and signal</h3>${area('command', board.order.command, 'Command and signal', 2)}</section>
  </div>`
}

export const menuPanel = (board, clip) => {
  const picked = [...board.sel].map(id => board.doc.item(id)).filter(Boolean)
  const row = (act, name, key = '', off) => `<button type="button" role="menuitem" data-act="${act}" ${off ? 'disabled' : ''}><span>${name}</span><kbd>${key}</kbd></button>`
  const all = key => picked.every(i => i[key])
  if (board.doc.locked) return (picked.length === 1 && picked[0].type === 'image' ? row('open', 'Open image') : '') + row('fit', 'Fit', '0')
  if (!picked.length) return row('paste', 'Paste', 'Ctrl+V', !clip) + row('all', 'Select all', 'Ctrl+A') + '<hr>' + row('fit', 'Fit', '0')
  return (picked.length === 1 && picked[0].type === 'image' ? row('open', 'Edit image') + '<hr>' : '') + row('clip', 'Copy', 'Ctrl+C') + row('cut', 'Cut', 'Ctrl+X', all('lockPos')) + row('paste', 'Paste', 'Ctrl+V', !clip) + row('copy', 'Duplicate', 'Ctrl+D') + '<hr>'
    + (picked.length > 1 && !picked.every(i => i.group && i.group === picked[0].group) ? row('group', 'Group', 'Ctrl+G') : '') + (picked.some(i => i.group) ? row('ungroup', 'Ungroup', 'Ctrl+Shift+G') : '')
    + row('front', 'Bring to front') + row('behind', 'Send to back') + '<hr>'
    + row('lockSize', all('lockSize') ? 'Unlock size' : 'Lock size') + row('lockPos', all('lockPos') ? 'Unlock position' : 'Lock position') + '<hr>' + row('delete', 'Delete', 'Del', all('lockPos'))
}

export const imagePanel = (item, locked) => {
  if (locked) return ''
  const pct = v => `${Math.round(v * 100)}%`
  return `<label class="field"><span>Name</span><input data-image="label" value="${esc(item.label)}" maxlength="60"></label>
    ${range('Brightness', 'light', item.light, 0.2, 3, 0.05, pct).replace('data-live', 'data-image')}
    ${range('Contrast', 'contrast', item.contrast, 0.2, 3, 0.05, pct).replace('data-live', 'data-image')}
    ${range('Color', 'tone', item.tone, 0, 2, 0.05, pct).replace('data-live', 'data-image')}
    ${range('Grid', 'grid', item.grid, 0, 40, 1, v => v || 'Off').replace('data-live', 'data-image')}
    <button type="button" class="wide" data-act="plain">Reset adjustments</button>
    <div class="row"><button type="button" class="wide" data-act="tool:crop">${icon('crop', 18)}<span>Crop</span></button><button type="button" class="wide" data-act="uncrop" ${item.crop ? '' : 'disabled'}>Reset crop</button></div>
    <button type="button" class="wide" data-act="swap">${icon('image', 18)}<span>Replace image</span></button>
    <button type="button" class="wide" data-act="height">${icon('los', 18)}<span>${item.height ? 'Replace heightmap' : 'Add heightmap'}</span></button>`
}

export const layerPanel = board => {
  const items = board.doc.items.filter(i => i.id !== board.focus && board.shown(i) && (board.pts(i) || i.hide)).reverse()
  return items.map(i => `<li class="${board.sel.has(i.id) ? 'on' : ''}${i.hide ? ' off' : ''}"><button type="button" class="layer" data-act="layer:${i.id}"><i style="--c:${i.color || affiliations[i.aff]?.color || '#888'}"></i><span>${esc(i.type === 'sym' && !i.label ? units[i.unit].name : nameOf(i))}</span></button>${board.doc.locked ? '' : `${button(`hide:${i.id}`, i.hide ? 'Show' : 'Hide', i.hide ? 'hidden' : 'eye')}${button(`pin:${i.id}`, i.lockPos ? 'Unlock position' : 'Lock position', 'lock', { cls: i.lockPos ? 'held' : '' })}`}</li>`).join('')
}

const floatingLayers = board => board.focus || board.doc.locked ? '' : `<aside popover id="board-layers" aria-label="Layers"><h2>Layers</h2><ul class="layer-list">${layerPanel(board)}</ul></aside>`

export const toolPanel = board => toolOptions(board) + floatingLayers(board)
export const selectPanel = board => selectionOptions(board) + floatingLayers(board)

export const chatPanel = () => `<ol aria-live="polite"></ol><form><input aria-label="Message" placeholder="Message" maxlength="300" autocomplete="off"></form>`

const title = s => `<input class="title" data-title="1" aria-label="Board name" value="${esc(s.title)}" maxlength="80" size="${Math.max(8, Math.min(24, s.title.length + 1))}" ${s.locked ? 'readonly' : ''}>`

export const barPanel = s => {
  const menu = `<details class="board-menu">
    <summary aria-label="Board menu" title="Board menu">${icon('logo',26)}${icon('down',14)}</summary>
    <div><a href="#/boards" class="link">${icon('board')}Boards</a>
      ${s.locked ? '' : button('star', s.star ? 'Unstar' : 'Star', 'star', { text:true, on:s.star, cls:'star' }) + button('history','Version history','history',{text:true}) + button('export','Export','download',{text:true})}
      ${button('present','Present','present',{text:true})}
    </div></details>`
  const steps = s.locked ? '' : `<i class="sep"></i>${button('undo','Undo','undo',{key:'Ctrl+Z',off:!s.past})}${button('redo','Redo','redo',{key:'Ctrl+Y',off:!s.future})}`
  if (!s.strat) return menu + steps
  const images = s.images.length ? `<select class="which" data-which aria-label="Image">${s.images.map((i,n) => `<option value="${esc(i.id)}" ${i.id === s.focus ? 'selected' : ''}>${esc(i.label || 'Image ' + (n+1))}</option>`).join('')}</select>` : ''
  return menu + title(s) + steps + '<i class="sep"></i>' + button('whole','Whiteboard','board',{text:true}) + images + (s.locked ? '' : button('tool:image','Add image','plus'))
}

const count = n => n ? `<em class="count">${n > 99 ? '99+' : n}</em>` : ''
const names = { phases:'Phases', order:'OPORD', image:'Image', chat:'Chat', layers:'Layers' }

export const sharePanel = s => {
  const people = s.live?.people || []
  const faces = people.length ? `<div class="faces ${s.live.state}">${people.slice(0,3).map(p => `<span style="--c:${p.color}" title="${esc(p.name)}">${esc(p.name[0])}</span>`).join('')}${people.length > 3 ? `<span class="more">+${people.length-3}</span>` : ''}</div>` : ''
  const panes = s.strat ? '' : (s.locked ? '' : `<button type="button" popovertarget="board-layers" title="Layers" aria-label="Layers">${icon('layers')}</button>`) + ['order','chat'].map(t => button('pane:'+t,names[t],t,{on:s.pane === t,cls:t === 'chat' && s.unread ? 'unread' : ''})).join('')
  return (s.strat ? '' : title(s) + '<i class="sep"></i>') + panes + faces + button('share',s.locked ? 'People' : 'Share',s.locked ? 'people' : 'share',{text:true}) + (s.strat ? button('present','Present','present',{text:true}) : '')
}

export const tabsPanel = (list, open, unread) => `<div role="tablist">${list.map(t => `<button type="button" role="tab" data-pane="${t}" data-act="pane:${t}" title="${names[t]}" aria-label="${names[t]}" aria-selected="${open === t}" class="${open === t ? 'on' : ''}">${icon(t)}<span>${names[t]}</span>${t === 'chat' ? count(unread) : ''}</button>`).join('')}</div>`

export const phasePanel = (phases, { locked }) => `
  <div class="phasebar">${button('play','Play','play',{off:phases.length < 2})}</div>
  <ol class="list">${phases.map((p,n) => `<li class="slide" data-phase="${n}">
    <button type="button" class="phase thumb" title="${esc(p.name)}" data-act="go:${n}" aria-label="${esc(p.name)}" aria-pressed="false"><canvas width="320" height="200"></canvas><span>${esc(p.name)}</span></button>
    <div class="meta"><b>${String(n+1).padStart(2,'0')}</b><input data-title="p${n}" aria-label="Phase name" value="${esc(p.name)}" maxlength="40" ${locked ? 'readonly' : ''}>${locked || phases.length < 2 ? '' : button('drop:'+n,'Delete phase','close')}</div>
    ${p.task ? `<p>${esc(p.task.split('\n')[0])}</p>` : ''}
  </li>`).join('')}</ol>
  ${locked ? '' : button('addphase','Add phase','plus')}`

export const usersPanel = people => people.length ? `<details><summary>${icon('people',18)} People (${people.length})</summary><ul>${people.map(p => `<li style="--c:${p.color}">${esc(p.name)}</li>`).join('')}</ul></details>` : ''

export const zoomPanel = () => button('fit','Fit','fit') + button('out','Zoom out','minus') + '<button type="button" data-act="actual" class="pct" aria-label="Actual size"></button>' + button('in','Zoom in','plus')

export const presenterPanel = () => button('prev','Previous','back') + '<strong></strong>' + button('next','Next','next') + button('play','Play','play') + button('present','Exit','close')
