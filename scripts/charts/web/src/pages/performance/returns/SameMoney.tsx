// The owner's deposits and withdrawals put into each benchmark on the same days: what that would be worth, and how far the owner is from it (docs/vaultchart/spec.md, 8.5).
// It covers the whole history, whatever period and method are chosen.
import type { ReactNode } from 'react';
import { EmptyState } from '../../../ds/EmptyState';
import { Figure } from '../../../ds/Figure';
import { Section } from '../../../ds/Section';
import { Fig } from '../../../figures/Fig';
import { dated } from '../../../figures/format';
import { Btn } from '../../../ds/Button';
import { cx } from '../../../ds/cx';
import type { ReturnsPart } from './part';
import { whose } from './words';

const WIDE = ['', 'md:grid-cols-2', 'md:grid-cols-2', 'md:grid-cols-3', 'md:grid-cols-2 xl:grid-cols-4'];
const Row = ({ name, children }: { name: string; children: ReactNode }) => <div className="flex items-baseline justify-between gap-3 border-t border-line py-2 text-table"><span className="text-dim">{name}</span><span className="text-right text-text">{children}</span></div>;

export function SameMoney({ D, I }: ReturnsPart) {
  const who = whose(D);
  if (!I.named.length) return <Section title="Same money in the index"><EmptyState action={<Btn onClick={() => I.set(['SPY'])}>Show the S&P 500</Btn>}>No benchmark is chosen.</EmptyState></Section>;
  return <Section title="Same money in the index" scope={`simple return, since ${dated(D.first_trade)}`}
    note={<>{who === 'You' ? 'The same deposits and withdrawals,' : 'What was spent on its holdings, and what sales and dividends brought back,'} on the same days, put into the benchmark instead. Today is its last session, and yesterday the one before.</>}>
    <div className={cx('grid gap-x-12 gap-y-8', WIDE[I.named.length])}>{I.named.map(({ id, name }) => { const s = D.same_money[id]; return <div key={id} className="row-span-4 grid grid-rows-subgrid gap-y-0">
      <Figure id="F162" label={name} v={s.value} as="money" size="l" bench={id} scope="worth today" />
      <div className="mt-4">
        <Row name={!s.ahead.value ? 'Ahead or behind' : `${who} ${who === 'You' ? 'are' : 'is'} ${s.ahead.value < 0 ? 'behind' : 'ahead'}`}><Fig id="F163" v={s.ahead} as="gain" bench={id} worded /></Row>
        <Row name="Since the start"><Fig id="F041" v={s.total.amount} as="gain" bench={id} part="amount" toned={false} worded /> (<Fig id="F041" v={s.total.pct} as="pct" bench={id} part="pct" toned={false} worded />)</Row>
        <Row name="Today"><Fig id="F040" v={s.today.amount} as="gain" bench={id} part="today" toned={false} worded /> (<Fig id="F043" v={s.session} as="pct" bench={id} toned={false} worded />)</Row>
        <Row name="Yesterday"><Fig id="F040" v={s.yesterday.amount} as="gain" bench={id} part="yesterday" toned={false} worded /> (<Fig id="F040" v={s.yesterday.pct} as="pct" bench={id} part="yesterday_pct" toned={false} worded />)</Row></div></div>; })}</div>
  </Section>;
}
