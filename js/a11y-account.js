const html = document.documentElement
const system = matchMedia('(prefers-reduced-motion: reduce)')
const sync = () => html.classList.toggle('calm', system.matches || html.dataset.motion === 'reduce')
new MutationObserver(sync).observe(html, { attributes: true, attributeFilter: ['data-motion'] })
system.addEventListener('change', sync)
sync()

const trigger = () => document.querySelector('.account-trigger[aria-expanded=true]')

document.addEventListener('pointerdown', event => {
  const button = trigger()
  if (!button || event.target.closest('.account-trigger,.account-menu')) return
  button.focus({ preventScroll: true })
  if (!event.target.closest('button,input,textarea,select,a,[tabindex],[contenteditable]')) event.preventDefault()
}, true)

document.addEventListener('keydown', event => {
  const menu = event.target.closest?.('.account-menu')
  if (menu && event.key === 'Tab') {
    event.preventDefault()
    trigger()?.focus({ preventScroll: true })
  }
  if (menu && event.key === ' ' && event.target.matches('a')) {
    event.preventDefault()
    event.target.click()
  }
  const dialog = event.target.closest?.('.account-dialog,.account-confirm')
  if (!dialog || event.key !== 'Tab') return
  const items = [...dialog.querySelectorAll('button,input,a[href],[tabindex]')]
    .filter(node => node.tabIndex >= 0 && !node.disabled && node.getClientRects().length)
  if (!items.length) return
  const first = items[0]
  const last = items.at(-1)
  if (event.shiftKey ? event.target === first : event.target === last) {
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next.focus()
  }
}, true)

for (const type of ['keydown', 'keyup', 'paste', 'cut', 'copy']) {
  document.addEventListener(type, event => {
    if (event.target.closest?.('.account-trigger,.account-menu,.account-dialog,.account-confirm')) event.stopPropagation()
  })
}

document.addEventListener('click', async event => {
  const button = event.target.closest?.('.account-menu [data-go=out]')
  if (!button) return
  event.stopPropagation()
  button.disabled = true
  try {
    const { logout } = await import('./account-forms.js')
    await logout('logout')
  } catch {
    button.disabled = false
    button.querySelector('span').textContent = 'Retry sign out'
    button.focus()
  }
}, true)
