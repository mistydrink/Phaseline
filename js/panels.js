import { icon } from './icons.js'
import { units, affiliations, echelons, symbolIcon } from './symbols.js'
import { esc } from './render.js'

export const swatches = ['#ffffff', '#ff5a5a', '#80e0ff', '#aaffaa', '#ffd23f', '#ff9f43', '#b58cff', '#17191b']
export const tools = [
  ['select', 'Select', 'V'], ['pen', 'Pen', 'P'], ['arrow', 'Arrow', 'A'], ['line', 'Line', 'L'],
  ['ellipse', 'Ellipse', 'O'], ['rect', 'Rectangle', 'R'], ['poly', 'Polygon', 'G'], ['text', 'Text', 'T'],
  ['note', 'Sticky note', 'N'], ['erase', 'Eraser', 'E'], ['ping', 'Ping', 'K'], ['hand', 'Hand', 'H'],
  ['sym', 'NATO symbols', 'S'], ['tac', 'Tactical graphics', 'D'], ['los', 'Line of sight', 'I'], ['image', 'Image', 'M']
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

export const toolPanel = (board, field) => {
  const s = board.style
  if (board.tool === 'sym') return `
    ${segment('aff', s.aff, Object.fromEntries(Object.entries(affiliations).map(([k, v]) => [k, v.name])))}
    <div class="palette">${Object.entries(units).map(([k, v]) => `<button type="button" data-act="unit:${k}" class="${k === s.unit ? 'on' : ''}" aria-label="${v.name}" title="${v.name}" aria-pressed="${k === s.unit}">${symbolIcon({ unit: k, aff: s.aff, color: s.symColor }, 46)}</button>`).join('')}</div>
    ${pick('Size', 'ech', s.ech, echelons)}
    ${colors(s.symColor || affiliations[s.aff].color, 'symcolor')}`
  if (board.tool === 'tac') return `<div class="graphics">${Object.entries(tactical).map(([k, v]) => `<button type="button" data-act="graphic:${k}" class="${k === s.tac ? 'on' : ''}" aria-pressed="${k === s.tac}"><svg width="72" height="38" viewBox="0 0 72 38" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" ${k === 'aa' ? 'stroke-dasharray="6 6"' : ''} aria-hidden="true"><path d="${sketches[k]}"/></svg><span>${v}</span></button>`).join('')}</div>${colors(s.color)}`
  if (board.tool === 'los') return `<button type="button" class="wide" data-act="height">${icon('image')}<span>${field ? 'Replace heightmap' : 'Add heightmap'}</span></button>`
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

export const selectPanel = (board, field) => {
  const picked = [...board.sel].map(id => board.doc.item(id)).filter(Boolean)
  if (!picked.length) return ''
  const i = picked[0]
  const one = picked.length === 1
  const t = i.type
  const all = key => picked.every(p => p[key])
  return `
    ${t !== 'image' ? colors(i.color || (t === 'sym' ? affiliations[i.aff].color : '')) : ''}
    ${one && ['sym', 'rect', 'ellipse', 'pl', 'axis', 'obj', 'aa'].includes(t) ? `<label class="field"><span>Label</span><input data-live="label" value="${esc(i.label)}" maxlength="60"></label>` : ''}
    ${one && t === 'sym' ? pick('Size', 'ech', i.ech, echelons) : ''}
    ${one && t === 'bdy' ? pick('Size', 'ech', i.ech, { squad: 'Squad', section: 'Section', platoon: 'Platoon', company: 'Company', battalion: 'Battalion' }) : ''}
    ${one && ['arrow', 'line', 'pen', 'rect', 'ellipse', 'poly', 'pl', 'bdy', 'obj', 'aa'].includes(t) ? range('Width', 'w', i.w, 1, 60) : ''}
    ${one && t === 'axis' ? range('Width', 'w', i.w, 10, 120) : ''}
    ${one && ['arrow', 'axis'].includes(t) ? range('Head', 'head', i.head, 8, 200) : ''}
    ${one && ['rect', 'ellipse', 'poly'].includes(t) ? range('Fill', 'fill', i.fill ?? 0.15, 0, 1, 0.05, v => `${Math.round(v * 100)}%`) : ''}
    ${one && ['arrow', 'line', 'rect', 'ellipse', 'pen'].includes(t) ? check('Dashed', 'dash', i.dash) : ''}
    ${one && t === 'los' ? range('Range', 'range', Math.round(i.range), 40, 1600) + range('Eye height', 'eye', i.eye, 0, 60) + range('Relief', 'relief', i.relief, 10, 600) + `<button type="button" class="wide" data-act="height">${icon('image')}<span>${field ? 'Replace heightmap' : 'Add heightmap'}</span></button>` : ''}
    ${board.doc.board.phases.length > 1 ? pick('Show in', 'span', spanOf(i), spans) : ''}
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

export const orderPanel = (board, phase) => {
  const area = (key, value, name, rows) => `<textarea data-order="${key}" rows="${rows}" aria-label="${name}">${esc(value)}</textarea>`
  return `<div class="order">
    <section><h3>1. Situation</h3>${area('situation', board.order.situation, 'Situation', 3)}</section>
    <section><h3>2. Mission</h3>${area('mission', board.order.mission, 'Mission', 2)}</section>
    <section><h3>3. Execution</h3>${area('execution', board.order.execution, 'Execution', 2)}
      ${board.phases.map((p, n) => `<div class="task${n === phase ? ' on' : ''}" data-phase="${n}"><div class="taskbar"><button type="button" class="jump" data-act="jump:${n}">${esc(p.name)}</button><button type="button" class="pin${p.view ? ' set' : ''}" data-act="setview:${n}">Set view</button></div><textarea data-task="${n}" rows="3" aria-label="${esc(p.name)} tasks">${esc(p.task)}</textarea></div>`).join('')}
    </section>
    <section><h3>4. Sustainment</h3>${area('sustainment', board.order.sustainment, 'Sustainment', 2)}</section>
    <section><h3>5. Command and signal</h3>${area('command', board.order.command, 'Command and signal', 2)}</section>
  </div>`
}

export const menuPanel = (board, clip) => {
  const picked = [...board.sel].map(id => board.doc.item(id)).filter(Boolean)
  const row = (act, name, key = '', off) => `<button type="button" role="menuitem" data-act="${act}" ${off ? 'disabled' : ''}><span>${name}</span><kbd>${key}</kbd></button>`
  const all = key => picked.every(i => i[key])
  if (!picked.length) return row('paste', 'Paste', 'Ctrl+V', !clip) + row('all', 'Select all', 'Ctrl+A') + '<hr>' + row('fit', 'Fit', '0')
  return row('clip', 'Copy', 'Ctrl+C') + row('cut', 'Cut', 'Ctrl+X', all('lockPos')) + row('paste', 'Paste', 'Ctrl+V', !clip) + row('copy', 'Duplicate', 'Ctrl+D') + '<hr>'
    + (picked.length > 1 && !picked.every(i => i.group && i.group === picked[0].group) ? row('group', 'Group', 'Ctrl+G') : '') + (picked.some(i => i.group) ? row('ungroup', 'Ungroup', 'Ctrl+Shift+G') : '')
    + row('front', 'Bring to front') + row('behind', 'Send to back') + '<hr>'
    + row('lockSize', all('lockSize') ? 'Unlock size' : 'Lock size') + row('lockPos', all('lockPos') ? 'Unlock position' : 'Lock position') + '<hr>' + row('delete', 'Delete', 'Del', all('lockPos'))
}
