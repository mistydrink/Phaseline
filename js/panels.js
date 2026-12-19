import { icon } from './icons.js'
import { units, affiliations, echelons, symbolIcon } from './symbols.js'
import { esc } from './render.js'
import { nameOf } from './board.js'
import { avatar } from './account.js'

export const ui = { views: {}, shell: {} }
let loading
export const prepare = () => loading ??= Promise.all([import('./views.js'), import('./shell.js')].map(p => p.catch(() => ({})))).then(([views, shell]) => Object.assign(ui, { views, shell }))
const view = (name, local) => (...a) => (typeof ui.views[name] === 'function' ? ui.views[name] : local)(...a)

export const swatches = ['#ffffff', '#ff5a5a', '#80e0ff', '#aaffaa', '#ffd23f', '#ff9f43', '#b58cff', '#17191b']
export const tools = [
  ['select', 'Select', 'V'], ['pen', 'Pen', 'P'], ['arrow', 'Arrow', 'A'], ['line', 'Line', 'L'],
  ['ellipse', 'Ellipse', 'O'], ['rect', 'Rectangle', 'R'], ['poly', 'Polygon', 'G'], ['text', 'Text', 'T'],
  ['note', 'Sticky note', 'N'], ['erase', 'Eraser', 'E'], ['ping', 'Ping', 'K'], ['hand', 'Hand', 'H'],
  ['sym', 'NATO symbols', 'S'], ['tac', 'Tactical graphics', 'D'], ['los', 'Line of sight', 'I'], ['image', 'Image', 'M'], ['crop', 'Crop', 'C']
]
export const tactical = { pl: 'Phase line', axis: 'Axis of advance', obj: 'Objective', bdy: 'Boundary', aa: 'Assembly area' }
const sketches = {
  pl: 'M4 20C18 6 28 30 42 16S62 10 68 18',
  axis: 'M4 26C18 24 28 20 42 17V9L66 18 46 34V27C32 29 20 32 6 34z',
  obj: 'M36 5c18 0 30 6 30 14S54 33 36 33 6 27 6 19 18 5 36 5z',
  bdy: 'M4 19H24M48 19H68M30 19h.01M36 19h.01M42 19h.01',
  aa: 'M36 5c18 0 30 6 30 14S54 33 36 33 6 27 6 19 18 5 36 5z'
}

export const button = (act, name, pic, { on, text, key, off, cls = '' } = {}) =>
  `<button type="button" class="${cls}${on ? ' on' : ''}" data-act="${act}" ${text ? '' : `aria-label="${name}"`} title="${name}${key ? ` (${key})` : ''}" ${on != null ? `aria-pressed="${!!on}"` : ''} ${off ? 'disabled' : ''}>${pic ? icon(pic) : ''}${text ? `<span>${name}</span>` : ''}</button>`

export const colors = (value, act = 'color') => `<div class="swatches" role="group" aria-label="Color">${swatches.map(c => `<button type="button" data-act="${act}:${c}" class="swatch${c === value ? ' on' : ''}" style="--c:${c}" aria-label="${c}" aria-pressed="${c === value}"></button>`).join('')}<label class="swatch custom" style="--c:${value || '#888888'}" title="Custom color"><input type="color" data-live="${act}" value="${value || '#888888'}" aria-label="Custom color">${icon('plus', 14)}</label></div>`

const range = (name, key, value, min, max, step = 1, fmt = v => v) =>
  `<label class="range"><span>${name}</span><input type="range" data-live="${key}" min="${min}" max="${max}" step="${step}" value="${value}"><output>${fmt(value)}</output></label>`
const pick = (name, key, value, options) =>
  `<label class="field"><span>${name}</span><select data-live="${key}">${Object.entries(options).map(([k, v]) => `<option value="${k}" ${k === value ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`
const check = (name, key, on) => `<label class="check"><input type="checkbox" data-live="${key}" ${on ? 'checked' : ''}><span>${name}</span></label>`
const segment = (act, value, options) => `<div class="segment">${Object.entries(options).map(([k, v]) => `<button type="button" data-act="${act}:${k}" class="${k === value ? 'on' : ''}" aria-pressed="${k === value}">${v}</button>`).join('')}</div>`

export const spans = { one: 'This phase', on: 'This phase on', all: 'Every phase' }
const spanOf = i => i.only != null ? 'one' : i.k[0] ? 'all' : 'on'

const toolPanelBase = board => {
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

const selectPanelBase = board => {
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
      <button type="button" data-act="front">Front</button>
      <button type="button" data-act="behind">Back</button>
      ${button('delete', 'Delete', 'trash', { off: all('lockPos') })}
    </div>`
}

