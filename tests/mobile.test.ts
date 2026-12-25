/**
 * The phone version, in a phone-size browser with a stand-in for Android (tests/mobile/phone.ts).
 * Run with: npm run test:mobile (builds first). The same tools are run again on a real Android system
 * by android/app/src/androidTest.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { run as engine } from '../src/engine/index.ts';
import { numberDefaults } from '../src/shared/overlay.ts';
import { Phone } from './mobile/phone.ts';
import { linesPdf, paperFormPdf, textPdf, workspace } from './fixtures.ts';

const at = workspace();
const quiet = () => {};
const pages = async (f: string) => (await engine('info', { path: f }, quiet)).pages as number;
const text = async (f: string) => (await engine('text', { path: f }, quiet)).join(' ') as string;
const phone = new Phone(at('phone'));

type File = string | { file: string; password: string };
/** Run a tool the way its page does and return the saved files. */
async function use(tool: string, files: File[], options: any = {}): Promise<{ files: string[]; r: any }> {
  const list = files.map((f) =>
    typeof f === 'string' ? { path: phone.doc(f) } : { path: phone.doc(f.file), password: f.password },
  );
  const r: any = await phone.page.evaluate((a) => (window as any).paperloom.call('run', ...a), [
    `t-${tool}-${Math.random()}`,
    tool,
    list,
    options,
  ] as any[]);
  assert.ok(r.ok, `${tool}: ${r.message}`);
  assert.deepEqual(r.value.errors, [], tool);
  return { files: r.value.outputs.map((o: any) => phone.real(o.path)), r: r.value };
}

