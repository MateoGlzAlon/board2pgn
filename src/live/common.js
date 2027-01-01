const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // none that look like another

const pick = (letters, n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => letters[x % 32]).join('')
export const newRoom = () => pick(LETTERS, 6)
export const newKey = n => pick('abcdefghijklmnopqrstuvwxyz234567', n)

// The room code that a person typed, or null if it cannot be one.
export function cleanRoom(text) {
  const code = String(text ?? '').replace(/[\s\p{Pd}]/gu, '').toUpperCase()
  return /^[A-HJ-NP-Z2-9]{6}$/.test(code) ? code : null
}

export const EVERY = 20_000 // ms between two signs of life, also the longest wait after a failure
export const waitAfter = fails => Math.min(1000 * 2 ** (fails - 1), EVERY)

// Timers sleep in a hidden page and a locked phone loses its connections, so both are checked on the way back.
export function onWake(run) {
  const visible = () => { if (document.visibilityState === 'visible') run() }
  globalThis.document?.addEventListener('visibilitychange', visible)
  globalThis.addEventListener?.('online', run)
  return () => {
    globalThis.document?.removeEventListener('visibilitychange', visible)
    globalThis.removeEventListener?.('online', run)
  }
}
