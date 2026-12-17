import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    // Large chunks are all lazy-loaded: the editor (CodeMirror, checking, characters) ~600 kB,
    // the family tree (React Flow) ~300 kB and whiteboards (Excalidraw) ~1.1 MB, each only when
    // first opened. Excalidraw also splits off its own on-demand chunks (e.g. text-to-diagram, up to
    // ~1.8 MB) that only load if that feature is used. The main bundle stays under 400 kB.
    chunkSizeWarningLimit: 2000,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8080',
      '/actuator': 'http://localhost:8080',
    },
  },
})
