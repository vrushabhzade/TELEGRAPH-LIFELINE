/**
 * Post-build check: every file the app needs offline is in the service worker
 * precache manifest, and the build references no other origin.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = resolve(fileURLToPath(new URL('..', import.meta.url)), 'dist');
const sw = readFileSync(join(dist, 'sw.js'), 'utf8');
const urls = [...sw.matchAll(/url:"([^"]+)"/g)].map((m) => m[1]!);

const required: [string, RegExp][] = [
  ['index.html', /^index\.html$/],
  ['AudioWorklet module', /^assets\/capture\.worklet-[\w-]+\.js$/],
  ['app script', /^assets\/index-[\w-]+\.js$/],
  ['stylesheet', /^assets\/index-[\w-]+\.css$/],
  ['web app manifest', /^manifest\.webmanifest$/],
  ['192 px icon', /^icons\/icon-192\.png$/],
  ['512 px icon', /^icons\/icon-512\.png$/],
  ['maskable icon', /^icons\/maskable-512\.png$/],
];

let failed = false;
for (const [what, re] of required) {
  if (!urls.some((u) => re.test(u))) {
    console.error(`missing from precache: ${what}`);
    failed = true;
  }
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// Any absolute http(s) URL in shipped HTML/CSS/JS (except standards namespaces) is a third-party request risk.
// bit.ly/wb-precache appears only inside a Workbox error message string; it is never fetched.
const allowed = /^https?:\/\/(www\.w3\.org|github\.com\/GoogleChrome\/workbox|bit\.ly\/wb-precache)/;
for (const file of walk(dist)) {
  if (!/\.(html|css|js|webmanifest)$/.test(file)) continue;
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/https?:\/\/[^\s"'`)]+/g)) {
    if (!allowed.test(m[0])) {
      console.error(`external URL in ${relative(dist, file)}: ${m[0]}`);
      failed = true;
    }
  }
}

if (failed) process.exit(1);
console.log(`Precache OK: ${urls.length} entries, worklet and icons included, no external URLs.`);
