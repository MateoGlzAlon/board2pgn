import { useEffect, useRef } from 'react'

// While the person is `inside` a screen, the Back button of the browser or the phone leaves it, not the page.
// Returns what the button on the page has to do, so that both ways are the same.
export function useBack(inside, onBack) {
  const leave = useRef(onBack)
  leave.current = onBack
  useEffect(() => {
    if (!inside) return
    const { hash } = location // another one is another page, or a room to join
    if (!history.state?.inside) history.pushState({ inside: true }, '')
    const onPop = () => { if (!history.state?.inside && location.hash === hash) leave.current() }
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [inside])
  return () => history.state?.inside ? history.back() : leave.current()
}
