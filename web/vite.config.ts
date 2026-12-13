/// <reference types="vitest/config" />
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * SEC-01: the Content-Security-Policy in public/staticwebapp.config.json names the sign-in host as
 * __AUTH_HOST__. Each build fills it in from VITE_AUTH_AUTHORITY (web/.env.<mode>), so Dev and Prod
 * each allow only their own External ID tenant. A build without one leaves no sign-in host.
 */
function authHostInCsp(mode: string): Plugin {
  let outDir = 'dist';
  return {
    name: 'blugreen-csp-auth-host',
    apply: 'build',
    configResolved(c) {
      outDir = path.resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      const file = path.join(outDir, 'staticwebapp.config.json');
      const authority = loadEnv(mode, process.cwd(), 'VITE_').VITE_AUTH_AUTHORITY;
      const host = authority ? new URL(authority).host : '';
      const text = readFileSync(file, 'utf8');
      const filled = host
        ? text.replaceAll('__AUTH_HOST__', host)
        : text.replaceAll(' https://__AUTH_HOST__', '').replace('frame-src;', "frame-src 'none';");
      writeFileSync(file, filled);
    },
  };
}

// Locally, /api goes to the Functions host (func start, port 7071). In Azure the Static Web
// App forwards /api to the linked Function App, so the site and the API share one origin.
export default defineConfig(({ mode }) => ({
  plugins: [react(), authHostInCsp(mode)],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:7071' },
  },
  test: { environment: 'jsdom' },
}));
