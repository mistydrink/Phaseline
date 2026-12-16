import { prefs } from './store.js'

const symbol = (x, y, c, hostile) => hostile
  ? `<path d="M${x} ${y - 15}l15 15-15 15-15-15z" fill="${c}" stroke="#111" stroke-width="1.5"/>`
  : `<path d="M${x - 16} ${y - 10}h32v20h-32zl32 20m0-20l-32 20" fill="${c}" stroke="#111" stroke-width="1.5"/>`
const plan = `<path d="M150 285C215 285 250 265 300 225" fill="none" stroke="#80e0ff" stroke-width="7"/><path d="M289 215l28-5-9 27z" fill="#80e0ff"/>${symbol(142, 285, '#80e0ff')}${symbol(350, 200, '#ff8080', true)}`
const cells = (x, y, cols, rows, size, gap, fill) => Array.from({ length: cols * rows }, (_, i) => `<rect x="${x + i % cols * (size + gap)}" y="${y + Math.floor(i / cols) * (size + gap)}" width="${size}" height="${size}" rx="3" fill="${fill}"/>`).join('')

const miro = `<svg viewBox="0 0 560 380" aria-hidden="true"><defs><pattern id="d" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#c9cdd2"/></pattern></defs><rect width="560" height="380" fill="#f1f2f4"/><rect width="560" height="380" fill="url(#d)"/><image href="assets/map.jpg" x="96" y="72" width="400" height="236" preserveAspectRatio="none"/>${plan}<rect x="402" y="246" width="62" height="62" fill="#ffe27a"/><g fill="#fff" stroke="#d5d8dc"><rect x="12" y="12" width="150" height="30" rx="7"/><rect x="12" y="84" width="34" height="210" rx="7"/><rect x="424" y="12" width="124" height="30" rx="7"/><rect x="452" y="338" width="96" height="30" rx="7"/><rect x="170" y="338" width="220" height="30" rx="7"/></g>${cells(20, 93, 1, 8, 18, 7, '#c3c8ce')}${cells(22, 20, 1, 1, 14, 0, '#17191b')}<rect x="44" y="24" width="72" height="7" rx="3" fill="#8b929a"/><rect x="484" y="18" width="56" height="18" rx="5" fill="#17191b"/><g fill="#c3c8ce"><rect x="180" y="346" width="60" height="14" rx="4"/><rect x="250" y="346" width="60" height="14" rx="4"/><rect x="320" y="346" width="60" height="14" rx="4"/></g></svg>`
const strat = `<svg viewBox="0 0 560 380" aria-hidden="true"><rect width="560" height="380" fill="#111315"/><image href="assets/map.jpg" x="112" y="66" width="346" height="250" preserveAspectRatio="xMidYMid slice"/>${plan}<path d="M0 0h560v28H0z" fill="#26292c"/><path d="M0 28h112v352H0zM458 28h102v352H458z" fill="#1e2123"/><rect x="10" y="10" width="36" height="8" rx="3" fill="#72787e"/><rect x="54" y="10" width="36" height="8" rx="3" fill="#72787e"/><rect x="124" y="9" width="90" height="10" rx="3" fill="#f2f3f3"/><g><rect x="10" y="38" width="15" height="15" rx="3" fill="#fff"/><rect x="29" y="38" width="15" height="15" rx="3" fill="#ff5a5a"/><rect x="48" y="38" width="15" height="15" rx="3" fill="#80e0ff"/><rect x="67" y="38" width="15" height="15" rx="3" fill="#aaffaa"/><rect x="86" y="38" width="15" height="15" rx="3" fill="#ffd23f"/></g>${cells(10, 66, 4, 4, 19, 5, '#3a3f43')}<path d="M0 172h112v20H0zM0 290h112v20H0zM458 28h102v20H458zM458 122h102v20H458z" fill="#2e3235"/><rect x="10" y="352" width="92" height="18" rx="4" fill="#111315"/><g fill="#3a3f43"><rect x="470" y="154" width="78" height="48" rx="4" stroke="#ffd23f" stroke-width="2"/><rect x="470" y="212" width="78" height="48" rx="4"/><rect x="470" y="270" width="78" height="48" rx="4"/></g></svg>`

export const start = root => {
  root.innerHTML = `<main class="start"><h1>What do you primarily use?</h1><div class="choices">
    <button type="button" class="choice light" data-ui="miro"><span class="shot">${miro}</span><strong>Miro</strong></button>
    <button type="button" class="choice dark" data-ui="strat"><span class="shot">${strat}</span><strong>StratSketch</strong></button>
  </div></main>`
  root.onclick = e => {
    const b = e.target.closest('[data-ui]')
    if (!b) return
    prefs.ui = b.dataset.ui
    dispatchEvent(new HashChangeEvent('hashchange'))
  }
}
