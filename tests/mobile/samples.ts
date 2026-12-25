/** Makes the documents that the tests on a real Android system use. */
import fs from 'node:fs';
import path from 'node:path';
import { run } from '../../src/engine/index.ts';
import { linesPdf, paperFormPdf, textPdf } from '../fixtures.ts';

const out = path.resolve(process.argv[2]);
const at = (f: string) => path.join(out, 'samples', f);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(at(''), { recursive: true });
const quiet = () => {};
await textPdf(at('ledger.pdf'), 3);
await textPdf(at('report.pdf'), 2, 'Report');
await textPdf(at('long.pdf'), 800, 'Long');
await linesPdf(at('english.pdf'), ['The harbour opens at six in the morning.']);
await paperFormPdf(at('form.pdf'));
fs.writeFileSync(at('broken.pdf'), fs.readFileSync(at('ledger.pdf')).subarray(0, -400));
const [png] = await run(
  'pdfToImages',
  { path: at('ledger.pdf'), outputPrefix: at('pic-'), format: 'png', dpi: 150 },
  quiet,
);
await run(
  'imagesToPdf',
  { inputs: [{ path: png }], output: at('scan.pdf'), size: 'a4', orientation: 'auto', margin: 0 },
  quiet,
);
for (const f of fs.readdirSync(at('')))
  if (f.startsWith('pic-') && at(f) !== path.resolve(png)) fs.rmSync(at(f));
fs.renameSync(png, at('picture.png'));
fs.writeFileSync(
  at('logo.svg'),
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#2666ab"/></svg>',
);
fs.writeFileSync(
  at('page.html'),
  '<!doctype html><title>Notes</title><style>p{background:#dfe}</style><h1>Harbour notes</h1><p>Low tide at noon.</p>',
);
fs.copyFileSync('tests/mobile/device.js', path.join(out, 'device.js'));
