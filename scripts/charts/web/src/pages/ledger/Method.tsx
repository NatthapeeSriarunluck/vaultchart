// How the figures are worked out, in words (docs/vaultchart/spec.md, 8.5): the definitions of the glossary, the notes, and what a row of the Google Sheet has to say.
// Everything on it has an address of its own, such as /ledger/method#simple-return.
import { useEffect, useState, type ReactNode } from 'react';
import { BTN } from '../../ds/Button';
import { PAGE, Section } from '../../ds/Section';
import { cx } from '../../ds/cx';
import type { PageProps } from '../parts';
import { GLOSSARY } from './glossary';
import { notes } from './notes';
import { FORMATS, type Format } from './sheetFormats';

const NOTE = 'note-', ROW = 'sheet-';
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
/** Where a name is explained. One that several parts have is that of the definition. */
const PLACES = new Map([...FORMATS.map(({ name }) => [name, ROW + slug(name)] as const), ...notes('').map(({ name }) => [name, NOTE + slug(name)] as const), ...GLOSSARY.flatMap(group => group.terms).map(({ name }) => [name, slug(name)] as const)]);
const placeOf = (name: string) => PLACES.get(name) ?? PLACES.get(name.replace(/s$/, ''));

/** Words in which a name between double asterisks leads to where it is explained, unless that is here. */
const Words = ({ text, at }: { text: string; at?: string }) => text.split('**').map((part, i) => {
  const place = i % 2 ? placeOf(part) : undefined;
  return place && place !== at ? <a key={i} href={`#${place}`} className="text-acc underline decoration-1 underline-offset-2">{part}</a> : part;
});
const Paragraphs = ({ text }: { text: string[] }) => text.map(p => <p key={p} className="m-0"><Words text={p} /></p>);

/** A row as it stands in the Sheet. On a phone its cells go over two lines. */
const Example = ({ columns, cells }: { columns: string[]; cells: string[] }) => <dl className={cx('m-0 grid border-l border-t border-line text-note', columns.length > 2 ? 'grid-cols-4 md:grid-cols-[repeat(8,auto)]' : 'max-w-[320px] grid-cols-2')}>
  {columns.map((name, i) => <div key={name} className="min-w-0 border-b border-r border-line px-1.5 py-1 md:px-2"><dt className="text-[12px] leading-4 text-dim">{name}</dt><dd className="m-0 min-h-5 text-ink">{cells[i]}</dd></div>)}
</dl>;
const Row = ({ text, needs, also, columns, rows = [], list }: Format) => <>
  {needs && <p className="m-0 text-ink">Needs {needs}. <span className="text-text">Also read: {also}.</span></p>}
  {columns && rows.length > 0 && <div className="grid gap-1.5">{rows.map(cells => <Example key={cells.join()} columns={columns} cells={cells} />)}</div>}
  <Paragraphs text={text} />
  {list && <ul className="m-0 grid list-disc gap-1.5 pl-5">{list.map(item => <li key={item}>{item}</li>)}</ul>}
</>;

type Entry = { id: string; name: string; body: ReactNode };
type Part = { id: string; title: string; entries: Entry[] };
const partsOf = (base: string): Part[] => [
  { id: 'definitions', title: 'Definitions', entries: GLOSSARY.map(({ title, terms }) => ({ id: slug(title), name: title, body: <dl className="m-0 grid gap-4">
    {terms.map(({ name, text }) => <div key={name} id={slug(name)}><dt className="font-medium text-ink">{name}</dt><dd className="m-0"><Words text={text} at={slug(name)} /></dd></div>)}</dl> })) },
  { id: 'notes', title: 'How the figures are worked out', entries: notes(base).map(({ name, text }) => ({ id: NOTE + slug(name), name, body: <Paragraphs text={text} /> })) },
  { id: 'sheet', title: 'Rows of the Google Sheet', entries: FORMATS.map(format => ({ id: ROW + slug(format.name), name: format.name, body: <Row {...format} /> })) },
];

const ENTRY = 'flex min-h-6 items-center text-note hover:text-ink max-md:min-h-11';
/** What is on the page: beside it on a wide window, where it stays in reach, above it on a narrow one, and behind a button on a phone. */
function Contents({ parts }: { parts: Part[] }) {
  const [open, setOpen] = useState(false);
  return <nav aria-label="On this page" className="max-lg:border-b max-lg:border-line max-lg:pb-6 lg:sticky lg:top-[84px] lg:max-h-[calc(100dvh-148px)] lg:self-start lg:overflow-y-auto">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cx(BTN, 'min-h-11 md:hidden')}>On this page</button>
    <div className={cx('grid gap-x-8 gap-y-4 md:max-lg:grid-cols-3', open ? 'max-md:mt-4' : 'max-md:hidden')}>
      {parts.map(({ id, title, entries }) => <div key={id}><a href={`#${id}`} className={cx(ENTRY, 'font-medium text-ink')}>{title}</a>
        <ul className="m-0 grid list-none gap-x-4 p-0 max-md:grid-cols-2">{entries.map(({ id, name }) => <li key={id}><a href={`#${id}`} className={cx(ENTRY, 'text-text')}>{name}</a></li>)}</ul></div>)}
    </div>
  </nav>;
}

export function Method({ D }: PageProps) {
  const parts = partsOf(D.base);
  useEffect(() => { document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, []);      // the page is drawn later than the browser looks for it
  return <div className={cx(PAGE, 'gap-x-14 gap-y-9 lg:grid-cols-[196px_minmax(0,1fr)]')}>
    <Contents parts={parts} />
    <div className="grid min-w-0 gap-14">{parts.map(({ id: part, title, entries }) => <div key={part} id={part}><Section title={title}>
      {entries.map(({ id, name, body }) => <div key={id} className="grid gap-x-8 gap-y-2 border-t border-line py-5 md:grid-cols-[152px_minmax(0,68ch)]">
        <h3 id={id} className={cx('m-0 text-body font-medium', part === 'definitions' ? 'text-dim' : 'text-ink')}>{name}</h3><div className="grid gap-3 text-body text-text">{body}</div></div>)}
    </Section></div>)}</div>
  </div>;
}
