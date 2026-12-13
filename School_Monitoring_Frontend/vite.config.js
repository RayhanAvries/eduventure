import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Dev server Portal Nino & Nina Adventure.
 *
 * Proxy /api ke School_Monitoring_Backend (:3100) agar cookie sesi guru
 * tetap same-origin di peramban saat pengembangan.
 */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': {
        target: process.env.VITE_BACKEND_URL || 'http://localhost:3100',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        // React dipisah sendiri; grafik (recharts) ikut halaman yang memakainya saja,
        // supaya ponsel tidak mengunduhnya saat membuka aplikasi.
        manualChunks(id) {
          if (/node_modules[\/](react|react-dom|scheduler)[\/]/.test(id)) return 'react';
          return undefined;
        },
      },
    },
    chunkSizeWarningLimit: 700,
  },
});
