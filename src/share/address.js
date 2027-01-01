const PUBLIC = 'https://board2pgn.glzalomateo.dev' // the public copy of the app, which anybody can open

const isLocal = host => /^(localhost|127\.|\[::1\])/.test(host) || host.endsWith('.localhost')
const isPrivate = host => isLocal(host) || /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(host) || host.endsWith('.local')

// Where other people can open a copy of a game or a room. What is after the # is never sent to the server.
export const openOrigin = ({ hostname, origin } = location) => isPrivate(hostname) ? PUBLIC : origin

export const nice = room => `${room.slice(0, 3)} ${room.slice(3)}`
