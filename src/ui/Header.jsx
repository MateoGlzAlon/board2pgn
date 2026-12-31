import { useState } from 'react'
import Dialog from './Dialog.jsx'
import Icon from './Icon.jsx'
import Settings from './Settings.jsx'

export default function Header({ children }) {
  const [open, setOpen] = useState(false)
  return (
    <header>
      <h1 translate="no">Board2PGN</h1>
      <div className="row">
        <button id="open-settings" aria-label="Settings" title="Settings" onClick={() => setOpen(true)}><Icon name="settings" /></button>
        {children}
      </div>
      {open && <Dialog closable title="Settings" onClose={() => setOpen(false)}><Settings /></Dialog>}
    </header>
  )
}
