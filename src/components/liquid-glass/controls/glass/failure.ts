/** Whether the shared WebGL renderer could not start (no WebGL2): the controls then draw themselves as plain DOM. */
let failed = false
const watchers = new Set<() => void>()

export const glassFailure = {
  get: () => failed,
  watch(fn: () => void) {
    watchers.add(fn)
    return () => void watchers.delete(fn)
  },
  report() {
    if (failed) return
    failed = true
    for (const fn of watchers) fn()
  },
}
