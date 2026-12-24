/**
 * The text recognition engines the experimental build can use.
 *
 * Everything outside src/model knows an engine only by this description, so
 * adding or replacing one does not touch tracking, storage or reminders. A
 * build carries exactly one (scripts/lib/build-variant.mjs); history can hold
 * rows from any of them.
 */
export interface EngineInfo {
  /** Saved with every label this engine gives. Never reuse one for a different engine. */
  id: string;
  /** Shown to people. */
  name: string;
  /** Folder under models/, and the exact published version of its files. */
  folder: string;
  revision: string;
  /** `english`: other text is kept from it. `english-hindi`: Latin letters and Devanagari. `any`: every script. */
  reads: 'english' | 'english-hindi' | 'any';
  /**
   * The lowest score that names a label, and its lead over the next one.
   * Scores are the engine's own and are not probabilities. A null tone means
   * the engine never names one, so it can never start a reminder by itself.
   */
  topic: { least: number; lead: number };
  tone: { least: number; lead: number } | null;
}

export const ENGINES = {
  nli: {
    id: 'deberta-nli-q8-v1',
    name: 'DeBERTa',
    folder: 'nli-deberta-v3-xsmall',
    revision: '2a4f614a701367a02d51389039afc998faeda637',
    reads: 'english',
    topic: { least: 0.6, lead: 0.15 },
    tone: { least: 0.8, lead: 0.15 },
  },
  // Never compared with human labels, so it is only in a build made for it.
  e5: {
    id: 'e5-small-q8-describe-v1',
    name: 'E5 Small',
    folder: 'multilingual-e5-small',
    revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78',
    reads: 'any',
    topic: { least: 0.6, lead: 0.15 },
    tone: null,
  },
  // The same model with a smaller vocabulary (docs/research/SMALL_TEXT_MODEL.md).
  // The id stayed when its files were made anew from the original model: every number is the same.
  'e5-mini': {
    id: 'e5-mini-q8-describe-v1',
    name: 'E5 Mini',
    folder: 'multilingual-e5-small-en-hi-original',
    revision: '614241f622f53c4eeff9890bdc4f31cfecc418b3+en-hi-75000',
    reads: 'english-hindi',
    topic: { least: 0.6, lead: 0.15 },
    tone: null,
  },
} as const satisfies Record<string, EngineInfo>;

export type EngineId = (typeof ENGINES)[keyof typeof ENGINES]['id'];

const byId = (id: unknown): EngineInfo | undefined =>
  Object.values(ENGINES).find((engine) => engine.id === id);

/** Whether a saved label came from one of these engines rather than the word lists. */
export const isModelEngine = (id: unknown): id is EngineId => byId(id) !== undefined;

/** The name to show for a saved row. The oldest rows carry none, and only one engine existed then. */
export const engineName = (id: unknown): string => (byId(id) ?? ENGINES.nli).name;
