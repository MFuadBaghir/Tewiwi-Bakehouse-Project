import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Saat pengembangan, permintaan /api diteruskan ke backend agar tidak perlu mengatur CORS di browser.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': process.env.VITE_PROXY_TARGET ?? 'http://localhost:4000',
    },
  },
});
