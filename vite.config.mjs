import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const target = `http://localhost:${process.env.PORT || 8787}`;
export default defineConfig({
  root: 'client',
  // Relative asset URLs + <base href> (injected by the server) let the app run under a path prefix (Home Assistant ingress).
  base: './',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: {
    port: 5173,
    proxy: { '/api': { target, changeOrigin: false }, '/oauth': { target } },
  },
});
