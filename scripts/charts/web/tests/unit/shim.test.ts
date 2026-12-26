// vite.config.ts gives wouter React's own useSyncExternalStore in place of the helper that it brings for a React before 18.
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { useSyncExternalStore } from 'react';
import { expect, test } from 'vitest';

const HELPER = 'use-sync-external-store/shim/index.js', from = createRequire(import.meta.url), src = new URL('../../node_modules/wouter/src/', import.meta.url);

test('with this React the helper is that same function, so nothing is lost without it', () => {
  expect(from(HELPER).useSyncExternalStore).toBe(from('react').useSyncExternalStore);
  expect(useSyncExternalStore).toBeTypeOf('function');
});
test('wouter takes nothing else from the helper', () => {
  const lines = readdirSync(src).filter(name => !name.includes('.native.')).flatMap(name => readFileSync(new URL(name, src), 'utf8').split('\n')).filter(line => line.includes('from "use-sync-external-store'));
  expect(lines).toEqual([`export { useSyncExternalStore } from "${HELPER}";`]);
});
