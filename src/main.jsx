import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { forgetOldGame, renameSaved } from './game/game.js'
import { cleanRoom } from './live/live.js'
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
if (import.meta.env.PROD) navigator.serviceWorker?.register('/sw.js').catch(() => {}) // not with a self-signed certificate
createRoot(document.getElementById('root')).render(<StrictMode><Page /></StrictMode>)
