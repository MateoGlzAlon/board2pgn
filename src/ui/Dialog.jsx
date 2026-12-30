import { useEffect, useRef } from 'react'
import Icon from './Icon.jsx'

// A native modal: Escape, or a press outside, closes it and the focus goes back to the button that opened it.
export default function Dialog({ title, onClose, closable, children }) {
  const dialog = useRef(null)
  useEffect(() => { if (!dialog.current.open) dialog.current.showModal() }, [])
  return (
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={onClose}
      onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
      <div className="dialog-body">
        <h2 id="dialog-title">{title}</h2>
        {closable && <button type="button" className="quiet close" aria-label="Close" onClick={() => dialog.current.close()}><Icon name="close" /></button>}
        {children}
      </div>
    </dialog>
  )
}
