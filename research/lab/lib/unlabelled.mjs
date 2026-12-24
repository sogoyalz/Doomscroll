// One candidate on captions without any label, for scripts/evaluate-pilot.mjs.
// Vectors stay in memory and nothing is printed: the captions can be real.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { shortHash } from '../../../scripts/lib/prediction-run.mjs';
import { CANDIDATES, toLabels } from './candidates.mjs';
import { contextFor, loadSource, withText } from './context.mjs';
import { SEVERAL } from './descriptions.mjs';
import { openEncoder } from './encoders.mjs';

const ENCODER = 'multilingual-e5-small';
const CANDIDATE = 'describe-average';

export async function describeAll(samples, folders) {
  const models = folders.find((f) => existsSync(join(f, ENCODER)));
  if (!models) throw new Error(`the model files are not on this computer (looked for ${ENCODER} in ${folders.join(', ')})`);
  return {
    run: { engine: `lab, ${CANDIDATE}`, version: '1', config: shortHash([ENCODER, SEVERAL, samples.map((s) => s.id)]), where: 'Node, not a browser' },
    async answer() {
      const encoder = await openEncoder(ENCODER, { models });
      try {
        const source = await loadSource();
        const ready = withText(samples, source);
        const started = performance.now();
        const ctx = await contextFor(ready, source, encoder, null);
        // It reads the captions together, to know what they have in common.
        const found = CANDIDATES.get(CANDIDATE).make(ctx).fit(ready).predict(ready);
        const ms = Math.round((performance.now() - started) / ready.length * 1000) / 1000;
        return found.map((p, i) => ({ id: ready[i].id, labels: toLabels(p, source.contract.groupOf), ms }));
      } finally { await encoder.close(); }
    },
  };
}
