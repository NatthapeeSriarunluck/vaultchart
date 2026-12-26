import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

// The manifest does not say which modules a built file holds, so one with code of the candle chart in it says so in its name.
const named = ({ moduleIds }: { moduleIds: string[] }) => `assets/${moduleIds.some(id => id.includes('/src/candle/')) ? 'candle-' : ''}[name]-[hash].js`;

// Small files that every first screen needs go out as one: packed together they take 2.6 kB less than each by itself, and eight requests fewer.
const BASE = { name: 'base', test: /src.(data.(saved|store|names|periods)|app.place|figures.(Fig|format)|ds.(cx|Button|Figure|Say|Mark|Popover|Motion))\.tsx?$/ };
// The same for what many pages need and the first screen does not: seven files of a few hundred bytes each, 1 kB less together.
const SHARED = { name: 'shared', test: /src.(arrange|data.csv|charts.(away|size)|ds.(EmptyState|Logo)|pages.Csv)\.tsx?$/ };

// Builds into ../dist, which the Python server (scripts/py -m scripts.charts) serves.
// `npm run dev` gives hot reload and forwards /api and /auth to that server.
export default defineConfig({
  plugins: [react(), tailwind()],
  resolve: { alias: { 'use-sync-external-store/shim/index.js': 'react' } },      // what wouter brings for a React before 18, which has no useSyncExternalStore of its own: half a kB of the first screen
  build: {
    outDir: '../dist', emptyOutDir: true,
    manifest: true,      // dist/.vite/manifest.json, where scripts/charts/gate.py reads what the first screen loads
    rolldownOptions: { output: { entryFileNames: named, chunkFileNames: named, codeSplitting: { groups: [BASE, SHARED] } } },
  },
  // fixed host and port: the desktop app (scripts/charts/app.py --dev) opens this address
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8765', '/auth': 'http://127.0.0.1:8765' } },
});
