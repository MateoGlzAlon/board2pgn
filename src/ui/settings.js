import { useSyncExternalStore } from 'react'

const KEY = 'board2pgn-settings'
const DEFAULTS = { theme: 'system', sound: 'off' } // theme: system | light | dark. sound: off | click | voice
const listeners = new Set()
let settings = read()

function read() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY)) } } catch { return DEFAULTS }
}

export const getSettings = () => settings

export function setSetting(name, value) {
  settings = { ...settings, [name]: value }
  try { localStorage.setItem(KEY, JSON.stringify(settings)) } catch { /* it lasts until the page is closed */ }
  applyTheme()
  listeners.forEach(tell => tell())
}

export const useSettings = () => useSyncExternalStore(tell => { listeners.add(tell); return () => listeners.delete(tell) }, getSettings)

const dark = globalThis.matchMedia?.('(prefers-color-scheme: dark)')
dark?.addEventListener('change', () => applyTheme())

export function applyTheme() {
  const theme = settings.theme === 'system' ? dark?.matches ? 'dark' : 'light' : settings.theme
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name=theme-color]').content = theme === 'dark' ? '#13211b' : '#1d3a30'
}
