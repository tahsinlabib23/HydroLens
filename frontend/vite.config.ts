import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Backend started by start-local.ps1 listens on 8000 by default.
// Override with e.g. `$env:CANALWATCH_API_PORT = '8022'; npm run dev`.
const apiTarget = `http://127.0.0.1:${process.env.CANALWATCH_API_PORT || '8000'}`;
const proxied = { target: apiTarget, changeOrigin: true };

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': proxied,
      '/bangladesh-map.js': proxied,
      '/guide': proxied,
      '/glofas-cell-review': proxied,
      '/forecast-skill': proxied,
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
});
