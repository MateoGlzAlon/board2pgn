const PUBLIC = 'https://board2pgn.glzalomateo.dev' // the public copy of the app, which anybody can open

const isLocal = host => /^(localhost|127\.|\[::1\])/.test(host) || host.endsWith('.localhost')
const isPrivate = host => isLocal(host) || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(host) || host.endsWith('.local')

// Where other people can open a copy of a game. The game is after the #, which browsers never send to the server.
export const copyOrigin = ({ hostname, origin } = location) => isPrivate(hostname) ? PUBLIC : origin

// Where other devices find the room, or null if only this computer can open this page. `address`: what the relay knows.
export const roomOrigin = (address, { hostname, origin } = location) => isLocal(hostname) ? address : origin

export const nice = room => `${room.slice(0, 3)} ${room.slice(3)}`
