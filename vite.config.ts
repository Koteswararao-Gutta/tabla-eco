import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { alias: { '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)) } },
  server: { port: 5173 },
  // The list of every built file; the service worker reads it to keep all screens' code for offline start-up.
  // Two pages: index.html (manager app, TVs, kitchen) and front/index.html (the front app's own page, so a phone
  // saves it to the Home Screen as the Front app; see the note in front/index.html).
  build: {
    // Same browsers as before the Vite 8 upgrade (its default only covers 2023+ browsers): older TV and phone browsers.
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    manifest: 'asset-manifest.json',
    rollupOptions: { input: { index: fileURLToPath(new URL('./index.html', import.meta.url)), front: fileURLToPath(new URL('./front/index.html', import.meta.url)) } },
  },
  // The tests build their times in the restaurant's time zone (india.test.ts covers a phone elsewhere).
  test: { include: ['src/**/*.test.ts'], env: { TZ: 'America/Phoenix' } },
} as never);
