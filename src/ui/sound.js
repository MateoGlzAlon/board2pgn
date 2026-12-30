import { useEffect, useRef } from 'react'
import { NAMES } from '../game/game.js'
import { getSettings } from './settings.js'

let audio

// Browsers keep the sound off until the person has pressed something on the page.
function click(capture) {
  audio ??= new AudioContext()
  audio.resume()
  const t = audio.currentTime, tone = audio.createOscillator(), volume = audio.createGain()
  tone.type = 'triangle'
  tone.frequency.setValueAtTime(capture ? 210 : 320, t)
  tone.frequency.exponentialRampToValueAtTime(90, t + 0.07)
  volume.gain.setValueAtTime(0.35, t)
  volume.gain.exponentialRampToValueAtTime(0.001, t + 0.12)
  tone.connect(volume).connect(audio.destination)
  tone.start(t)
  tone.stop(t + 0.13)
}

// Nxe5+ -> "knight takes e 5, check"
export function spoken(san) {
  if (san.startsWith('O-O')) return (san.startsWith('O-O-O') ? 'castles queenside' : 'castles kingside') + end(san)
  const [, piece, from, takes, to, promoted] = san.match(/^([NBRQK]?)([a-h]?[1-8]?)(x?)([a-h][1-8])(?:=([NBRQ]))?/)
  const name = NAMES[piece.toLowerCase()], letters = text => text.split('').join(' ')
  return [name, from && letters(from), takes && 'takes', letters(to), promoted && `promotes to ${NAMES[promoted.toLowerCase()]}`].filter(Boolean).join(' ') + end(san)
}
const end = san => san.endsWith('#') ? ', checkmate' : san.endsWith('+') ? ', check' : ''

function say(san) {
  const words = Object.assign(new SpeechSynthesisUtterance(spoken(san)), { lang: 'en-US' })
  speechSynthesis.cancel() // at 8x the moves come faster than the voice
  speechSynthesis.speak(words)
}

export function playMove(san, sound = getSettings().sound) {
  try {
    if (sound === 'click') click(san.includes('x'))
    if (sound === 'voice') say(san)
  } catch { /* no sound on this device */ }
}

// Sounds when the game gets longer, not when it is opened, undone or corrected.
export function useMoveSound(moves, game) {
  const before = useRef({ game, count: moves.length })
  useEffect(() => {
    const last = moves.at(-1), old = before.current
    if (old.game === game && moves.length > old.count && last.san) playMove(last.san)
    before.current = { game, count: moves.length }
  }, [moves, game])
}
