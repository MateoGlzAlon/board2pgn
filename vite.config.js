import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'

const fakeDetector = {
  name: 'fake-detector',
  enforce: 'pre',
  resolveId: id => id === './reader.js' ? fileURLToPath(new URL('test/fake-detector.js', import.meta.url)) : null,
}

export default defineConfig(({ mode }) => ({
  build: { target: ['es2023', 'safari16'] }, // newer targets write media queries that Safari 16.0 to 16.3 ignore
  plugins: [react(), mode === 'phone' && basicSsl(), mode === 'fake' && fakeDetector],
  worker: { format: 'es', plugins: () => [mode === 'fake' && fakeDetector] },
}))
