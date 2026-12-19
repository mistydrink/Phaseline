import { account, keep, current, forget } from './prefs.js'
import { prefs } from './store.js'
import { icon } from './icons.js'

async function post(action, fields = {}) {
  const me = await account()
  if (!me) throw Error('Account unavailable')
  const response = await fetch('/api/account', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-phaseline-csrf': me.csrf },
    body: JSON.stringify({ action, ...fields })
  })
  if (!response.ok && !(response.status === 401 && action.startsWith('logout'))) throw Error('Account request failed')
  return me.id
}

export async function logout(action, fields) {
  const id = await post(action, fields)
  if (action === 'delete') forget(id)
  location.replace('/login')
}

function confirm(title, action, username) {
  const dialog = document.createElement('dialog')
  dialog.className = 'dialog small account-confirm'
  dialog.setAttribute('aria-labelledby', 'confirm-title')
  dialog.innerHTML = '<form method="dialog"><h2 id="confirm-title"></h2><div class="account-actions"><button type="button">Cancel</button><button value="yes"></button></div></form>'
  dialog.querySelector('h2').textContent = title
  const accept = dialog.querySelector('[value=yes]')
  accept.textContent = action
  dialog.querySelector('button').onclick = () => dialog.close()
  if (username) {
    const label = document.createElement('label')
    label.className = 'account-field'
    label.textContent = 'Type ' + username
    const input = document.createElement('input')
    input.autocomplete = 'off'
    input.spellcheck = false
    input.oninput = () => { accept.disabled = input.value !== username }
    accept.disabled = true
    label.append(input)
    dialog.querySelector('h2').after(label)
  }
  document.body.append(dialog)
  dialog.showModal()
  return new Promise(resolve => {
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue === 'yes' && !accept.disabled)
    }
  })
}

const clean = value => value.replace(/\p{Cc}/gu, '').trim()
const valid = value => value.length && [...value].length <= 32

function bind(form, profile) {
  const button = form.querySelector('.account-save')
  const status = form.querySelector('.account-status')
  const input = form.elements.namedItem('name')
  const read = () => {
    if (profile) return { name: clean(input.value) }
    const data = new FormData(form)
    return { board: data.get('board'), ui: data.get('ui'), hints: data.has('hints'), calm: data.has('calm') }
  }
  let initial = JSON.stringify(read())
  const refresh = () => {
    const value = read()
    const changed = JSON.stringify(value) !== initial
    form.dataset.dirty = changed ? '1' : '0'
    button.disabled = !changed || !!form.inert || (profile && !valid(value.name))
  }
  if (input) {
    input.removeAttribute('maxlength')
    input.onblur = () => {
      input.value = clean(input.value)
      const bad = !valid(input.value)
      input.setAttribute('aria-invalid', String(bad))
      status.textContent = bad ? 'Use 1 to 32 characters' : ''
      refresh()
    }
  }
  form.addEventListener('input', event => {
    event.stopPropagation()
    input?.removeAttribute('aria-invalid')
    status.textContent = ''
    refresh()
  })
  form.onsubmit = async event => {
    event.preventDefault()
    event.stopPropagation()
    refresh()
    if (button.disabled) return
    const value = read()
    form.inert = true
    button.disabled = true
    status.textContent = 'Saving'
    try {
      const id = await post(profile ? 'profile' : 'prefs', profile ? value : { prefs: value })
      const made = keep(id, { ...current(), ...value })
      if (profile) prefs.name = input.value = made.name = value.name
      else prefs.ui = value.ui
      initial = JSON.stringify(value)
      status.textContent = 'Saved'
      dispatchEvent(new CustomEvent('phaseline:prefs', { detail: made }))
    } catch {
      status.textContent = 'Save failed. Try again'
    } finally {
      form.inert = false
      refresh()
    }
  }
  refresh()
}

async function copy(button) {
  let status = button.nextElementSibling
  if (!status) {
    status = document.createElement('span')
    status.className = 'account-copy-status'
    status.setAttribute('role', 'status')
    button.after(status)
  }
  clearTimeout(button.resetIcon)
  try {
    await navigator.clipboard.writeText(button.dataset.copy)
    button.innerHTML = icon('check', 16)
    status.textContent = 'Copied'
    button.resetIcon = setTimeout(() => {
      button.innerHTML = icon('copy', 16)
      status.textContent = ''
    }, 1200)
  } catch {
    status.textContent = 'Try again'
  }
}

const forms = new WeakMap()

export function enhance(dialog) {
  if (!dialog) return
  const pane = dialog.querySelector('[data-pane=profile]')
  const options = dialog.querySelector('[data-pane=prefs] form')
  const field = options.querySelector('input[name=name]')?.closest('label')
  let profile = forms.get(dialog)
  if (field) {
    if (!profile || profile.dataset.dirty !== '1') {
      profile = document.createElement('form')
      profile.className = 'account-form'
      profile.append(field, options.querySelector('.account-actions').cloneNode(true))
      profile.elements.namedItem('name').value = prefs.name || field.querySelector('input').value
      bind(profile, true)
    } else field.remove()
    bind(options, false)
  }
  pane.append(profile)
  if (forms.has(dialog)) {
    forms.set(dialog, profile)
    return
  }
  forms.set(dialog, profile)
  const discard = async () => {
    if (dialog.querySelector('form[inert],.account-danger[inert]')) return false
    return !dialog.querySelector('form[data-dirty="1"]') || await confirm('Discard changes?', 'Discard')
  }
  const close = async () => { if (await discard()) dialog.close() }
  dialog.oncancel = event => {
    event.preventDefault()
    close()
  }
  dialog.addEventListener('click', async event => {
    const button = event.target.closest('[data-copy],[data-do],.account-close')
    if (!button && event.target !== dialog) return
    event.stopImmediatePropagation()
    if (!button || button.matches('.account-close')) return close()
    if (button.hasAttribute('data-copy')) return copy(button)
    if (!await discard()) return
    const action = button.dataset.do === 'revoke' ? 'logout-all' : button.dataset.do
    const status = dialog.querySelector('[data-pane=security] .account-status')
    const controls = button.parentElement
    controls.inert = true
    status.textContent = ''
    try {
      const fields = {}
      if (action === 'delete') {
        const me = await account()
        if (!me?.username) throw Error('Missing username')
        if (!await confirm('Delete account?', 'Delete account', me.username)) return
        fields.username = me.username
      }
      await logout(action, fields)
    } catch {
      status.textContent = 'Request failed. Try again'
    } finally {
      controls.inert = false
    }
  }, true)
}
