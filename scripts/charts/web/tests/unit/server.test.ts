// The development server gives the app at every page address, like the two other servers (tests/charts/test_pages.py).
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';

let server: ViteDevServer, home = '';
beforeAll(async () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  server = await createServer({ root, configFile: root + 'vite.config.ts', logLevel: 'silent', server: { port: 0, strictPort: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  await server.listen();
  home = server.resolvedUrls!.local[0].replace(/\/$/, '');
}, 30_000);
afterAll(() => server.close());

const page = async (path: string) => { const r = await fetch(home + path, { headers: { accept: 'text/html,*/*' } }); return [r.status, (await r.text()).includes('<div id="root">')]; };

test.each(['/', '/holdings/allocation?p=Quality', '/markets/chart/META80.BK', '/markets/chart/EURUSD=X', '/markets/chart/EURUSD%3DX', '/markets/chart/^GSPC', '/markets/chart/%5EGSPC',
  '/markets/chart/BTC-USD', '/markets/chart/DEMOEQ.BKFUND', '/h/BRK-B', '/h/META80.BK', '/h/EURUSD=X', '/h/^GSPC', '/h/%5EGSPC', '/reviews', '/no/such/page', '/portfolio', '/watchlist'])('%s gives the app', async path => {
  expect(await page(path)).toEqual([200, true]);
});

test('answers and the sign-in are asked of the Python server', () => {
  expect(Object.keys(server.config.server.proxy ?? {})).toEqual(['/api', '/auth']);
});
