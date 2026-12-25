/** The PDF engine on its own, without the app window. Run with: npm test */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { before, describe, test } from 'node:test';
import JSZip from 'jszip';
import { run } from '../src/engine/index.ts';
import { linesPdf, paperFormPdf, textPdf, workspace } from './fixtures.ts';

const at = workspace();
const op = (name: string, args: object) => run(name, args, () => {});
const info = (path: string, password?: string) => op('info', { path, password });
const text = async (path: string) => ((await op('text', { path })) as string[]).join('\n');
const ledger = at('ledger.pdf');

before(() => textPdf(ledger, 6));

describe('pages', () => {
  test('combining keeps every page, in order', async () => {
    const other = await textPdf(at('other.pdf'), 2, 'Report');
    const inputs = [
      { path: ledger, title: 'Ledger' },
      { path: other, title: 'Report', rotate: 90 },
    ];
    await op('merge', { inputs, output: at('merged.pdf'), bookmarks: true });
    const r = await info(at('merged.pdf'));
    assert.equal(r.pages, 8);
    assert.match(await text(at('merged.pdf')), /Ledger page 6[\s\S]*Report page 1/);
  });

  test('picking pages follows the order asked for', async () => {
    await op('pickPages', { path: ledger, groups: [[4, 0]], outputs: [at('picked.pdf')] });
    assert.match(await text(at('picked.pdf')), /page 5[\s\S]*page 1/);
  });

  test('rearranging can add blank pages and repeat pages', async () => {
    const slots = [{ blank: { w: 300, h: 400 } }, { src: 0, page: 2 }, { src: 0, page: 2, rotate: 90 }];
    await op('organize', { inputs: [ledger], slots, output: at('organized.pdf') });
    const r = await info(at('organized.pdf'));
    assert.equal(r.pages, 3);
    assert.deepEqual([r.sizes[0].w, r.sizes[0].h], [300, 400]);
  });
});

describe('care', () => {
  test('repair rebuilds a file that lost its index', async () => {
    const whole = fs.readFileSync(ledger).toString('latin1');
    fs.writeFileSync(
      at('broken.pdf'),
      Buffer.from(whole.replace(/startxref\s+\d+/, 'startxref\n99'), 'latin1'),
    );
    const r = await op('repair', { path: at('broken.pdf'), output: at('fixed.pdf') });
    assert.equal(r.pages, 6);
    assert.equal(r.wasBroken, true);
    assert.match(await text(at('fixed.pdf')), /Ledger page 6/);
  });

  test('repair refuses a file that was never a PDF', async () => {
    fs.writeFileSync(at('junk.pdf'), 'hello world');
    await assert.rejects(op('repair', { path: at('junk.pdf'), output: at('no.pdf') }), {
      code: 'unrecoverable',
    });
  });

  test('making smaller never loses text', async () => {
    await op('compress', { path: ledger, output: at('small.pdf'), level: 'recommended' });
    assert.equal(await text(at('small.pdf')), await text(ledger));
  });

  test('scanned pages become searchable', async () => {
    const jpg = await op('pdfToImages', {
      path: ledger,
      outputPrefix: at('scan'),
      format: 'jpg',
      dpi: 200,
      quality: 85,
    });
    await op('imagesToPdf', {
      inputs: [{ path: jpg[0] }],
      output: at('scan.pdf'),
      size: 'a4',
      orientation: 'auto',
      margin: 0,
    });
    assert.equal((await text(at('scan.pdf'))).trim(), '');
    const langDir = 'node_modules/@tesseract.js-data/eng/4.0.0_best_int';
    await op('ocr', { path: at('scan.pdf'), output: at('read.pdf'), langs: ['eng'], langDir });
    assert.match(await text(at('read.pdf')), /harbour office keeps a daily ledger/i);
  });
});

