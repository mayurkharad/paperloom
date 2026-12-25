import { app, net } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ToolError } from './engine.ts';
import snapshot from '../shared/mt-packs.json' with { type: 'json' };

type PackFile = { name: string; type: string; size: number; hash: string; location: string };
type Pack = { from: string; to: string; version: string; files: PackFile[] };

export const ocrDir = () => {
  const d = path.join(app.getPath('userData'), 'ocr');
  fs.mkdirSync(d, { recursive: true });
  return d;
};
export function ensureEnglish() {
  const to = path.join(ocrDir(), 'eng.traineddata.gz');
  if (fs.existsSync(to)) return;
  const from = app.isPackaged
    ? path.join(process.resourcesPath, 'ocr', 'eng.traineddata.gz')
    : path.join(app.getAppPath(), 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz');
  fs.copyFileSync(from, to);
}
export const installedOcr = () => {
  ensureEnglish();
  return fs
    .readdirSync(ocrDir())
    .filter((f) => f.endsWith('.traineddata.gz'))
    .map((f) => f.replace('.traineddata.gz', ''));
};

async function download(url: string, onBytes: (n: number) => void, signal?: AbortSignal): Promise<Buffer> {
  let r: Response;
  try {
    r = await net.fetch(url, { signal, cache: 'no-store' });
  } catch {
    if (signal?.aborted) throw new ToolError('cancelled', 'Stopped.');
    throw new ToolError(
      'offline',
      'The download did not start. Check your internet connection and try again.',
    );
  }
  if (!r.ok || !r.body)
    throw new ToolError('download', `The language pack is not available right now (${r.status}).`);
  const parts: Uint8Array[] = [];
  try {
    for await (const c of r.body as any) {
      parts.push(c);
      onBytes(c.length);
    }
  } catch {
    throw new ToolError(
      signal?.aborted ? 'cancelled' : 'offline',
      signal?.aborted ? 'Stopped.' : 'The download was interrupted. Try again.',
    );
  }
  return Buffer.concat(parts);
}
export async function installOcr(lang: string, progress: (d: number, t: number) => void) {
  if (!/^[a-z_]{3,12}$/i.test(lang)) throw new ToolError('language', 'Unknown language.');
  let got = 0;
  const data = await download(
    `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${lang}@1.0.0/4.0.0_best_int/${lang}.traineddata.gz`,
    (n) => progress((got += n), 6e6),
  );
  if (data[0] !== 0x1f || data[1] !== 0x8b)
    throw new ToolError('download', 'The language pack arrived damaged. Try again.');
  const f = path.join(ocrDir(), `${lang}.traineddata.gz`);
  fs.writeFileSync(f + '.part', data);
  fs.renameSync(f + '.part', f);
}

const mtDir = () => path.join(app.getPath('userData'), 'translate');
let live: Pack[] | null = null;
async function catalog(): Promise<Pack[]> {
  if (live) return live;
  try {
    const r = await net.fetch(
      'https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records',
      { signal: AbortSignal.timeout(8000) },
    );
    const { data } = (await r.json()) as any;
    live = pickPacks(data);
    if (live.length < 20) live = null;
  } catch {
    /* offline: use the list that came with the app */
  }
  return live ?? (snapshot as Pack[]);
}
export function pickPacks(records: any[]): Pack[] {
  const by = new Map<string, Pack>();
  for (const r of records) {
    if (
      r.filter_expression ||
      !r.attachment ||
      !['model', 'lex', 'vocab', 'srcvocab', 'trgvocab'].includes(r.fileType) ||
      /[a-z]/i.test(String(r.version).replace(/^[\d.]+/, ''))
    )
      continue;
    const k = `${r.fromLang}|${r.toLang}|${r.version}`;
    const p =
      by.get(k) ?? ({ from: r.fromLang, to: r.toLang, version: String(r.version), files: [] } as Pack);
    p.files.push({
      name: r.name,
      type: r.fileType,
      size: r.attachment.size,
      hash: r.attachment.hash,
      location: r.attachment.location,
    });
    by.set(k, p);
  }
  const best = new Map<string, Pack>();
  const whole = (p: Pack) =>
    ['model', 'lex'].every((t) => p.files.filter((f) => f.type === t).length === 1) &&
    (p.files.some((f) => f.type === 'vocab') ||
      (p.files.some((f) => f.type === 'srcvocab') && p.files.some((f) => f.type === 'trgvocab')));
  const num = (v: string) => v.split('.').reduce((a, x, i) => a + +x / 100 ** i, 0);
  for (const p of by.values()) {
    const k = `${p.from}|${p.to}`;
    if (whole(p) && (!best.has(k) || num(p.version) > num(best.get(k)!.version))) best.set(k, p);
  }
  return [...best.values()];
}
const packDir = (from: string, to: string) => path.join(mtDir(), `${from}-${to}`);
const hasPack = (from: string, to: string) => fs.existsSync(path.join(packDir(from, to), 'ready.json'));

/** Languages available for translation and whether they are already on this computer. */
export async function mtLanguages() {
  const c = await catalog();
  const codes = new Set(c.flatMap((p) => [p.from, p.to]));
  return [...codes].map((code) => {
    const size = (a: string, b: string) =>
      c.find((p) => p.from === a && p.to === b)?.files.reduce((s, f) => s + f.size, 0) ?? 0;
    return {
      code,
      from: code === 'en' || c.some((p) => p.from === code && p.to === 'en'),
      to: code === 'en' || c.some((p) => p.from === 'en' && p.to === code),
      hasFrom: code === 'en' || hasPack(code, 'en'),
      hasTo: code === 'en' || hasPack('en', code),
      sizeFrom: size(code, 'en'),
      sizeTo: size('en', code),
    };
  });
}
/** Folders needed to go from one language to another, fetching any that are missing. */
export async function mtPacks(
  from: string,
  to: string,
  progress: (d: number, t: number, label?: string) => void,
): Promise<{ dir: string }[]> {
  if (from === to) throw new ToolError('language', 'Choose two different languages.');
  const legs =
    from === 'en' || to === 'en'
      ? [[from, to]]
      : [
          [from, 'en'],
          ['en', to],
        ];
  const missing = legs.filter(([a, b]) => !hasPack(a, b));
  if (missing.length) {
    const c = await catalog();
    const packs = missing.map(([a, b]) => {
      const p = c.find((x) => x.from === a && x.to === b);
      if (!p) throw new ToolError('language', 'This language pair is not available.');
      return p;
    });
    const total = packs.reduce((s, p) => s + p.files.reduce((q, f) => q + f.size, 0), 0);
    let got = 0;
    for (const p of packs) {
      const dir = packDir(p.from, p.to);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      for (const f of p.files) {
        const data = await download(
          `https://firefox-settings-attachments.cdn.mozilla.net/${f.location}`,
          (n) => progress((got += n), total, 'Downloading language pack (first time only)'),
        );
        if (createHash('sha256').update(data).digest('hex') !== f.hash)
          throw new ToolError('download', 'The language pack arrived damaged. Try again.');
        fs.writeFileSync(path.join(dir, path.basename(f.name)), data);
      }
      fs.writeFileSync(path.join(dir, 'ready.json'), JSON.stringify({ version: p.version }));
    }
  }
  return legs.map(([a, b]) => ({ dir: packDir(a, b) }));
}
