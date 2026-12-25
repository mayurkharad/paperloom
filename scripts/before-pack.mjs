import fs from 'node:fs';

/** Stop before packaging an app that would open to an empty window. */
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
}
