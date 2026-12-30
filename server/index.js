import { createServer } from 'node:http'
import { createRelay } from './relay.js'

const { PORT = 8090, LAN_IP, HTTPS_PORT = 8443 } = process.env
const relay = createRelay({ address: LAN_IP ? `https://${LAN_IP}:${HTTPS_PORT}` : null })
const server = createServer((req, res) => relay(req, res)).listen(PORT, () => console.log(`Live relay on port ${server.address().port}`))

process.on('SIGTERM', () => {
  relay.close() // the server waits for the streams to end
  server.close()
})