describe('phone', { concurrency: 3 }, () => {
  let a: string, b: string, scan: string, png: string;
  before(async () => {
    fs.mkdirSync(at('phone'));
    a = await textPdf(at('ledger.pdf'), 3);
    b = await textPdf(at('report.pdf'), 2, 'Report');
    [png] = await engine(
      'pdfToImages',
      { path: a, outputPrefix: at('pic-'), format: 'png', dpi: 150 },
      quiet,
    );
    scan = at('scan.pdf');
    await engine(
      'imagesToPdf',
      { inputs: [{ path: png }], output: scan, size: 'a4', orientation: 'auto', margin: 0 },
      quiet,
    );
    await phone.start();
    await phone.page.locator('.home').waitFor();
  });
  after(() => phone.stop());

  test('merge, split, extract, remove, organize and rotate', async () => {
    const merged = await use('merge', [a, b]);
    assert.equal(await pages(merged.files[0]), 5);
    assert.equal((await use('split', [a], { mode: 'every', every: 1 })).files.length, 3);
    assert.ok((await use('split', [a], { mode: 'size', limitMB: 1 })).files.length >= 1);
    assert.equal(await pages((await use('extract', [a], { pages: [0, 2] })).files[0]), 2);
    assert.equal(await pages((await use('remove', [a], { pages: [1] })).files[0]), 2);
    const slots = [{ input: 0, page: 2 }, { input: 0, page: 0 }, { blank: { w: 200, h: 200 } }];
    assert.equal(await pages((await use('organize', [a], { slots })).files[0]), 3);
    const turned = await engine('info', { path: (await use('rotate', [a], { all: 90 })).files[0] }, quiet);
    assert.ok(turned.sizes[0].w > turned.sizes[0].h);
  });

  test('compress and PDF/A', async () => {
    const small = await use('compress', [scan], { level: 'strong' });
    assert.ok(fs.statSync(small.files[0]).size <= fs.statSync(scan).size);
    const archive = await use('pdf-to-pdfa', [a], { level: '2b' });
    assert.match(await text(archive.files[0]), /daily ledger/);
  });

  test('repair a cut-off file', async () => {
    const broken = at('broken.pdf');
    fs.writeFileSync(broken, fs.readFileSync(a).subarray(0, -400));
    assert.equal(await pages((await use('repair', [broken])).files[0]), 3);
  });

  test('read the text of a scan', async () => {
    const { files } = await use('ocr', [scan], { langs: ['eng'] });
    assert.match(await text(files[0]), /daily ledger of arrivals/);
  });

  test('pictures to PDF, also formats only the browser can read', async () => {
    const svg = at('logo.svg');
    fs.writeFileSync(
      svg,
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#2666ab"/></svg>',
    );
    const o = { size: 'a4', orientation: 'auto', margin: 10 };
    assert.equal(await pages((await use('image-to-pdf', [png, svg], o)).files[0]), 2);
    const scanned = await use('scan', [png], { ...o, ocrAfter: true });
    assert.match(await text(scanned.files[0]), /evening bell/);
  });

  test('a web file to PDF', async () => {
    const page = at('page.html');
    fs.writeFileSync(page, '<title>Notes</title><h1>Harbour notes</h1><p>Low tide at noon.</p>');
    const o = { size: 'a4', landscape: false, margin: 36, width: 1000, background: true };
    assert.match(await text((await use('html-to-pdf', [page], o)).files[0]), /Low tide at noon/);
  });

  test('PDF to pictures, Word, PowerPoint, Excel and Markdown', async () => {
    const shots = await use('pdf-to-image', [a], { mode: 'pages', format: 'jpg', dpi: 100 });
    assert.equal(shots.files.length, 3);
    for (const [tool, ext] of [
      ['pdf-to-word', '.docx'],
      ['pdf-to-ppt', '.pptx'],
      ['pdf-to-excel', '.xlsx'],
      ['pdf-to-markdown', '.md'],
    ]) {
      const { files } = await use(tool, [a], { mode: 'pages' });
      assert.equal(path.extname(files[0]), ext);
      assert.ok(fs.statSync(files[0]).size > 200, tool);
    }
  });

  test('edit, sign, page numbers and watermark', async () => {
    const box = { page: 0, x: 60, y: 300, w: 300, h: 30, id: 'e1' };
    const words = {
      ...box,
      type: 'text',
      text: 'Checked by the clerk',
      font: 'Arial',
      size: 14,
      color: '#112233',
    };
    assert.match(
      await text((await use('edit', [a], { elements: [words] })).files[0]),
      /Checked by the clerk/,
    );
    const image = `data:image/png;base64,${fs.readFileSync(png).toString('base64')}`;
    const sign = await use('sign', [a], { elements: [{ ...box, type: 'image', src: image }] });
    assert.equal(await pages(sign.files[0]), 3);
    const n = await use('numbers', [a], { ...numberDefaults, format: 'Sheet {n}' });
    assert.equal((await engine('findText', { path: n.files[0], terms: ['Sheet 3'] }, quiet)).length, 1);
    const mark = {
      kind: 'text',
      text: 'DRAFT COPY',
      font: 'Arial',
      size: 60,
      color: '#cc0000',
      opacity: 0.3,
      rotation: -45,
      position: 'mc',
      from: 1,
      to: 0,
    };
    const [marked] = (await use('watermark', [a], mark)).files;
    assert.equal((await engine('findText', { path: marked, terms: ['DRAFT'] }, quiet)).length, 3);
  });

  test('sign with a certificate kept on the phone', async () => {
    const made: any = await phone.page.evaluate(() =>
      (window as any).paperloom.call('seal-create', 'Asha Rao', 'asha@example.com'),
    );
    assert.ok(made.ok, made.message);
    const { files } = await use('sign', [a], { elements: [], seal: true });
    const [seal] = await engine('verify', { path: files[0] }, quiet);
    assert.equal(seal.intact, true);
  });

  test('crop, redact, protect and unlock', async () => {
    const cropped = await use('crop', [a], { rects: { 0: [50, 50, 400, 500] } });
    const info = await engine('info', { path: cropped.files[0] }, quiet);
    assert.ok(info.sizes[0].w < 400);
    const areas = await engine('findText', { path: a, terms: ['4417-221'] }, quiet);
    const clean = await use('redact', [a], { areas, terms: ['4417-221'] });
    assert.doesNotMatch(await text(clean.files[0]), /4417-221/);
    const locked = await use('protect', [a], { password: 'tide-table' });
    assert.ok((await engine('info', { path: locked.files[0] }, quiet)).needsPassword);
    const open = await use('unlock', [{ file: locked.files[0], password: 'tide-table' }]);
    assert.equal(await pages(open.files[0]), 3);
  });

  test('forms, compare and summarize', async () => {
    const paper = await paperFormPdf(at('form.pdf'));
    const fields = await engine('detectFields', { path: paper }, quiet);
    const form = await use('forms', [paper], { mode: 'create', fields });
    const [first] = await engine('readFields', { path: form.files[0] }, quiet);
    // Hindi is drawn by the phone's browser, which has the fonts and joins the letters
    const values = [{ page: first.page, index: first.index, value: 'आशा राव' }];
    const filled = await use('forms', [form.files[0]], { mode: 'fill', values });
    assert.equal((await engine('readFields', { path: filled.files[0] }, quiet))[0].value, 'आशा राव');
    const x = await linesPdf(at('x.pdf'), ['The quay opens at six.']);
    const y = await linesPdf(at('y.pdf'), ['The quay opens at seven.']);
    const { r } = await use('compare', [x, y], { report: true });
    assert.ok(r.data.changes.length);
    assert.equal(r.outputs.length, 1);
    assert.ok((await use('summarize', [a], { length: 'short' })).r.data);
  });

  test('translate, with a language pack that is kept for next time', async () => {
    const en = await linesPdf(at('en.pdf'), ['The harbour opens at six in the morning.']);
    for (const pair of [
      { from: 'en', to: 'es' },
      { from: 'en', to: 'es' },
    ])
      assert.match(await text((await use('translate', [en], pair)).files[0]), /puerto|mañana|seis/i);
    assert.equal(
      phone.log.filter((l) => l.op === 'store-begin' && /ready\.json$/.test(l.args.name)).length,
      1,
    );
  });

  test('stopping a job really stops it', async () => {
    const r: any = await phone.page.evaluate(async (p) => {
      const w = (window as any).paperloom;
      const job = w.call('run', 'stop-me', 'ocr', [{ path: p }], { langs: ['eng'], force: true });
      setTimeout(() => w.call('cancel', 'stop-me'), 300);
      return job;
    }, phone.doc(scan));
    assert.equal(r.code, 'cancelled');
  });
});

