import { createRelay } from './relay.js'

// The live relay inside `vite` and `vite preview`, so that they need no other server.
export default function liveRelay() {
  const add = server => {
    const relay = createRelay({ address: () => server.resolvedUrls?.network[0]?.replace(/\/$/, '') ?? null }) // known once it listens
    server.middlewares.use(relay)
    server.httpServer?.once('close', relay.close)
  }
  return { name: 'live-relay', configureServer: add, configurePreviewServer: add }
}
