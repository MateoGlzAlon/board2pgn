import { useState } from 'react'
import { nice } from '../share/address.js'
import Icon from '../ui/Icon.jsx'
import { cleanRoom, newRoom } from './live.js'

// The part of the first screen about rooms. `room`: the one where this board will be shown.
export default function Rooms({ room, names, onNames, onLeave }) {
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState(false)
  const enter = code => { location.hash = `room=${code}` }
  const name = id => ({ value: names[id], onChange: e => onNames({ ...names, [id]: e.target.value }), autoComplete: 'off', placeholder: 'Name (optional)', maxLength: 40 })
  if (room) {
    return (
      <section id="rooms" data-joined>
        <h3>Your next game will be shown in room {nice(room)}</h3>
        <p>Use the camera or open a video. The room sees the moves, the names, the date and the result, never the video.</p>
        <div className="fields">
          <label>White <input id="next-white" {...name('white')} /></label>
          <label>Black <input id="next-black" {...name('black')} /></label>
        </div>
        <div className="row">
          <button id="see-room" onClick={() => enter(room)}><Icon name="boards" />See the room</button>
          <button id="leave-room" className="quiet" onClick={onLeave}>Leave the room</button>
        </div>
      </section>
    )
  }
  return (
    <section id="rooms">
      <h3>Watch together</h3>
      <p>Open a room on a screen that everybody sees. Each phone scans its code to follow the games, or to add its own board.</p>
      <div className="row">
        <button id="new-room" onClick={() => enter(newRoom())}><Icon name="boards" />Open a room</button>
        <form className="row" onSubmit={e => {
          e.preventDefault()
          const code = cleanRoom(text)
          if (code) enter(code)
          else setWrong(true)
        }}>
          <input id="room-text" aria-label="Code of a room" placeholder="Code" autoComplete="off" autoCapitalize="characters" spellCheck="false" maxLength="12" size="8"
            aria-invalid={wrong || undefined} aria-describedby={wrong ? 'room-wrong' : undefined} value={text} onChange={e => { setText(e.target.value); setWrong(false) }} />
          <button id="enter-room">Join</button>
        </form>
      </div>
      {wrong && <p id="room-wrong" role="alert">A code has six letters and numbers, such as ABC 234.</p>}
    </section>
  )
}
