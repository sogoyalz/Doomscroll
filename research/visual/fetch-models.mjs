// Downloads the pinned image models into .dev/visual/models and checks them.
//
//   node research/visual/fetch-models.mjs
//
// About 730 MB. Nothing here is ever part of the extension. Files whose hash
// is not pinned (tokenizer and settings) come from the same pinned revision.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const models = JSON.parse(await readFile(new URL('./models.json', import.meta.url), 'utf8'));
const settings = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'preprocessor_config.json'];
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

for (const [name, { repository, revision, files }] of Object.entries(models)) {
  for (const file of [...settings, ...Object.keys(files)]) {
    const target = join('.dev/visual/models', name, file);
    let bytes = await readFile(target).catch(() => null);
    if (!bytes || (files[file] && hash(bytes) !== files[file])) {
      const response = await fetch(`https://huggingface.co/${repository}/resolve/${revision}/${file}`);
      if (!response.ok) throw new Error(`${name}/${file}: ${response.status}`);
      bytes = Buffer.from(await response.arrayBuffer());
      if (files[file] && hash(bytes) !== files[file]) throw new Error(`${name}/${file}: wrong checksum`);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }
    console.log(name, file, (bytes.length / 1e6).toFixed(1), 'MB');
  }
}
