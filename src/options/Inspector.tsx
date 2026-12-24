import { useEffect, useState } from 'react';

import { BUILD } from '@shared/runtime.js';
import { send } from '@shared/client.js';
import { toCSV } from '@shared/csv.js';

type Row = Record<string, unknown>;

const safeFields = new Set([
  'observationId',
  'workerBuild',
  'contentBuild',
  'classifier',
  'taxonomy',
  'revision',
  'state',
  'Top candidates',
  'Decision status',
  'OCR status',
  'Speech status',
  'Speech task',
  'Detected language',
  'Decoder mode',
  'Added sources',
  'Model state',
  'Selection rule',
  'Final category',
  'Heuristic score',
  'Topic',
  'Tone',
  'Processing ms',
  'Queue ms',
  'Source outcomes',
]);
/** Rows about pictures, speech and the model. The normal build has none of them. */
const recognitionFields = new Set([
  'revision',
  'Normalized semantic input',
  'Top candidates',
  'OCR status',
  'Speech status',
  'Speech task',
  'OCR',
  'OCR rule points',
  'Speech',
  'Speech rule points',
  'Detected language',
  'Decoder mode',
  'Added sources',
  'Model candidates passing thresholds',
  'Model state',
]);
export const withoutRecognition = (row: Row): Row =>
  Object.fromEntries(
    Object.entries(row)
      .filter(([key]) => !recognitionFields.has(key))
      .map(([key, value]) =>
        key === 'Source outcomes'
          ? [key, { caption: (value as { caption?: unknown } | undefined)?.caption }]
          : [key, value],
      ),
  );
export function diagnosticCSV(rows: Row[], sensitive = false) {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter(
    (key) => sensitive || safeFields.has(key),
  );
  return toCSV(
    keys,
    rows.map((row) =>
      keys.map((key) => {
        const value = row[key];
        return value && typeof value === 'object' ? JSON.stringify(value) : value;
      }),
    ),
  );
}

export function Inspector({ download }: { download: (name: string, csv: string) => void }) {
  const [runtime, setRuntime] = useState('Checking worker…');
  const [sensitive, setSensitive] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    void send('CHECK_BUILD', { build: BUILD })
      .then((result) => {
        setRuntime(
          result.compatible
            ? 'Worker ' +
                result.build +
                ' · classifier ' +
                result.classifier +
                ' · taxonomy ' +
                result.taxonomy +
                (__DOOMSCROLL_MODEL__ ? ' · model ' + (result.revision || 'off') : '')
            : 'Build mismatch. Reload Doomscroll and refresh Instagram.',
        );
      })
      .catch(() => setRuntime('Worker unavailable. Reload Doomscroll and refresh Instagram.'));
  }, []);
  const [auto, setAuto] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const view = rows.at(-1);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!running) return;
    const port = chrome.runtime.connect({ name: 'inspect-reels' });
    let live = true;
    const stop = () => {
      if (!live) return;
      live = false;
      setRows([]);
      setAuto(false);
      setSensitive(false);
      setRunning(false);
      port.disconnect();
    };
    const buffer: Row[] = [];
    port.onMessage.addListener((data) => {
      if (!live) return;
      buffer.push(__DOOMSCROLL_MODEL__ ? data : withoutRecognition(data));
      if (buffer.length > 20) buffer.shift();
      setRows([...buffer]);
      if (auto && buffer.length === 10) {
        download('doomscroll-diagnostics.csv', diagnosticCSV(buffer, sensitive));
        setNotice('Download requested for ten views. Check Downloads before closing Settings.');
        stop();
      }
    });
    port.onDisconnect.addListener(() => {
      if (live) setNotice('Worker disconnected. Unsaved diagnostics cleared.');
      stop();
    });
    // Keep the worker connected only during this explicitly requested session.
    const pulse = setInterval(() => {
      if (live) {
        try {
          port.postMessage('active');
        } catch {
          stop();
        }
      }
    }, 20000);
    const timer = setTimeout(() => {
      setNotice('Inspector expired. Unsaved diagnostics cleared.');
      stop();
    }, 300000);
    window.addEventListener('pagehide', stop);
    return () => {
      clearInterval(pulse);
      clearTimeout(timer);
      window.removeEventListener('pagehide', stop);
      live = false;
      port.disconnect();
    };
  }, [running, auto, download, sensitive]);
  return (
    <section className="section inspector">
      <h2 className="section-label">Temporary classification inspector</h2>
      <p style={{ overflowWrap: 'anywhere' }}>
        Installed {chrome.runtime.getManifest().version} · {runtime}
      </p>
      <p role="status">{notice}</p>
      <p className="section-note">
        Shows the latest new Reel’s caption,{' '}
        {__DOOMSCROLL_MODEL__ ? 'available OCR and speech text' : 'on-screen text from the page'},
        scores and prediction here for up to five minutes. Keep this tab open. Keeps up to 20 results in
        memory. CSV downloads omit raw text by default. Files remain on disk after clearing.
        Standard history still applies. Opening this can bias a blind review.
      </p>
      {!running && (
        <label style={{ display: 'block' }}>
          <input
            type="checkbox"
            checked={sensitive}
            onChange={(e) => setSensitive(e.target.checked)}
          />
          Include private captions, Reel identifiers, timestamps
          {__DOOMSCROLL_MODEL__ ? ', OCR, speech and model input' : ' and page text'} in this
          diagnostic export
        </label>
      )}
      {!running && (
        <label>
          <input
            type="checkbox"
            checked={auto}
            onChange={(event) => setAuto(event.target.checked)}
          />{' '}
          Download diagnostic CSV after 10 views and stop
        </label>
      )}
      {running && rows.length > 0 && (
        <button
          className="action"
          onClick={() => download('doomscroll-diagnostics.csv', diagnosticCSV(rows, sensitive))}
        >
          Export diagnostics ({rows.length})
        </button>
      )}
      <button
        className="action"
        onClick={() => {
          setRows([]);
          setNotice('');
          if (running) {
            setSensitive(false);
            setAuto(false);
          }
          setRunning(!running);
        }}
      >
        {running ? 'Stop and clear inspector' : 'Inspect new Reels for 5 minutes'}
      </button>
      {running &&
        (view ? (
          <dl style={{ overflowWrap: 'anywhere' }}>
            {Object.entries(view).map(([label, value]) => (
              <div key={label}>
                <dt>
                  <strong>{label}</strong>
                </dt>
                <dd>
                  {value == null || value === ''
                    ? '—'
                    : typeof value === 'string'
                      ? value
                      : JSON.stringify(value)}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>Waiting for a new completed view…</p>
        ))}
    </section>
  );
}
