// The look of the app, dark or light.
import { useEffect, useState } from 'react';
import { store } from '../data/store';

export type Theme = 'dark' | 'light';
export const currentTheme = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
/** Puts a look on. The bar of the browser on a phone and that of the installed app ask for the colour of the navbar by itself. */
export function wear(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = getComputedStyle(document.documentElement).getPropertyValue('--color-panel').trim();
}
export function setTheme(theme: Theme) {
  wear(theme);
  store.set('look', theme);
  window.dispatchEvent(new Event('vc-theme'));          // canvases repaint on this
}
export function useTheme(): Theme {
  const [theme, set] = useState<Theme>(currentTheme());
  useEffect(() => { const on = () => set(currentTheme()); window.addEventListener('vc-theme', on); return () => window.removeEventListener('vc-theme', on); }, []);
  return theme;
}
