import { openEncoder } from '../lib/encoders.mjs';

export const open = (options) => openEncoder('paraphrase-multilingual-MiniLM-L12-v2', options);
