import { prefs } from './store.js'

const plan = `<path class="march" d="M150 285C215 285 250 265 300 225" pathLength="1"/><path class="tip" d="M289 215l28-5-9 27z"/><g class="unit"><path d="M-16-10h32v20h-32zl32 20m0-20l-32 20"/></g><path class="foe" d="M350 185l15 15-15 15-15-15z"/>`
const cells = (x, y, cols, rows, size, gap) => Array.from({ length: cols * rows }, (_, i) => `<rect x="${x + i % cols * (size + gap)}" y="${y + Math.floor(i / cols) * (size + gap)}" width="${size}" height="${size}" rx="3"/>`).join('')
const map = (x, y, w, h) => `<image href="assets/map.jpg" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice"/>`

const miro = `<svg viewBox="0 0 560 350" aria-hidden="true"><defs><pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#34383c"/></pattern></defs><rect width="560" height="350" fill="#000"/><rect width="560" height="350" fill="url(#dots)"/>${map(64, 54, 150, 88)}${map(438, 196, 104, 62)}<g transform="translate(92 84) scale(.7)">${map(112, 100, 346, 204)}${plan}</g><rect class="note" x="330" y="62" width="62" height="62"/><g class="bar"><rect x="12" y="76" width="30" height="196" rx="7"/><rect x="12" y="12" width="120" height="28" rx="7"/><rect x="420" y="12" width="128" height="28" rx="7"/><rect x="180" y="310" width="200" height="28" rx="7"/></g><g class="cell">${cells(19, 84, 1, 8, 16, 7)}<rect x="188" y="317" width="56" height="14" rx="4"/><rect x="252" y="317" width="56" height="14" rx="4"/><rect x="316" y="317" width="56" height="14" rx="4"/></g></svg>`
const strat = `<svg viewBox="0 0 560 350" aria-hidden="true"><rect width="560" height="350" fill="#000"/>${map(112, 62, 346, 226)}${plan}<g class="side"><path d="M0 0h560v28H0zM0 28h112v322H0zM458 28h102v322H458z"/></g><g class="cell">${cells(10, 66, 4, 4, 19, 5)}<rect x="10" y="10" width="36" height="8" rx="3"/><rect x="54" y="10" width="36" height="8" rx="3"/><rect x="470" y="42" width="78" height="48" rx="4"/><rect x="470" y="100" width="78" height="48" rx="4"/><rect x="470" y="158" width="78" height="48" rx="4"/><rect x="10" y="322" width="92" height="18" rx="4"/></g><g>${['#fff', '#ff5a5a', '#80e0ff', '#aaffaa', '#ffd23f'].map((c, n) => `<rect x="${10 + n * 19}" y="40" width="15" height="15" rx="3" fill="${c}"/>`).join('')}</g><rect x="470" y="42" width="78" height="48" rx="4" fill="none" stroke="#ffd23f" stroke-width="2"/></svg>`

export const start = (root, next) => {
  root.innerHTML = `<main class="start"><h1>What do you primarily use?</h1><div class="choices">
    <button type="button" class="choice" data-ui="miro"><span class="shot">${miro}</span><strong>Miro</strong></button>
    <button type="button" class="choice" data-ui="strat"><span class="shot">${strat}</span><strong>StratSketch</strong></button>
  </div></main>`
  root.onclick = e => {
    const b = e.target.closest('[data-ui]')
    if (!b) return
    prefs.ui = b.dataset.ui
    b.classList.add('chosen')
    next()
  }
}
