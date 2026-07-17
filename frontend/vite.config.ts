/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    // Default to node; component tests opt into jsdom via a per-file
    // `// @vitest-environment jsdom` pragma. The .test.tsx glob is required or
    // JSX component tests (AppSheet, AgentSheet) are silently never collected.
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      // WebSocket proxy for collaborative editing
      '/plans': {
        target: 'http://localhost:3000',
        changeOrigin: true,
        ws: true,
        // Bypass non-WebSocket requests so they fall through to the SPA
        bypass: (req) => {
          const upgrade = req.headers.upgrade
          if (upgrade && upgrade.toLowerCase() === 'websocket') {
            return undefined // let proxy handle it
          }
          return req.url // bypass → Vite serves SPA
        },
      },
    },
  },
})
