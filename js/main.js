import { prefs, boards } from './store.js'
import { start } from './start.js'
import { home } from './home.js'
import { editor } from './editor.js'

const root = document.getElementById('root')
let leave = null

const route = () => {
  leave?.()
  leave = null
  root.onclick = null
  for (const d of document.querySelectorAll('dialog')) d.close()
  const [page, id] = location.hash.replace(/^#\/?/, '').split('/')
  if (!prefs.ui) return start(root)
  if (page === 'b' && boards.get(id)) leave = editor(root, boards.get(id))
  else home(root)
}

addEventListener('hashchange', route)
route()
