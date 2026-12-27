import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'

const doble = {
  name: 'detector-doble',
  enforce: 'pre',
  resolveId: id => id === './detector.js' ? fileURLToPath(new URL('test/detector-doble.js', import.meta.url)) : null,
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === 'movil' && basicSsl(), mode === 'doble' && doble],
}))
