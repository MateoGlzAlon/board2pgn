import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'

const fakeDetector = {
  name: 'fake-detector',
  enforce: 'pre',
  resolveId: id => id === './detector.js' ? fileURLToPath(new URL('test/fake-detector.js', import.meta.url)) : null,
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'phone' && basicSsl(), mode === 'fake' && fakeDetector],
  worker: { plugins: () => [mode === 'fake' && fakeDetector] },
}))
