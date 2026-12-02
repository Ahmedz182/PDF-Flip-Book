import { defineConfig } from 'vite';
import path from 'node:path';

export default defineConfig({
  base: './',
  root: path.resolve(__dirname),
  publicDir: path.resolve(__dirname, 'public'),
  server: {
    port: 5173,
    open: false,
  },
  optimizeDeps: {
    exclude: ['pdfjs-dist'],
  },
});
