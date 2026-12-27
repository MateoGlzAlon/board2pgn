import { useEffect, useRef } from 'react'

// When the focused control disappears or gets disabled, the browser sends keyboard users back to the top of the page.
// This moves the focus to `target` instead.
export function useKeepFocus(target) {
  const last = useRef(null)
  useEffect(() => {
    const remember = e => { last.current = e.target }
    document.addEventListener('focusin', remember)
    return () => document.removeEventListener('focusin', remember)
  }, [])
  useEffect(() => {
    const el = last.current
    if (!el || (el.isConnected && !el.disabled)) return
    if (document.activeElement === document.body || document.activeElement === el) target.current?.focus({ preventScroll: true })
  })
}
