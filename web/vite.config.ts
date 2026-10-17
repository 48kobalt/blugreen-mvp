/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Locally, /api goes to the Functions host (func start, port 7071). In Azure the Static Web
// App forwards /api to the linked Function App, so the site and the API share one origin.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:7071' },
  },
  test: { environment: 'jsdom' },
});
