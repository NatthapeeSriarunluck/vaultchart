// The app: which page the address asks for, its title, and the frame around it.
import { useLayoutEffect } from 'react';
import { hideAmounts } from '../figures/format';
import { shortName } from '../data/names';
import { Frame } from './Frame';
import { settle, usePlace } from './place';
import { YEAR } from './routes';
import { useHidden } from './settings';

export function App() {
  const place = usePlace(), { page, symbol, path, search, panel } = place, [hidden] = useHidden();
  hideAmounts(hidden);                                             // before anything under here writes a number
  useLayoutEffect(settle, [path, search]);
  const named = panel ?? symbol, title = page === YEAR ? `${page.title} ${symbol}` : named ? shortName(named) : page?.title ?? 'Nothing here';
  useLayoutEffect(() => { document.title = `${title} · Vaultchart`; }, [title, panel, page]);      // before the effects of the chart page, which then adds its price and is the only one to do so: a holding has the same name as its chart
  return <Frame {...place} />;
}
