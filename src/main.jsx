import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { forgetOldGame, renameSaved } from './game/game.js'
import { cleanRoom } from './live/common.js'
import { resumeRoom } from './live/peer.js'
import Room, { Copy } from './live/Room.jsx'
import { applyTheme } from './ui/settings.js'
import './style.css'

// The part after the # chooses the page, because a static server only knows one address.
function Page() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const onHash = () => setHash(location.hash)
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])
  const [, kind, value] = hash.match(/^#(room|game)=(.+)/) ?? []
  const room = kind === 'room' && cleanRoom(value)
  if (room) return <Room key={room} room={room} />
  if (kind === 'game') return <Copy key={value} hash={value} />
  return <App />
}

renameSaved()
forgetOldGame(import.meta.env.VITE_DEPROVISIONED)
applyTheme()
resumeRoom(location.hash)
// A file dropped by mistake would open instead of the app, in the middle of a game.
for (const type of ['dragover', 'drop']) addEventListener(type, e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() })
// On localhost the app would still open after `make deprovision`.
if (import.meta.env.PROD && location.hostname !== 'localhost') navigator.serviceWorker?.register('/sw.js').catch(() => {}) // not with a self-signed certificate
createRoot(document.getElementById('root')).render(<StrictMode><Page /></StrictMode>)
