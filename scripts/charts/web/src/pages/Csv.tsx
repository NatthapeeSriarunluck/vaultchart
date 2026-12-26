// The button that saves a table as a file. It stands by itself, so that Home, which has none, does not fetch it.
import { downloadCsv } from '../data/csv';
import { Btn } from '../ds/Button';

type Cell = string | number | null | undefined;
/** `off`: the rows are those of an earlier visit, of which no file is made. */
export const Csv = ({ name, rows, off = false }: { name: string; rows: () => Cell[][]; off?: boolean }) => <Btn data-export="Export this table" aria-disabled={off} className={off ? 'cursor-default! opacity-40' : undefined} onClick={() => { if (!off) downloadCsv(name, rows()); }} title="Download as a spreadsheet file">Export CSV</Btn>;
