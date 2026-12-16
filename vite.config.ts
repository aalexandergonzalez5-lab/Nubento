import { defineConfig } from 'vite';

export default defineConfig({
  server: { proxy: { '/api': 'http://localhost:8787' } },
  preview: { proxy: { '/api': 'http://localhost:8787' } },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1200, // maplibre-gl es grande; se importa dinámicamente en su propio chunk cacheable
  },
});
