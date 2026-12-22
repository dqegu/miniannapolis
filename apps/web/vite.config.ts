import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // drei's stats-gl ships its own copy of three; always use the app's.
  resolve: { dedupe: ['three'] },
  server: {
    host: true, // reachable from the phone on the same Wi-Fi
    port: 5173,
    proxy: { '/api': 'http://localhost:8787' },
  },
});