const orderPanelBase = (board, phase, locked) => {
  const off = locked ? 'readonly' : ''
  const area = (key, value, name, rows) => `<textarea data-order="${key}" rows="${rows}" aria-label="${name}" ${off}>${esc(value)}</textarea>`
  return `<div class="order">
    <section><h3>1. Situation</h3>${area('situation', board.order.situation, 'Situation', 3)}</section>
    <section><h3>2. Mission</h3>${area('mission', board.order.mission, 'Mission', 2)}</section>
    <section><h3>3. Execution</h3>${area('execution', board.order.execution, 'Execution', 2)}
      ${board.phases.map((p, n) => `<div class="task${n === phase ? ' on' : ''}" data-phase="${n}"><div class="taskbar"><button type="button" class="jump" data-act="jump:${n}">${esc(p.name)}</button>${locked ? '' : `<button type="button" class="pin${p.view ? ' set' : ''}" data-act="setview:${n}">Set view</button>`}</div><textarea data-task="${n}" rows="3" aria-label="${esc(p.name)} tasks" ${off}>${esc(p.task)}</textarea></div>`).join('')}
    </section>
    <section><h3>4. Sustainment</h3>${area('sustainment', board.order.sustainment, 'Sustainment', 2)}</section>
    <section><h3>5. Command and signal</h3>${area('command', board.order.command, 'Command and signal', 2)}</section>
  </div>`
}

