import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'

// navigator.clipboard is missing on plain http pages.
async function copy(text) {
  try { return await navigator.clipboard.writeText(text) } catch { /* the old way */ }
  const box = Object.assign(document.createElement('textarea'), { value: text, readOnly: true })
  const dialog = document.querySelector('dialog[open]') ?? document.body // outside an open dialog nothing can be selected
  const focused = document.activeElement
  dialog.append(box)
  box.select()
  const ok = document.execCommand('copy')
  box.remove()
  focused?.focus()
  if (!ok) throw new Error('copy')
}

export default function CopyButton({ text, children, ...props }) {
  const [told, setTold] = useState(null)
  useEffect(() => {
    if (!told) return
    const timer = setTimeout(() => setTold(null), 2000)
    return () => clearTimeout(timer)
  }, [told])
  return (
    <button type="button" {...props} onClick={() => copy(typeof text === 'function' ? text() : text).then(() => setTold('Copied'), () => setTold('Cannot copy'))}>
      <Icon name={told === 'Copied' ? 'check' : 'copy'} /><span role="status">{told ?? children}</span>
    </button>
  )
}
