// Downloads the openly licensed pictures listed in pictures.json from
// Wikimedia Commons into .dev/visual/pictures and checks their SHA-256.
//
//   node research/visual/fetch-pictures.mjs
//
// One request at a time, as the host asks. Pictures are never committed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const pictures = JSON.parse(readFileSync(new URL('./pictures.json', import.meta.url), 'utf8'));
mkdirSync('.dev/visual/pictures', { recursive: true });
let wrong = 0;
for (const { file, source, sha256 } of pictures) {
  const target = `.dev/visual/pictures/${file}`;
  if (!existsSync(target)) {
    const response = await fetch(source, { headers: { 'user-agent': 'visual-lab/1.0 (offline research script)' } });
    if (!response.ok) throw new Error(`${file}: ${response.status}. Wait ${response.headers.get('retry-after') ?? 'a while'} and run again.`);
    writeFileSync(target, Buffer.from(await response.arrayBuffer()));
    await new Promise((done) => setTimeout(done, 1200));
  }
  if (createHash('sha256').update(readFileSync(target)).digest('hex') !== sha256) { wrong++; console.log('changed at the source:', file); }
}
console.log(`${pictures.length} pictures, ${wrong} with another checksum`);
if (wrong) process.exitCode = 1;
