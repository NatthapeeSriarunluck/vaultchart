// The button that saves the pie as a picture.
import { useState } from 'react';
import { TOTAL } from '../../app/routes';
import { save } from '../../data/csv';
import { useScope } from '../../data/scope';
import { Btn } from '../../ds/Button';
import { say } from '../../figures/Fig';
import { dated } from '../../figures/format';
import type { PageProps } from '../parts';
import { counted, slicesOf } from './HoldingPie';
import { piePicture } from './piePicture';

export function SavePie({ D }: PageProps) {
  const { base } = useScope(), [doing, setDoing] = useState(false), [failed, setFailed] = useState(false);
  const keep = async () => {
    if (doing) return;
    setDoing(true); setFailed(false);
    try {
      const pieces = slicesOf(D).map(s => ({ name: s.name, company: s.company, ticker: s.holding, colour: s.token, share: s.share.value!, says: say(s.share, 'share1', base) }));
      save(`holdings-${D.as_of}.png`, await piePicture({ title: D.portfolio === TOTAL ? 'Holdings by value' : `${D.portfolio}: holdings by value`, until: dated(D.as_of), count: counted(D), pieces }));
    } catch { setFailed(true); }
    setDoing(false);
  };
  return <><span role="status" className="self-center text-note text-dim">{failed && 'This browser could not make the picture.'}</span><Btn onClick={keep} aria-disabled={doing} title="Download the chart as a PNG">Save as image</Btn></>;
}
