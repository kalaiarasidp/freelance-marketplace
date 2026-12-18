import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Proxy API calls to the Express server during development
// so the client never hard-codes the backend port.
const apiTarget = process.env['DEV_API_TARGET'] ?? 'http://localhost:4000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/socket.io': {
        target: apiTarget,
        ws: true,
      },
    },
  },
});
