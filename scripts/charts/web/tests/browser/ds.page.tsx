// A page for ds.spec.ts alone, with the design pieces in the places that are hard for them. The spec builds it in memory and serves it itself:
// index.html does not lead here, so it is in no build of the app. It has no classes of its own, as those would end up in the app's CSS.
import { useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { find } from '../../src/app/routes';
import { useShortcuts } from '../../src/app/shortcuts';
import type { Figure as Value } from '../../src/data/api';
import { ScopeContext } from '../../src/data/scope';
import { Card } from '../../src/ds/Card';
import { EmptyState } from '../../src/ds/EmptyState';
import { Figure, FigureCell } from '../../src/ds/Figure';
import { Mark } from '../../src/ds/Mark';
import { rise, watchInput } from '../../src/ds/Motion';
import { Popover } from '../../src/ds/Popover';
import { Say } from '../../src/ds/Say';
import { StillReading } from '../../src/ds/Skeleton';
import { Fig } from '../../src/figures/Fig';
import { hideAmounts } from '../../src/figures/format';
import { Btn, Seg } from '../../src/ds/Button';
import { Dialog } from '../../src/ds/Dialog';
import { Menu } from '../../src/ds/Menu';

watchInput();
document.documentElement.dataset.theme = new URLSearchParams(location.search).get('look') ?? 'dark';
const { page } = find('/')!, made = { value: 0.1361, period: 'ALL', method: 'simple' } as Value;
const fixed = (at: CSSProperties): CSSProperties => ({ position: 'fixed', ...at }), LONG = Array.from({ length: 80 }, (_, i) => <p key={i}>Line {i + 1}</p>);
/** The values of what can be chosen: each choice has its own. */
const VALUES: Record<string, Value> = { Total: { value: 1234567 }, Quality: { value: 98765 } };

function Page() {
  const [listed, setListed] = useState(0), [p, setP] = useState('Total'), [more, setMore] = useState(0), [hidden, setHidden] = useState(false), [there, setThere] = useState(false), [open, setOpen] = useState(false);
  hideAmounts(hidden);
  useShortcuts({ choices: '', page, search: () => {}, open: () => {}, list: () => setListed(n => n + 1) });
  const total = { value: VALUES[p].value! + more } as Value;
  return <ScopeContext value={{ base: 'THB', basis: 'average', p }}>
    <main style={{ display: 'grid', gap: 32, padding: 12, maxWidth: 1120 }}>
      <p>Listed {listed} times</p>
      <div data-at="plain"><Popover label="What it is made of" content={() => <><p>Cash and holdings</p><a href="#more">How it is worked out</a></>}>Total</Popover> <Popover label="Yesterday" content="The session before">Today</Popover> <a href="#next">Next</a></div>
      <div data-at="strip" style={{ width: 200, overflowX: 'auto', whiteSpace: 'nowrap', transform: 'translateX(0)' }}><span style={{ display: 'inline-block', width: 150 }}>Wide</span><Popover label="In a strip" content="Seen whole, though the strip is small">Strip</Popover><span style={{ display: 'inline-block', width: 600 }} /></div>
      <div data-at="figures" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 20 }}>
        <div style={{ gridColumn: '1 / -1' }}><Figure id="F005" label={p} v={total} as="money" size="display" detail={<p>Cash and holdings</p>} /></div>
        <Figure id="F009" label="Your return" v={made} as="pct1" size="l" scope="simple · since 3 Mar 2021" to="/performance" detail={<p>Other ways</p>} />
        <Figure id="F067" label="Total gain" v={{ value: 12345678 }} as="gain" size="l" scope="value minus net invested" />
        <Figure id="F054" label="A year" v={{ value: null, period: '1Y', method: 'time', withheld: 'Needs 6 months of history; there are 4.' }} as="pct" size="l" />
        <Figure id="F064" label="Next year" v={{ value: 5000, estimate: true, as_of: '2025-12-12' }} as="money" size="m" />
        <Figure id="F010" label="On its way" v={there ? { value: 38000 } : undefined} as="money" size="l" scope="later" />
        <Figure id="F011" label="Long" v={{ value: -123456789012 }} as="money" size="l" />
      </div>
      <p data-at="sentence" className="font-serif text-title text-ink" style={{ maxWidth: '46ch' }}><Say of={[{ text: 'Since 3 Mar 2021 you are ' }, { id: 'ahead', figure: { value: 38000 } }, { text: ' ahead of the same money in the S&P 500.' }]} as={{ ahead: ['F010', 'size'] }} /></p>
      <Card label="Needs attention" scope="every holding" control={<Btn onClick={() => setOpen(true)}>Sort</Btn>} foot="How it is chosen">{(['sell', 'exit', 'review', 'buy', 'due'] as const).map(of => <p key={of}><Mark of={of} /> A row</p>)}</Card>
      <table><tbody><tr><td><FigureCell top={{ id: 'F003', v: { value: 1200 }, as: 'gain', part: 'amount' }} under={{ id: 'F003', v: { value: 0.03 }, as: 'pct', part: 'pct' }} /></td>
        <td><FigureCell top={{ id: 'F027', v: { value: null, missing: 'No price in the last days.' }, as: 'price' }} /></td></tr></tbody></table>
      <EmptyState action={<Btn>Show all</Btn>}>No trades yet.</EmptyState><StillReading />
      <div><Seg label="Portfolio" items={[['Total', 'Total'], ['Quality', 'Quality']]} value={p} onChange={setP} /> <Btn onClick={() => setMore(n => n + 1000)}>A new price</Btn> <Btn onClick={() => setHidden(!hidden)}>Hide</Btn> <Btn onClick={() => setThere(true)}>Answer</Btn> <Menu label="Menu"><p>In the menu</p></Menu></div>
      <div key={p} data-at="page" ref={rise}>The page of {p}: <Fig id="F001" v={total} as="money" /></div>
      <Dialog open={open} onClose={() => setOpen(false)} title="A window"><Popover label="In a window" content={<a href="#in">A link in it</a>}>Inside</Popover></Dialog>
    </main>
    <div data-at="corner" style={fixed({ right: 4, bottom: 4 })}><Popover label="In the corner" content={<p style={{ width: 280 }}>In sight, to its left and above it</p>}>Corner</Popover></div>
    <div data-at="long" style={fixed({ right: 100, bottom: 200 })}><Popover label="Long" content={LONG}>Long one</Popover></div>
  </ScopeContext>;
}
createRoot(document.getElementById('root')!).render(<Page />);
