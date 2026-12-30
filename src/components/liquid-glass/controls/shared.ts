'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { glassPrefs } from '../../../glass/prefs'
import { glassFailure } from './glass/failure'

/** True when the control has to be plain DOM: the performance mode, or no WebGL2 here. */
export function usePlainControl() {
  const failed = useSyncExternalStore(glassFailure.watch, glassFailure.get, () => false)
  return failed || glassPrefs.lite()
}

/** Per-component theme override; omit it to follow the page (data-theme="dark" or class="dark"). */
export type Theme = 'light' | 'dark'

// Mirrors a prop into local state so a component stays interactive on the
// canvas without a handler, yet still follows the prop when it changes.
export function useSyncedState<T>(value: T, onChange?: (value: T) => unknown) {
  const [state, setState] = useState(value)
  const prop = useRef(value)
  prop.current = value
  useEffect(() => setState(value), [value])
  const update = (next: T) => {
    setState(next)
    const done = onChange?.(next)
    // A handler that saves (a promise): once it is through, show what is really stored.
    // A failed save leaves the prop as it was, and the control goes back to it.
    if (done instanceof Promise) {
      const settle = () => void setTimeout(() => setState(prop.current), 60)
      done.then(settle, settle)
    }
  }
  return [state, update] as const
}

export const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3291FF]'

// Tracks an element's border-box size (0 × 0 until mounted).
export function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setSize({ width: el.offsetWidth, height: el.offsetHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}
