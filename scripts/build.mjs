// Collects the site into _site and stamps it with a version: a hash of the app's
// own files, so a data refresh alone does not count as a new version.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const ROOT = new URL('../', import.meta.url);
const OUT = new URL('_site/', ROOT);
const CODE = ['index.html', 'style.css', 'app.js', 'vendor/qrcode.js', 'manifest.webmanifest'];

const hash = createHash('sha256');
for (const file of CODE) hash.update(await readFile(new URL(file, ROOT)));
const version = hash.digest('hex').slice(0, 7);

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT);
for (const path of ['index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icons', 'vendor', 'data']) {
  await cp(new URL(path, ROOT), new URL(path, OUT), { recursive: true });
}

async function stamp(file, pairs) {
  let text = await readFile(new URL(file, OUT), 'utf8');
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error(`${file}: "${from}" not found`);
    text = text.replace(from, to);
  }
  await writeFile(new URL(file, OUT), text);
}
// Versioned addresses make sure a new page never runs with old cached files.
await stamp('index.html', [
  ['name="version" content="dev"', `name="version" content="${version}"`],
  ['href="style.css"', `href="style.css?v=${version}"`],
  ['src="app.js"', `src="app.js?v=${version}"`],
]);
await stamp('app.js', [["'./vendor/qrcode.js'", `'./vendor/qrcode.js?v=${version}'`]]);
await writeFile(new URL('version.json', OUT), JSON.stringify({ version }));
console.log(`Built version ${version}`);
