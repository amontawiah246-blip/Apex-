// Copies the licence + NOTICE that ship inside the installed lightweight-charts package into
// public/third-party/lightweight-charts/ so they are served with the app (Apache-2.0 requires the
// NOTICE attribution to be available to users). Run after `npm install`: npm run notices:sync
import fs from 'node:fs';
import path from 'node:path';

const pkgDir = path.resolve('node_modules/lightweight-charts');
const outDir = path.resolve('public/third-party/lightweight-charts');
if (!fs.existsSync(pkgDir)) { console.error('lightweight-charts is not installed; run npm install first.'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });
let missing = [];
for (const name of ['LICENSE', 'NOTICE']) {
  const src = path.join(pkgDir, name);
  if (fs.existsSync(src)) { fs.copyFileSync(src, path.join(outDir, name + '.txt')); console.log('copied', name); }
  else missing.push(name);
}
const version = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version;
console.log('lightweight-charts version', version);
if (version !== '5.2.1') console.warn('WARNING: licence review was done for 5.2.1, installed version is', version);
if (missing.length) {
  console.warn('NOT found in the npm package:', missing.join(', '),
    '\nCopy the file from https://github.com/tradingview/lightweight-charts into public/third-party/lightweight-charts/ by hand.');
  process.exit(2);
}