const menuPanelBase = (board, clip) => {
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

const imagePanelBase = (item, locked) => {
  if (locked) return ''
  const pct = v => `${Math.round(v * 100)}%`
  return `<label class="field"><span>Name</span><input data-image="label" value="${esc(item.label)}" maxlength="60"></label>
    ${range('Brightness', 'light', item.light, 0.2, 3, 0.05, pct).replace('data-live', 'data-image')}
    ${range('Contrast', 'contrast', item.contrast, 0.2, 3, 0.05, pct).replace('data-live', 'data-image')}
    ${range('Color', 'tone', item.tone, 0, 2, 0.05, pct).replace('data-live', 'data-image')}
    ${range('Grid', 'grid', item.grid, 0, 40, 1, v => v || 'Off').replace('data-live', 'data-image')}
    <button type="button" class="wide" data-act="plain">Reset look</button>
    <div class="row"><button type="button" class="wide" data-act="tool:crop">${icon('crop', 18)}<span>Crop</span></button><button type="button" class="wide" data-act="uncrop" ${item.crop ? '' : 'disabled'}>Reset crop</button></div>
    <button type="button" class="wide" data-act="swap">${icon('image', 18)}<span>Replace image</span></button>
    <button type="button" class="wide" data-act="height">${icon('los', 18)}<span>${item.height ? 'Replace heightmap' : 'Add heightmap'}</span></button>`
}

const layerPanelBase = board => {
  const items = board.doc.items.filter(i => i.id !== board.focus && board.shown(i) && (board.pts(i) || i.hide)).reverse()
  return items.map(i => `<li class="${board.sel.has(i.id) ? 'on' : ''}${i.hide ? ' off' : ''}"><button type="button" class="layer" data-act="layer:${i.id}"><i style="--c:${i.color || affiliations[i.aff]?.color || '#888'}"></i><span>${esc(i.type === 'sym' && !i.label ? units[i.unit].name : nameOf(i))}</span></button>${board.doc.locked ? '' : `${button(`hide:${i.id}`, i.hide ? 'Show' : 'Hide', i.hide ? 'hidden' : 'eye')}${button(`pin:${i.id}`, i.lockPos ? 'Unlock position' : 'Lock position', 'lock', { cls: i.lockPos ? 'held' : '' })}`}</li>`).join('')
}

const chatPanelBase = () => `<ol></ol><form><input aria-label="Message" placeholder="Send a chat" maxlength="300" autocomplete="off"></form>`

export const panes = { miro: ['order', 'chat'], strat: ['phases', 'order', 'chat', 'image', 'layers'] }
const paneNames = { phases: 'Phases', order: 'Order', chat: 'Chat', image: 'Image', layers: 'Layers' }
const count = n => n ? `<em class="count" aria-label="${n} unread">${n > 99 ? '99+' : n}</em>` : ''

const tabsBase = (list, open, unread) => `<div role="tablist">${list.map(t => `<button type="button" role="tab" data-act="pane:${t}" data-pane="${t}" class="${open === t ? 'on' : ''}" aria-selected="${open === t}">${paneNames[t]}${t === 'chat' ? count(unread) : ''}</button>`).join('')}</div>`

const crowd = live => {
  if (!live) return ''
  const list = live.people || []
  return `<div class="faces ${live.state}" data-state="${live.state}">${list.slice(0, 5).map(p => `<span style="--c:${p.color}" title="${esc(p.name)}">${esc(p.name[0] || '?')}</span>`).join('')}${list.length > 5 ? `<span class="more">+${list.length - 5}</span>` : ''}</div>`
}

const barBase = s => {
  const off = s.locked ? 'readonly' : ''
  const name = `<input class="title" data-title="1" aria-label="Board name" value="${esc(s.title)}" maxlength="80" size="${Math.max(8, Math.min(26, s.title.length))}" ${off}>`
  const steps = s.locked ? '' : `<i class="sep"></i>${button('undo', 'Undo', 'undo', { key: 'Ctrl+Z', off: !s.past })}${button('redo', 'Redo', 'redo', { key: 'Ctrl+Y', off: !s.future })}`
  const star = button('star', 'Star', 'star', { on: s.star, cls: 'star' })
  const which = s.strat && s.images.length ? `<select class="which" data-which aria-label="Image">${s.images.map((i, n) => `<option value="${i.id}" ${i.id === s.focus ? 'selected' : ''}>${esc(i.label || `Image ${n + 1}`)}</option>`).join('')}</select>` : ''
  const images = s.strat ? `<i class="sep"></i>${button('whole', 'Whiteboard', 'board', { text: true })}${which}${s.locked ? '' : button('tool:image', 'Add image', 'plus')}` : ''
  return `<a href="#/boards" class="link" aria-label="Boards">${icon('back')}</a>${name}${star}${steps}${images}`
}

const shareBase = s => {
  const chat = `<button type="button" class="${s.pane === 'chat' ? 'on' : ''}${s.unread ? ' unread' : ''}" data-act="pane:chat" aria-label="Chat" title="Chat" aria-pressed="${s.pane === 'chat'}">${icon('chat')}${count(s.unread)}</button>`
  return `${crowd(s.live)}${button('history', 'History', 'history')}${button('export', 'Export', 'download')}${button('pane:order', 'Order', 'order', { on: s.pane === 'order' })}${chat}${button('share', 'Share', 'share', { text: true })}${button('present', 'Present', 'present', { text: true, cls: 'primary' })}`
}

const phaseBase = (phases, { locked }) => `<div class="phasebar">${button('play', 'Play', 'play', { off: phases.length < 2 })}${locked ? '' : button('addphase', 'Add phase', 'plus')}</div><ol class="list">${phases.map((p, n) => `<li class="slide" data-phase="${n}"><button type="button" class="phase thumb" data-act="go:${n}" aria-pressed="false" aria-label="${esc(p.name)}"><canvas width="320" height="200"></canvas><span>${esc(p.name)}</span></button><div class="meta"><input data-title="p${n}" aria-label="Phase name" value="${esc(p.name)}" maxlength="40" ${locked ? 'readonly' : ''}>${phases.length > 1 && !locked ? button(`drop:${n}`, 'Delete phase', 'close') : ''}</div></li>`).join('')}</ol>`

const usersBase = people => `<h2>People <span>${Math.max(1, people.length)}</span></h2><ul>${people.length ? people.map(p => `<li style="--c:${p.color}">${esc(p.name)}</li>`).join('') : '<li>You</li>'}</ul>`

const zoomBase = () => `${button('fit', 'Fit', 'fit')}${button('out', 'Zoom out', 'minus')}<button type="button" data-act="actual" class="pct" aria-label="Actual size"></button>${button('in', 'Zoom in', 'plus')}`

const presenterBase = () => `${button('prev', 'Previous', 'back')}<strong></strong>${button('next', 'Next', 'next')}${button('play', 'Play', 'play')}${button('present', 'Exit', 'close')}`

export const toolPanel = view('toolPanel', toolPanelBase)
export const selectPanel = view('selectPanel', selectPanelBase)
export const orderPanel = view('orderPanel', orderPanelBase)
export const menuPanel = view('menuPanel', menuPanelBase)
export const imagePanel = view('imagePanel', imagePanelBase)
export const layerPanel = view('layerPanel', layerPanelBase)
export const chatPanel = view('chatPanel', chatPanelBase)
export const tabsPanel = view('tabsPanel', tabsBase)
export const barPanel = view('barPanel', barBase)
const shareView = view('sharePanel', shareBase)
export const sharePanel = s => shareView(s) + '<i class="sep account-sep"></i>' + avatar()
export const phasePanel = view('phasePanel', phaseBase)
export const usersPanel = view('usersPanel', usersBase)
export const zoomPanel = view('zoomPanel', zoomBase)
export const presenterPanel = view('presenterPanel', presenterBase)
