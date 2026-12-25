import fs from 'node:fs';
import { isPatched } from './patch-office.mjs';

/** Stop before packaging an app that would open to an empty window or get stuck converting. */
export default function beforePack() {
  const needed = [
    'out/main/index.js',
    'out/main/engine.js',
    'out/preload/index.cjs',
    'out/renderer/index.html',
    'out/renderer/pdfjs',
  ];
  const missing = needed.filter((f) => !fs.existsSync(f));
  if (missing.length) throw new Error(`Run "npm run build" first. Missing: ${missing.join(', ')}`);
  if (!isPatched()) throw new Error('Run "node scripts/patch-office.mjs" first.');
}
