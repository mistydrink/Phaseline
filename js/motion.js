import './a11y-account.js'

const system = matchMedia('(prefers-reduced-motion: reduce)')
export const calm = {
  get matches() {
    return system.matches || document.documentElement.classList.contains('calm')
  }
}
export const ease = 'cubic-bezier(.2,.8,.2,1)'

const run = (node, frames, time, fill = 'none') => {
  if (!node || calm.matches || !node.animate) return null
  return node.animate(frames, { duration: time, easing: ease, fill })
}

export const enter = (node, time = 180) => run(node, [{ opacity: 0, scale: 0.97 }, { opacity: 1, scale: 1 }], time)

export const leave = (node, time = 120, done = () => {}) => {
  let stopped = false
  const a = run(node, [{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.97 }], time, 'forwards')
  if (!a) queueMicrotask(() => { if (!stopped) done() })
  else a.finished.then(() => {
    if (stopped) return
    done()
    a.cancel()
  }, () => {})
  return {
    stop() {
      stopped = true
      a?.cancel()
    }
  }
}

export const fade = (node, time = 160) => run(node, [{ opacity: 0 }, { opacity: 1 }], time)

export const shift = fn => {
  if (calm.matches || !document.startViewTransition || document.hidden) return fn()
  return document.startViewTransition(fn).updateCallbackDone.catch(() => {})
}

export const later = (fn, ms) => {
  let timer
  const call = (...a) => {
    clearTimeout(timer)
    timer = setTimeout(() => fn(...a), ms)
  }
  call.cancel = () => clearTimeout(timer)
  return call
}
