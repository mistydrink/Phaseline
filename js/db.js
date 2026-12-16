let opening

const open = () => opening ??= new Promise((done, fail) => {
  const r = indexedDB.open('phaseline', 1)
  r.onupgradeneeded = () => {
    r.result.createObjectStore('boards', { keyPath: 'id' })
    r.result.createObjectStore('blobs')
    r.result.createObjectStore('versions', { autoIncrement: true }).createIndex('board', 'board')
  }
  r.onsuccess = () => done(r.result)
  r.onerror = () => fail(r.error)
})

const run = async (store, mode, fn) => {
  const db = await open()
  return new Promise((done, fail) => {
    const tx = db.transaction(store, mode)
    const r = fn(tx.objectStore(store))
    tx.oncomplete = () => done(r?.result)
    tx.onerror = tx.onabort = () => fail(tx.error)
  })
}

export const get = (store, key) => run(store, 'readonly', s => s.get(key))
export const all = store => run(store, 'readonly', s => s.getAll())
export const keys = store => run(store, 'readonly', s => s.getAllKeys())
export const put = (store, value, key) => run(store, 'readwrite', s => s.put(value, key))
export const drop = (store, key) => run(store, 'readwrite', s => s.delete(key))

export const versions = {
  add: value => run('versions', 'readwrite', s => s.add(value)),
  put: (value, key) => run('versions', 'readwrite', s => s.put(value, key)),
  get: key => run('versions', 'readonly', s => s.get(key)),
  keys: board => run('versions', 'readonly', s => s.index('board').getAllKeys(board)),
  async list(board) {
    const db = await open()
    return new Promise((done, fail) => {
      const out = []
      const r = db.transaction('versions').objectStore('versions').index('board').openCursor(board, 'prev')
      r.onerror = () => fail(r.error)
      r.onsuccess = () => {
        const c = r.result
        if (!c) return done(out)
        out.push({ key: c.primaryKey, t: c.value.t, label: c.value.label, by: c.value.by })
        c.continue()
      }
    })
  },
  async scan(fn) {
    const db = await open()
    return new Promise((done, fail) => {
      const r = db.transaction('versions').objectStore('versions').openCursor()
      r.onerror = () => fail(r.error)
      r.onsuccess = () => {
        if (!r.result) return done()
        fn(r.result.value)
        r.result.continue()
      }
    })
  },
  async trim(board, most) {
    const list = await this.keys(board)
    for (const key of list.slice(0, Math.max(0, list.length - most))) await drop('versions', key)
  }
}
