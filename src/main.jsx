import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { forgetOldGame, renameSaved } from './game/game.js'
import './style.css'

renameSaved()
forgetOldGame(import.meta.env.VITE_DEPROVISIONED)
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)
