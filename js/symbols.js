export const affiliations = {
  friend: { name: 'Friendly', color: '#80e0ff' },
  hostile: { name: 'Hostile', color: '#ff8080' },
  neutral: { name: 'Neutral', color: '#aaffaa' },
  unknown: { name: 'Unknown', color: '#ffff80' }
}

export const units = {
  inf: { name: 'Infantry', cross: 'x' },
  mech: { name: 'Mechanized', cross: 'x', d: 'M-12-9H12a9 9 0 010 18H-12a9 9 0 010-18z' },
  motor: { name: 'Motorized', cross: 'x|' },
  recon: { name: 'Recon', cross: '/' },
  armor: { name: 'Armor', d: 'M-14-10H14a10 10 0 010 20H-14a10 10 0 010-20z' },
  arty: { name: 'Artillery', d: 'M0-6a6 6 0 100 12 6 6 0 000-12z', fill: true },
  mortar: { name: 'Mortar', d: 'M0 7V-14M-6-8L0-14 6-8M0 7a4 4 0 100 8 4 4 0 000-8z' },
  at: { name: 'Anti-tank', cross: '^' },
  aa: { name: 'Air defense', cross: 'n' },
  eng: { name: 'Engineer', d: 'M-15 9V-8H15V9M0-8V9' },
  med: { name: 'Medical', cross: '+' },
  sig: { name: 'Signals', cross: 'z' },
  sup: { name: 'Supply', cross: '_' },
  mnt: { name: 'Maintenance', d: 'M-18-6c8 0 8 12 0 12M18-6c-8 0-8 12 0 12M-12 0H12' },
  helo: { name: 'Rotary wing', d: 'M-16-9V9L16-9V9z', fill: true },
  air: { name: 'Fixed wing', d: 'M0 0c-5-8-18-8-18 0s13 8 18 0c5-8 18-8 18 0s-13 8-18 0z', fill: true },
  sof: { name: 'Special forces', text: 'SOF' },
  sniper: { name: 'Sniper', d: 'M-18-6H-5M18-6H5M0-10V8' },
  hq: { name: 'Headquarters', text: 'HQ' },
  any: { name: 'Unspecified' }
}

export const echelons = {
  none: 'None',
  team: 'Team',
  squad: 'Squad',
  section: 'Section',
  platoon: 'Platoon',
  company: 'Company',
  battalion: 'Battalion',
  regiment: 'Regiment',
  brigade: 'Brigade'
}

const frames = {
  friend: { d: 'M-33-22H33V22H-33z', x: 33, y: 22, top: -22 },
  hostile: { d: 'M0-36L36 0 0 36-36 0z', x: 18, y: 18, top: -36 },
  neutral: { d: 'M-27-27H27V27H-27z', x: 27, y: 27, top: -27 },
  unknown: { d: 'M-17-17C-17-39 17-39 17-17 39-17 39 17 17 17 17 39-17 39-17 17-39 17-39-17-17-17z', x: 17, y: 17, top: -34 }
}

const crosses = {
  x: (x, y) => `M${-x} ${-y}L${x} ${y}M${x} ${-y}L${-x} ${y}`,
  'x|': (x, y) => `M${-x} ${-y}L${x} ${y}M${x} ${-y}L${-x} ${y}M0 ${-y}V${y}`,
  '/': (x, y) => `M${-x} ${y}L${x} ${-y}`,
  '^': (x, y) => `M${-x} ${y}L0 ${-y} ${x} ${y}`,
  n: (x, y) => `M${-x} ${y}Q0 ${-y * 1.2} ${x} ${y}`,
  '+': (x, y) => `M0 ${-y}V${y}M${-x} 0H${x}`,
  z: (x, y) => `M${-x} ${-y}L0 ${y * 0.35} 0 ${-y * 0.35} ${x} ${y}`,
  _: (x, y) => `M${-x} ${y * 0.5}H${x}`
}

const dots = n => Array.from({ length: n }, (_, i) => `<circle cx="${(i - (n - 1) / 2) * 11}" cy="-8" r="4" fill="INK" stroke="#111" stroke-width="1.5"/>`).join('')
const bars = n => ['#111" stroke-width="6', 'INK" stroke-width="3'].map(s => `<path d="${Array.from({ length: n }, (_, i) => `M${(i - (n - 1) / 2) * 9}-15v12`).join('')}" stroke="${s}"/>`).join('')
const marks = {
  none: '',
  team: '<circle cy="-9" r="5.5" fill="none" stroke="INK" stroke-width="2.2"/><path d="M-6-2L6-16" stroke="INK" stroke-width="2.2"/>',
  squad: dots(1),
  section: dots(2),
  platoon: dots(3),
  company: bars(1),
  battalion: bars(2),
  regiment: bars(3),
  brigade: '<path d="M-6-14L6-2M6-14L-6-2" stroke="INK" stroke-width="3"/>'
}

export const symbolBody = ({ unit = 'inf', aff = 'friend', ech = 'none', color, ink = '#fff' }) => {
  const f = frames[aff]
  const u = units[unit]
  const inner = [
    u.cross && `<path d="${crosses[u.cross](f.x, f.y)}" fill="none"/>`,
    u.d && `<path d="${u.d}" fill="${u.fill ? '#111' : 'none'}"/>`,
    u.text && `<text y="7" text-anchor="middle" font-size="19" font-weight="700" fill="#111" stroke="none">${u.text}</text>`
  ].filter(Boolean).join('')
  return `<g stroke="#111" stroke-width="2.6" stroke-linejoin="round"><path d="${f.d}" fill="${color || affiliations[aff].color}"/>${inner}</g><g transform="translate(0 ${f.top})">${marks[ech].replaceAll('INK', ink)}</g>`
}

export const symbolBounds = aff => ({ x: aff === 'friend' ? 33 : aff === 'neutral' ? 27 : 36, y: aff === 'friend' ? 22 : aff === 'neutral' ? 27 : 36 })

export const symbolIcon = (spec, size = 44) =>
  `<svg width="${size}" height="${size * 0.8}" viewBox="-42 -54 84 94" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${symbolBody(spec)}</svg>`
