import { useEffect, useRef } from 'react'
import { NAMES } from '../game/game.js'
import { getSettings } from './settings.js'

let audio

// Browsers keep the sound off until the person has pressed something on the page. from, to: Hz. wait, length: seconds.
function beep(from, to, wait, length) {
  audio ??= new AudioContext()
  audio.resume()
  const t = audio.currentTime + wait, tone = audio.createOscillator(), volume = audio.createGain()
  tone.type = 'triangle'
  tone.frequency.setValueAtTime(from, t)
  tone.frequency.exponentialRampToValueAtTime(to, t + length * 0.6)
  volume.gain.setValueAtTime(0.35, t)
  volume.gain.exponentialRampToValueAtTime(0.001, t + length)
  tone.connect(volume).connect(audio.destination)
  tone.start(t)
  tone.stop(t + length + 0.01)
}
const click = capture => beep(capture ? 210 : 320, 90, 0, 0.12)

// Nxe5+ -> "knight takes e 5, check"
export function spoken(san) {
  if (san.startsWith('O-O')) return (san.startsWith('O-O-O') ? 'castles queenside' : 'castles kingside') + end(san)
  const [, piece, from, takes, to, promoted] = san.match(/^([NBRQK]?)([a-h]?[1-8]?)(x?)([a-h][1-8])(?:=([NBRQ]))?/)
  const name = NAMES[piece.toLowerCase()], letters = text => text.split('').join(' ')
  return [name, from && letters(from), takes && 'takes', letters(to), promoted && `promotes to ${NAMES[promoted.toLowerCase()]}`].filter(Boolean).join(' ') + end(san)
}
const end = san => san.endsWith('#') ? ', checkmate' : san.endsWith('+') ? ', check' : ''

function say(text) {
  const words = Object.assign(new SpeechSynthesisUtterance(text), { lang: 'en-US' })
  speechSynthesis.cancel() // at 8x the moves come faster than the voice
  speechSynthesis.speak(words)
}

export function playMove(san, sound = getSettings().sound) {
  try {
    if (sound === 'click') click(san.includes('x'))
    if (sound === 'voice') say(spoken(san))
  } catch { /* no sound on this device */ }
}

// Calls the person back to the screen: the video has finished, or the board does not match.
const SIGNALS = { finished: ['Video finished', [[523, 523, 0, 0.25], [784, 784, 0.18, 0.4]]], lost: ['The board does not match', [[330, 330, 0, 0.25], [220, 220, 0.2, 0.4]]] }

export function useSignal(name, on) {
  useEffect(() => {
    const { sound } = getSettings()
    if (!on || sound === 'off') return
    const [text, notes] = SIGNALS[name]
    try { sound === 'voice' ? say(text) : notes.forEach(note => beep(...note)) } catch { /* no sound on this device */ }
  }, [on])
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
