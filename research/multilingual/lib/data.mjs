import { readFileSync } from 'node:fs';

const all = JSON.parse(readFileSync(new URL('../captions.json', import.meta.url), 'utf8')).items;
/** The made-up items of one half, or all of them. */
export const items = (split) => (split ? all.filter((i) => i.split === split) : all);
