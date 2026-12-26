import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

// The manifest does not say which modules a built file holds, so one with code of the candle chart in it says so in its name.
const named = ({ moduleIds }: { moduleIds: string[] }) => `assets/${moduleIds.some(id => id.includes('/src/candle/')) ? 'candle-' : ''}[name]-[hash].js`;

// Builds into ../dist, which the Python server (scripts/py -m scripts.charts) serves.
// `npm run dev` gives hot reload and forwards /api and /auth to that server.
export default defineConfig({
  plugins: [react(), tailwind()],
  build: {
    outDir: '../dist', emptyOutDir: true,
    manifest: true,      // dist/.vite/manifest.json, where scripts/charts/gate.py reads what the first screen loads
    rolldownOptions: { output: { entryFileNames: named, chunkFileNames: named } },
  },
  // fixed host and port: the desktop app (scripts/charts/app.py --dev) opens this address
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8765', '/auth': 'http://127.0.0.1:8765' } },
});
