import { prefs, boards, ready, blank } from './store.js'
import { start } from './start.js'
import { home } from './home.js'
import { editor, prepare } from './editor.js'
import { nameDialog } from './dialogs.js'
import { sweep } from './assets.js'
import { versions } from './db.js'
import { calm } from './motion.js'

const root = document.getElementById('root')
let session = null

const swap = async (kind, fn) => {
  if (calm.matches || !document.startViewTransition || !root.firstChild || document.hidden) return fn()
  document.documentElement.dataset.go = kind
  const t = document.startViewTransition(fn)
  t.finished.catch(() => {}).finally(() => { delete document.documentElement.dataset.go })
  await t.updateCallbackDone.catch(() => {})
}

const join = async (id, key) => {
  const mine = (await boards.all()).find(b => b.live?.id === id)
  if (mine) {
    if (key && !mine.live.key) {
      mine.live.key = key
      await boards.save(mine)
    }
    return location.replace(`#/b/${mine.id}`)
  }
  if (!prefs.name) await nameDialog()
  const made = { ...blank(), id: `live-${id}`, title: 'Loading', live: { id, key } }
  await boards.save(made)
  location.replace(`#/b/${made.id}`)
}

const route = async () => {
  await Promise.all([ready(), prepare()])
  const [page, id, image] = location.hash.replace(/^#\/?/, '').split('/')
  if (session && page === 'b' && session.id === id) return session.look(image)
  for (const d of document.querySelectorAll('dialog')) d.close()
  const last = session
  session = null
  if (!prefs.ui) return swap('fade', () => start(root, route))
  if (page === 'join' && /^[a-z0-9]{12}$/.test(id)) return join(id, /^[a-z0-9]{24}$/.test(image) ? image : undefined)
  const board = page === 'b' && await boards.get(id)
  await swap(board ? 'in' : 'out', async () => {
    const saved = last?.leave()
    root.onclick = null
    if (board) session = editor(root, board, image)
    else {
      await saved
      await home(root)
    }
  })
}

addEventListener('hashchange', route)
route().then(async () => {
  const used = new Set()
  for (const b of await boards.all()) for (const i of b.items) {
    used.add(i.src?.replace('asset:', ''))
    used.add(i.height)
  }
  await versions.scan(v => { for (const m of v.data.matchAll(/"(?:src":"asset:|height":")([a-z0-9]+)/g)) used.add(m[1]) }).catch(() => {})
  if (!session) sweep(used).catch(() => {})
})
