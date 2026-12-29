// Copies the data from the live site into data/, so a deploy does not need to
// ask JustWatch again. Keeps the saved snapshot for files that are missing,
// broken or older. Run: node scripts/reuse-live-data.mjs https://example.github.io/app/
import { readdir, readFile, writeFile } from 'node:fs/promises';

const DATA = new URL('../data/', import.meta.url);
const site = process.argv[2].replace(/\/*$/, '/');

for (const file of (await readdir(DATA)).filter(f => f.endsWith('.json'))) {
  try {
    const res = await fetch(`${site}data/${file}`, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const live = JSON.parse(text);
    const saved = JSON.parse(await readFile(new URL(file, DATA), 'utf8'));
    if (!live.items?.length) throw new Error('no titles');
    if (!(live.updated > saved.updated)) { console.log(`${file}: snapshot is as new`); continue; }
    await writeFile(new URL(file, DATA), text);
    console.log(`${file}: live data from ${live.updated}`);
  } catch (err) { console.log(`${file}: keeping snapshot (${err.message})`); }
}
