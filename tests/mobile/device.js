/**
 * Checks that run inside the app on a real Android system, see ToolsTest.kt. Each one uses a tool the way its
 * page does and looks into the saved file with the app's own engine.
 */
(() => {
  const call = async (ch, ...a) => {
    const r = await window.paperloom.call(ch, ...a);
    if (!r.ok) throw new Error(`${ch}: ${r.code} ${r.message}`);
    return r.value;
  };
  const engine = (op, args) => call('engine', op, args);
  const ok = (v, what) => {
    if (!v) throw new Error(what);
  };
  const same = (a, b, what) =>
    ok(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
  const has = (s, re, what = 'text') =>
    ok(re.test(s), `${what}: ${re} is not in “${String(s).slice(0, 300)}”`);
  let n = 0;
  const S = window.samples;
  const use = async (tool, files, options = {}) => {
    const list = files.map((f) => (typeof f === 'string' ? { path: f } : f));
    const r = await call('run', `t${++n}`, tool, list, options);
    same(r.errors, [], tool);
    return Object.assign(
      r.outputs.map((o) => o.path),
      { r },
    );
  };
  const pages = async (path) => (await engine('info', { path })).pages;
  const text = async (path) => (await engine('text', { path })).join(' ');
  const find = (path, term) => engine('findText', { path, terms: [term] });
  const box = { page: 0, x: 60, y: 300, w: 300, h: 30, id: 'e1' };
  const web = { size: 'a4', landscape: false, margin: 36, width: 1000, background: true };

  window.checks = {
    async organize() {
      const [merged] = await use('merge', [S['ledger.pdf'], S['report.pdf']]);
      same(await pages(merged), 5, 'merged pages');
      same((await use('split', [S['ledger.pdf']], { mode: 'every', every: 1 })).length, 3, 'parts');
      const [turned] = await use('rotate', [S['ledger.pdf']], { all: 90 });
      const { sizes } = await engine('info', { path: turned });
      ok(sizes[0].w > sizes[0].h, 'the page was not turned');
    },
    async compress() {
      await use('compress', [S['scan.pdf']], { level: 'strong' });
      const [archive] = await use('pdf-to-pdfa', [S['ledger.pdf']], { level: '2b' });
      has(await text(archive), /daily ledger/);
      same(await pages((await use('repair', [S['broken.pdf']]))[0]), 3, 'repaired pages');
    },
    async ocr() {
      has(await text((await use('ocr', [S['scan.pdf']], { langs: ['eng'] }))[0]), /daily ledger of arrivals/);
    },
    async pictures() {
      const o = { size: 'a4', orientation: 'auto', margin: 10 };
      same(await pages((await use('image-to-pdf', [S['picture.png'], S['logo.svg']], o))[0]), 2, 'pictures');
    },
    async webfile() {
      const [file] = await use('html-to-pdf', [S['page.html']], web);
      has(await text(file), /Low tide at noon/);
      const a4 = await engine('info', { path: file });
      same(a4.pages, 1, 'pages');
      ok(
        Math.abs(a4.sizes[0].w - 595) < 1.5 && Math.abs(a4.sizes[0].h - 842) < 1.5,
        `paper: ${JSON.stringify(a4.sizes)}`,
      );
      const [long] = await use('html-to-pdf', [S['page.html']], { ...web, size: 'long' });
      same(await pages(long), 1, 'one long page');
    },
    async website() {
      const r = await call('run', 'w1', 'html-to-pdf', [], { ...web, url: 'https://example.com/' }).catch(
        (e) => ({ e }),
      );
      if (r.e) throw r.e;
      same(r.errors, [], 'website');
      // the site answers in the language of whoever asks, so only look for enough words
      const words = (await text(r.outputs[0].path)).match(/\p{L}{3,}/gu) ?? [];
      if (words.length < 8) throw new Error(`website: only these words arrived: ${words.join(' ')}`);
      const bad = await window.paperloom.call('run', 'w2', 'html-to-pdf', [], {
        ...web,
        url: 'https://no-such-harbour.invalid/',
      });
      has(JSON.stringify(bad), /could not be found/, 'wrong address');
    },
    async export() {
      same(
        (await use('pdf-to-image', [S['ledger.pdf']], { mode: 'pages', format: 'jpg', dpi: 100 })).length,
        3,
        'jpg',
      );
      for (const tool of ['pdf-to-word', 'pdf-to-ppt', 'pdf-to-excel', 'pdf-to-markdown']) {
        const [f] = await use(tool, [S['ledger.pdf']], { mode: 'pages' });
        ok((await call('stat', [f]))[0].size > 200, tool);
        has(f, /\.(docx|pptx|xlsx|md)$/, tool);
      }
    },
    async marks() {
      const words = {
        ...box,
        type: 'text',
        text: 'Checked by the clerk',
        font: 'Arial',
        size: 14,
        color: '#112233',
      };
      const [edited] = await use('edit', [S['ledger.pdf']], { elements: [words] });
      const [hit] = await find(edited, 'Checked by');
      ok(hit && Math.abs(hit.rect[0] - 60) < 4, `the words are in the wrong place: ${JSON.stringify(hit)}`);
      ok(hit.rect[1] > 295 && hit.rect[1] < 312, `the words are at the wrong height: ${JSON.stringify(hit)}`);
      // the page below the mark must still show
      has(await text(edited), /daily ledger/);
      const mark = {
        kind: 'text',
        text: 'DRAFT COPY',
        font: 'Arial',
        size: 60,
        color: '#cc0000',
        opacity: 0.3,
        rotation: 0,
        position: 'mc',
        from: 1,
        to: 0,
      };
      const [marked] = await use('watermark', [S['ledger.pdf']], mark);
      const hits = await find(marked, 'DRAFT COPY');
      same(
        hits.map((h) => h.page),
        [0, 1, 2],
        'marked pages',
      );
      const { sizes } = await engine('info', { path: marked });
      const mid = (hits[2].rect[0] + hits[2].rect[2]) / 2;
      const mid2 = hits[2].rect[0] + hits[2].rect[2] / 2;
      const off = Math.min(Math.abs(mid - sizes[2].w / 2), Math.abs(mid2 - sizes[2].w / 2));
      ok(off < 8, `the mark is not centred: ${JSON.stringify(hits[2])}`);
    },
    async seal() {
      await call('seal-create', 'Asha Rao', 'asha@example.com');
      const [f] = await use('sign', [S['ledger.pdf']], { elements: [], seal: true });
      const [seal] = await engine('verify', { path: f });
      same(seal.intact, true, 'signature');
    },
    async protect() {
      const [locked] = await use('protect', [S['ledger.pdf']], { password: 'tide-table' });
      ok((await engine('info', { path: locked })).needsPassword, 'no password was set');
      const [open] = await use('unlock', [{ path: locked, password: 'tide-table' }]);
      same(await pages(open), 3, 'unlocked pages');
      const areas = await find(S['ledger.pdf'], '4417-221');
      const [clean] = await use('redact', [S['ledger.pdf']], { areas, terms: ['4417-221'] });
      ok(!/4417-221/.test(await text(clean)), 'the number is still there');
    },
    async forms() {
      const fields = await engine('detectFields', { path: S['form.pdf'] });
      const [form] = await use('forms', [S['form.pdf']], { mode: 'create', fields });
      const [first] = await engine('readFields', { path: form });
      const values = [{ page: first.page, index: first.index, value: 'आशा राव' }];
      const [filled] = await use('forms', [form], { mode: 'fill', values });
      same((await engine('readFields', { path: filled }))[0].value, 'आशा राव', 'Hindi name');
      ok((await use('summarize', [S['ledger.pdf']], { length: 'short' })).r.data, 'summary');
      const c = await use('compare', [S['ledger.pdf'], S['report.pdf']], { report: true });
      ok(c.r.data.changes.length, 'no differences found');
    },
    async translate() {
      const [f] = await use('translate', [S['english.pdf']], { from: 'en', to: 'es' });
      has(await text(f), /puerto|mañana|seis/i);
    },
    async bigfile() {
      const bytes = new Uint8Array(40 << 20).map((_, i) => i % 251);
      const p = await call('temp-file', 'big.bin', bytes);
      const back = await call('read', p);
      same(back.length, bytes.length, 'size');
      for (const i of [0, 1 << 20, 12345678, bytes.length - 1]) same(back[i], i % 251, `byte ${i}`);
    },
    async stop() {
      const job = window.paperloom.call('run', 'stop-me', 'ocr', [{ path: S['scan.pdf'] }], {
        langs: ['eng'],
        force: true,
      });
      setTimeout(() => window.paperloom.call('cancel', 'stop-me'), 300);
      same((await job).code, 'cancelled', 'stopped');
    },
    async walls() {
      const at = (kind, p) =>
        `/~${kind}/${btoa(p).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}/x`;
      for (const p of [
        '/data/../../shared_prefs/vault.xml',
        '/data/../shared_prefs/documents.xml',
        '/etc/hosts',
        '/docs/nothing/x',
      ]) {
        const r = await fetch(at('file', p));
        ok(r.status >= 400, `${p} could be read`);
      }
      same((await (await fetch(at('stat', '/data/../../shared_prefs'))).json()).size, -1, 'climbing out');
      same((await fetch(at('net', 'https://example.com/'))).status, 403, 'other servers');
      same((await fetch(at('net', 'http://cdn.jsdelivr.net/'))).status, 403, 'not encrypted');
      const out = await fetch('https://example.com/', { mode: 'no-cors' }).then(
        () => 'reached',
        () => 'blocked',
      );
      same(out, 'blocked', 'the internet');
      const bad = await window.paperloom.call('open-url', 'file:///etc/hosts');
      same(bad.code, 'address', 'file link');
    },
  };
})();
