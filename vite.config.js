import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import liveRelay from './server/vite-plugin.js'

const fakeDetector = {
  name: 'fake-detector',
  enforce: 'pre',
  resolveId: id => id === './detector.js' ? fileURLToPath(new URL('test/app/fake-detector.js', import.meta.url)) : null,
}

export default defineConfig(({ mode }) => ({
  build: { target: ['es2023', 'safari16'] }, // newer targets write media queries that Safari 16.0 to 16.3 ignore
  plugins: [react(), liveRelay(), mode === 'phone' && basicSsl(), mode === 'fake' && fakeDetector],
  optimizeDeps: { include: ['onnxruntime-web/wasm'] }, // only the worker uses it: found late, it would reload the page in the middle of a game
  worker: { format: 'es', plugins: () => [mode === 'fake' && fakeDetector] },
}))