describe('phone screens', () => {
  const hand = new Phone(at('hand'));
  let a: string;
  const current = () => hand.page.locator('.stack > .page:not([hidden])');
  const open = async (tool: string, files: string[]) => {
    await hand.page.locator(`.home [data-tool="${tool}"]`).first().tap();
    hand.picks = files;
    await current().locator('.tray').tap();
  };
  const finish = async () => {
    await current().locator('.go:not([disabled])').tap();
    await current().locator('.dcard').waitFor();
    return hand.log
      .filter((l) => l.op === 'store-begin' && l.args.kind === 'download')
      .map((l) => path.join(at('hand'), 'saved', l.args.folder ?? '', l.args.name))
      .pop()!;
  };
  before(async () => {
    fs.mkdirSync(at('hand'));
    a = await textPdf(at('tide.pdf'), 3);
    await hand.start();
    await hand.page.locator('.home').waitFor();
  });
  after(() => hand.stop());

  test('tools that a phone cannot run are not offered', async () => {
    assert.equal(await hand.page.locator('.home [data-tool="word-to-pdf"]').count(), 0);
    assert.equal(await hand.page.locator('.home [data-tool="merge"]').count(), 1);
  });

  test('a finger can draw on a page, and the result is saved', async () => {
    await open('edit', [a]);
    const line = await current().locator('.tline').first().boundingBox();
    await hand.page.touchscreen.tap(line!.x + 20, line!.y + line!.height / 2);
    await hand.page.keyboard.press('End');
    await hand.page.keyboard.type(' at dawn');
    await current().getByRole('button', { name: 'Rectangle' }).tap();
    const sheet = (await current().locator('.sheet').first().boundingBox())!;
    const x = sheet.x + 60,
      y = sheet.y + 230;
    await hand.touch([[[x, y]], [[x + 40, y + 30]], [[x + 90, y + 60]]]);
    assert.equal(await current().locator('.ink [data-el]').count(), 2);
    // nobody lifts a finger and taps elsewhere within the same few milliseconds
    await hand.page.waitForTimeout(400);
    const saved = await finish();
    assert.match(await text(saved), /Ledger page 1\s+at dawn/);
  });

  test('back leaves a finished page, and asks before losing work', async () => {
    await hand.back();
    await hand.page.locator('.home').waitFor();
    await open('remove', [a]);
    await current().locator('.pcard').nth(1).tap();
    await hand.back();
    await hand.page.getByRole('button', { name: 'Keep working' }).tap();
    await current().getByText('2 pages will stay').waitFor();
    await hand.back();
    await hand.page.getByRole('button', { name: 'Discard' }).tap();
    await hand.page.locator('.home .quickacts').waitFor();
    await hand.back();
    for (let i = 0; i < 40 && !hand.log.some((l) => l.op === 'exit'); i++) await hand.page.waitForTimeout(50);
    assert.ok(hand.log.some((l) => l.op === 'exit'));
  });

  test('two fingers zoom a document', async () => {
    hand.picks = [a];
    await hand.page.getByRole('button', { name: 'Open PDF' }).tap();
    const first = current().locator('.pdfViewer .page').first();
    await first.locator('.textLayer span').first().waitFor();
    const before = (await first.boundingBox())!.width;
    await hand.touch([
      [
        [180, 400],
        [230, 400],
      ],
      [
        [160, 400],
        [250, 400],
      ],
      [
        [130, 400],
        [280, 400],
      ],
      [
        [100, 400],
        [310, 400],
      ],
    ]);
    await hand.page.waitForTimeout(500);
    assert.ok((await first.boundingBox())!.width > before * 1.8);
  });
});
