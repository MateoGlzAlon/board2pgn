// Keeps the app working without a connection, once it has been used with one.
const CACHE = 'board2pgn-1', MOST = 60 // files; each new version of the app brings about 15 with other names

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('board2pgn-') && name !== CACHE) await caches.delete(name)
  await self.clients.claim()
})()))

async function keep(request, answer) {
  if (answer.status !== 200) return
  const cache = await caches.open(CACHE)
  await cache.put(request, answer)
  const old = await cache.keys()
  for (const one of old.slice(0, Math.max(0, old.length - MOST))) await cache.delete(one)
}

self.addEventListener('fetch', e => {
  const { request } = e, url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/live/') || request.headers.has('range')) return
  const fetched = () => fetch(request).then(answer => {
    e.waitUntil(keep(url.pathname === '/' ? '/' : request, answer.clone()).catch(() => {})) // the disk may be full
    return answer
  })
  // The names of these files change with their content, so the kept one is always right.
  if (url.pathname.startsWith('/assets/')) e.respondWith(caches.match(request).then(kept => kept ?? fetched()))
  // Anything else comes from the network, so that a new version shows at once.
  else e.respondWith(fetched().catch(async () => await caches.match(url.pathname === '/' ? '/' : request) ?? Response.error()))
})