describe('privacy', () => {
  const password = 'pä ss 1';

  test('a password locks the file, and only that password opens it', async () => {
    const allow = { print: true, copy: false, edit: false, annotate: false };
    await op('protect', { path: ledger, output: at('locked.pdf'), userPassword: password, allow });
    assert.equal((await info(at('locked.pdf'))).needsPassword, true);
    const wrong = op('unlock', { path: at('locked.pdf'), password: 'nope', output: at('open.pdf') });
    await assert.rejects(wrong, { code: 'wrong-password' });
    await op('unlock', { path: at('locked.pdf'), password, output: at('open.pdf') });
    assert.equal((await info(at('open.pdf'))).encrypted, false);
  });

  test('blacked-out words are gone from the file, not just covered', async () => {
    const terms = ['4417-22', 'harbour office'];
    const areas = await op('findText', { path: ledger, terms });
    assert.equal(areas.length, 12);
    await op('redact', {
      path: ledger,
      output: at('redacted.pdf'),
      areas,
      color: '#000000',
      terms,
      scrub: true,
    });
    const left = await text(at('redacted.pdf'));
    assert.doesNotMatch(left, /4417|harbour office/i);
    assert.match(left, /Each entry is checked twice/);
  });

  test('private details are found by kind, and look-alikes are left alone', async () => {
    const lines = ['Mail anna@example.com', 'Card 4111 1111 1111 1111', 'Typo 4111 1111 1111 1112'];
    const path = await linesPdf(at('private.pdf'), lines);
    const find = async (kind: string) =>
      (await op('findText', { path, terms: [], patterns: [kind] })).map((h: { term: string }) => h.term);
    assert.deepEqual(await find('email'), ['anna@example.com']);
    assert.deepEqual(await find('card'), ['4111 1111 1111 1111']);
  });

  test('private details are found when they run over two lines', async () => {
    const path = await linesPdf(at('wrapped.pdf'), [
      'Please make payments to GB82 WEST 1234',
      '5698 7654 32 only, or write to jane@example.',
      'com and call the office on +44 20',
      '7946 0958 before noon.',
      '1200',
      '3400500',
      '5600700',
    ]);
    const find = async (...patterns: string[]) => {
      const hits: { term: string }[] = await op('findText', { path, terms: [], patterns });
      return [...new Set(hits.map((h) => h.term))];
    };
    assert.deepEqual(await find('iban'), ['GB82 WEST 1234 5698 7654 32']);
    assert.deepEqual(await find('email'), ['jane@example.com']);
    assert.deepEqual(await find('phone'), ['+44 20 7946 0958']);
    assert.deepEqual(await find('card'), []);
  });

  test('a certificate seal notices later changes', async () => {
    const identity = at('id.p12');
    await op('makeIdentity', {
      name: 'Test Signer',
      email: 't@example.com',
      password: 'pw',
      output: identity,
    });
    const rect = [300, 700, 500, 760];
    await op('sign', { path: ledger, output: at('sealed.pdf'), identity, password: 'pw', page: 0, rect });
    const [good] = await op('verify', { path: at('sealed.pdf') });
    assert.equal(good.intact, true);
    const bytes = fs.readFileSync(at('sealed.pdf'));
    bytes[600] ^= 1;
    fs.writeFileSync(at('tampered.pdf'), bytes);
    const [bad] = await op('verify', { path: at('tampered.pdf') });
    assert.equal(bad.intact, false);
  });
});

describe('forms', () => {
  test('fields can be added, filled in and read back', async () => {
    const fields = [
      { type: 'text', name: 'Full name', page: 0, rect: [60, 500, 300, 524] },
      { type: 'checkbox', name: 'Agree', page: 0, rect: [60, 540, 76, 556] },
    ];
    await op('addFields', { path: ledger, output: at('form.pdf'), fields });
    const name = (await op('readFields', { path: at('form.pdf') })).find(
      (f: { type: string }) => f.type === 'text',
    );
    const values = [{ page: name.page, index: name.index, value: 'Anna Müller' }];
    await op('fillFields', { path: at('form.pdf'), output: at('filled.pdf'), values, flatten: false });
    const after = await op('readFields', { path: at('filled.pdf') });
    assert.equal(after.find((f: { type: string }) => f.type === 'text').value, 'Anna Müller');
  });

  test('blanks and boxes on a paper form are recognised', async () => {
    const found = await op('detectFields', { path: await paperFormPdf(at('paper-form.pdf')) });
    const types = found.map((f: { type: string }) => f.type);
    assert.ok(types.includes('text') && types.includes('checkbox'), `found ${types}`);
  });
});

describe('conversion', () => {
  const inside = async (file: string, part: string) => {
    const zip = await JSZip.loadAsync(fs.readFileSync(file));
    return zip.file(part)!.async('string');
  };

  test('Word, PowerPoint and Markdown files hold the text of the PDF', async () => {
    await op('toDocx', { path: ledger, output: at('out.docx') });
    await op('toPptx', { path: ledger, output: at('out.pptx') });
    await op('toMarkdown', { path: ledger, output: at('out.md') });
    assert.match(await inside(at('out.docx'), 'word/document.xml'), /Ledger page 1/);
    assert.match(await inside(at('out.pptx'), 'ppt/slides/slide1.xml'), /Ledger page 1/);
    assert.match(fs.readFileSync(at('out.md'), 'utf8'), /^#+ .*Ledger page 1/m);
  });

  test('large numbered titles stay, small running heads go', async () => {
    const path = await textPdf(at('book.pdf'), 4, 'Chapter', 'Harbour handbook');
    await op('toMarkdown', { path, output: at('book.md') });
    const md = fs.readFileSync(at('book.md'), 'utf8');
    assert.match(md, /Chapter page 3/);
    assert.doesNotMatch(md, /Harbour handbook/);
  });

  test('an archive copy declares itself as PDF/A', async () => {
    await op('toPdfA', { path: ledger, output: at('archive.pdf'), level: '2b' });
    assert.match(fs.readFileSync(at('archive.pdf'), 'latin1'), /pdfaid:part/);
  });
});

test('comparing two versions reports what changed', async () => {
  const a = await linesPdf(at('a.pdf'), ['The fee is 400 dollars.', 'Payment is due on Friday.']);
  const b = await linesPdf(at('b.pdf'), ['The fee is 450 dollars.', 'Payment is due on Friday.']);
  const { changes } = await op('compare', { a, b });
  assert.equal(changes.length, 1);
  assert.match(JSON.stringify(changes[0]), /450/);
});
