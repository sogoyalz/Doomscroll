// Shows the B18 prototype with made-up Reels. Changes are lost on reload.
import { useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { fromEvent } from '@shared/content-contract.js';
import { summarize } from '@shared/content-summary.js';
import type { ReelEvent } from '@shared/types.js';
import { ContentInsights, LabelCorrection } from '../../src/options/ContentInsights.js';
import fixtures from '../../tests/fixtures/content/contract-v3.json';
import '../../src/options/options.css';
import './insights.css';

const events = fixtures.map((f) => f.event as unknown as ReelEvent);

function Prototype() {
  const [records, setRecords] = useState(() => events.map((event) => fromEvent(event)));
  const summary = useMemo(() => summarize(records.map((record, i) => ({
    record, watchMs: events[i]!.watchDurationMs, reelShortcode: events[i]!.reelShortcode,
  }))), [records]);
  return (
    <main className="page">
      <header className="masthead"><h1>Prototype with made-up Reels</h1><p>What you watched</p></header>
      <ContentInsights summary={summary} />
      <section className="section" aria-labelledby="fix">
        <h2 className="section-label" id="fix">Correct a label</h2>
        {records.map((record, i) => (
          <LabelCorrection key={record.viewId} record={record} title={events[i]!.captionText?.slice(0, 60) || 'No caption saved'}
            onChange={async (correction) => setRecords((all) => all.map((r) => r.viewId === record.viewId ? { ...r, correction } : r))} />
        ))}
      </section>
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Prototype />);
