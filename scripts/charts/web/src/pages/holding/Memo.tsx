// The memo of a holding: why it is owned, in the owner's own words, and which of the five questions it answers (docs/vaultchart/spec.md, 8.3).
import type { KeptMemo, Memo as Written, Question } from '../../data/api';
import { refresh } from '../../data/client';
import { Mark } from '../../ds/Mark';
import { Skeleton } from '../../ds/Skeleton';
import { Fig, mark } from '../../figures/Fig';
import { dated } from '../../figures/format';
import { BTN } from '../../ds/Button';
import { cx } from '../../ds/cx';
import { Block } from './Block';
import type { PartProps } from './Holding';
import { MemoLoss } from './MemoLoss';
import { POWER, REVIEW_AFTER, sentence } from './MemoWords';
import { BreakerMark, QUESTIONS, QuestionMark, answer } from './marks';

const COUNT = ['No question', 'One question', 'Two questions', 'Three questions', 'Four questions', 'Five questions'];
const WORDS = 'm-0 text-body text-pretty text-text';

export function Memo({ a, on }: PartProps) {
  if (on.is === 'waiting') return <Block title="Memo"><Room company={/stocks$/.test(a.kind)} /></Block>;
  if (on.is === 'unneeded') return <Block title="Memo"><p className={WORDS}>Only a single company needs one: its five questions ask about one business. A fund, an ETF or bitcoin is not one.</p><MemoLoss a={a} on={on} className="mt-4" /></Block>;
  if (on.is === 'unread') return <Block title="Memo"><div className="grid justify-items-start gap-4"><p className={WORDS}>{a.now ? 'Whether it has a memo, and what it says, is not known.' : `Whether a memo was kept is not known. ${sentence(on.reason)}`}</p><button onClick={refresh} className={cx(BTN, 'max-md:min-h-11')}>Retry</button></div></Block>;
  if (on.is === 'sold') return <Block title="Memo" scope={on.kept && on.on && `as of ${dated(on.on)}`}>{on.kept ? <><Claim memo={on.kept} />{on.kept.questions.some(q => q.answered == null) && <p className="m-0 mt-3 text-note text-dim">Whether the price was low enough on that day was not written down.</p>}</> : <p className={WORDS}>No memo was kept.</p>}</Block>;
  const { memo, exitBy } = on;
  return <Block title="Memo" scope={memo.draft && <BreakerMark state="draft" worded />}>
    {memo.written ? <Claim memo={memo} current={memo} /> : memo.unsure ? <p className={WORDS}>Whether it has a memo, and what it says, is not known.</p> : <Unwritten memo={memo} exitBy={exitBy} today={a.as_of} />}
    {!memo.breakers.length && <MemoLoss a={a} on={on} className="mt-4" />}
  </Block>;
}

/** `current`: the memo of today, which has an age. The one that was kept of a holding that was sold has none. */
function Claim({ memo: { claim, power, date, questions }, current }: { memo: KeptMemo | Written; current?: Written }) {
  const age = current?.age ?? null;
  return <>
    {claim && <p className="m-0 font-serif text-h2 font-normal text-pretty break-words text-ink">{claim}</p>}
    <div className={cx('grid gap-0.5 text-note text-dim', claim && 'mt-3')}>
      {date && <p className="m-0">Written {dated(date)}{current && age != null && age >= 0 && <>, {age ? <><Fig id="F329" v={{ value: age }} as="days" row={current.id} /> ago</> : <span {...mark('F329', 'ratio', age, { row: current.id })}>today</span>}</>}</p>}
      {age != null && age >= REVIEW_AFTER && <p className="m-0 flex items-center gap-1.5 text-ink"><span aria-hidden="true" className="flex"><Mark of="due" /></span>Due for review: it is read again after {REVIEW_AFTER} days</p>}
      <p className="m-0">Power: <span className="text-ink">{power && power !== 'None' ? power : 'not claimed'}</span>{POWER[power] && power !== 'None' && <>, {POWER[power]}</>}</p>
    </div>
    <Questions all={questions} worded className="mt-4" />
  </>;
}

function Unwritten({ memo, exitBy, today }: { memo: Written; exitBy: string | null; today: string }) {
  const open = memo.questions.filter(q => q.answered === false);
  return <>
    <p className="m-0 text-body text-ink">No memo. {COUNT[open.length]} unanswered.</p>
    {exitBy && <p className="m-0 mt-0.5 text-note text-dim">The deadline {exitBy < today ? 'was' : 'is'} {dated(exitBy)}.</p>}
    <Questions all={memo.questions} worded={open.length < memo.questions.length} className="mt-4" />
  </>;
}

/** `worded`: each says whether it is answered. When none is, that is said once over them. */
const Questions = ({ all, worded, className }: { all: Question[]; worded: boolean; className?: string }) => <ol aria-label="The five questions" className={cx('m-0 grid list-none gap-2 p-0 text-table', className)}>
  {all.map(({ id, answered }) => <li key={id} className="flex items-baseline gap-2.5"><QuestionMark answered={answered} worded={worded} /><span className="min-w-0 flex-1 text-pretty text-text">{QUESTIONS[id]}</span>
    {worded && <span className={cx('flex-none text-note', answered ? 'text-ink' : answered == null ? 'text-due' : 'text-dim')}>{answer(answered)}</span>}</li>)}</ol>;

/** As much room as a memo with two breakers takes, so that what stands under it in the panel hardly moves. Little for what needs no memo. */
const Room = ({ company }: { company: boolean }) => <div aria-busy="true"><p role="status" className="sr-only">Reading the memo</p>
  {company ? <div className="grid gap-3"><Skeleton className="h-6" /><Skeleton className="h-6 w-2/3" /><Skeleton className="h-10 w-1/2" /><Skeleton className="mt-1 h-35" /><Skeleton className="mt-10 h-88" /></div> : <Skeleton className="h-12" />}</div>;
