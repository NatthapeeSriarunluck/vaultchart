// The same history measured every way there is, each with its name and the question it answers (docs/vaultchart/spec.md, 8.5). The method chosen on the page changes nothing here.
import type { Figure } from '../../../data/api';
import { Section } from '../../../ds/Section';
import { Fig, type At } from '../../../figures/Fig';
import { dated, type Style } from '../../../figures/format';
import { TOTAL } from '../../../app/routes';
import type { ReturnsPart } from './part';

type Way = [id: string, name: string, v: Figure | null, says: string, more?: At & { as?: Style; toned?: boolean }];
export function Methods({ main: D }: ReturnsPart) {
  const { methods: m, summary: s } = D;
  const ways: Way[] = [
    ['F009', 'Simple, all time', s.total.pct, 'The total gain as a share of what is net invested.', { part: 'pct' }],
    ['F054', 'Time-weighted, all time', m.time, m.time_holdings ? 'How the account did, cash included, whatever was put in or taken out and when.' : 'How the investments did, whatever was put in or taken out and when.'],
    ['F055', 'Time-weighted, holdings alone, all time', m.time_holdings, 'The same without the cash that waited beside them.'],
    ['F056', 'Money-weighted, all time', m.money_whole, 'What your own money earned, given when it came and went.', { part: 'whole' }],
    ['F056', 'Money-weighted, a year', m.money_year, 'The same as a steady rate a year, to set beside the index below.', { part: 'year' }],
    ['F057', 'S&P 500 held throughout, a year', m.index_year, 'What the index gave a year to someone who bought on the first day and held.', { toned: false }],
    ['F042', 'Net invested', s.net_invested, D.portfolio === TOTAL ? 'The money put in, less the money taken out.' : 'What was spent on its holdings, less what sales and dividends brought back.', { as: 'money' }]];
  return <Section title="By method" scope={`every method, since ${dated(D.first_trade)}`}>
    <table aria-label="Return by each method" className="w-full border-collapse text-table"><tbody>{ways.map(([id, name, v, says, more]) => v && <tr key={name} className="border-b border-line align-baseline first:border-t max-md:grid max-md:grid-cols-[1fr_auto] max-md:gap-x-4 max-md:py-2.5">
      <th scope="row" className="w-72 py-2.5 text-left font-normal text-ink max-md:w-auto max-md:p-0">{name}</th>
      <td className="w-32 py-2.5 text-right text-ink max-md:w-auto max-md:p-0"><Fig id={id} v={v} as="pct" worded {...more} /></td>
      <td className="py-2.5 pl-10 text-note text-dim max-md:col-span-2 max-md:p-0 max-md:pt-0.5">{v.withheld ?? v.missing ?? says}</td></tr>)}</tbody></table>
  </Section>;
}
