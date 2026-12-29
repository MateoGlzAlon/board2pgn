import { useEffect, useRef } from 'react'

// A native modal: Escape closes it and the focus goes back to the button that opened it.
export default function Dialog({ title, onClose, children }) {
  const dialog = useRef(null)
  useEffect(() => { if (!dialog.current.open) dialog.current.showModal() }, [])
  return (
    <dialog ref={dialog} aria-labelledby="dialog-title" onClose={onClose}
      onClick={e => { if (e.target === dialog.current) dialog.current.close() }}>
      <div className="dialog-body">
        <h2 id="dialog-title">{title}</h2>
        {children}
      </div>
    </dialog>
  )
}
