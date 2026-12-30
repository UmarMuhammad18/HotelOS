import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const api = process.env.VITE_DEV_API ?? 'http://localhost:8080';

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.PORT ?? 5173),
    proxy: { '/api': api, '/ws': { target: api, ws: true } },
  },
  test: { environment: 'jsdom', globals: true, setupFiles: './src/test-setup.ts' },
});
