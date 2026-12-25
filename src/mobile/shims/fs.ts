import { Buffer } from 'buffer';
import { basename, dirname, join } from './path.ts';
import { fileAt, listAt, statAt } from './url.ts';

/**
 * A file system for the engine's worker. Work in progress lives in memory only and disappears with the
 * worker. Documents the person picked (/docs) and downloads that are kept (/data) are read from the
 * Android side when they are needed. Requests wait for their answer, which is allowed inside a worker.
 */
const files = new Map<string, Uint8Array>();
const dirs = new Set<string>(['/', '/tmp', '/out']);
const outside = (p: string) => p.startsWith('/docs/') || p.startsWith('/data/');
/** Files that ship with the app. */
const bundled = (p: string) => p.startsWith('/ocr/');
let keep: (path: string, data: Uint8Array | null) => Promise<any> = async () => {};
const keeping: Promise<any>[] = [];
/** Called for every file that has to outlive this worker. */
export const onKeep = (fn: typeof keep) => void (keep = fn);
/** Resolves when all of those are safely stored. */
export const kept = () => Promise.all(keeping.splice(0));

class FsError extends Error {
  code: string;
  constructor(code: string, p: string) {
    super(`${code}: ${p}`);
    this.code = code;
  }
}
function get(url: string, binary = true): any {
  const r = new XMLHttpRequest();
  r.open('GET', url, false);
  if (binary) r.responseType = 'arraybuffer';
  r.send();
  if (r.status !== 200) return null;
  return binary ? new Uint8Array(r.response) : r.responseText;
}
const seen = (p: string): { size: number; dir: boolean } | null => {
  if (!outside(p)) return null;
  const s = JSON.parse(get(statAt(p), false) ?? 'null');
  return s && s.size >= 0 ? s : null;
};
const bytes = (d: any): Uint8Array =>
  typeof d === 'string'
    ? new TextEncoder().encode(d)
    : d instanceof ArrayBuffer
      ? new Uint8Array(d)
      : new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice();

export function existsSync(p: string) {
  return files.has(p) || dirs.has(p) || !!seen(p);
}
export function readFileSync(p: string, encoding?: string): any {
  const d: Uint8Array | null = files.get(p) ?? (bundled(p) ? get(p) : outside(p) ? get(fileAt(p)) : null);
  if (!d) throw new FsError('ENOENT', p);
  if (encoding) return new TextDecoder().decode(d);
  return Buffer.from(d.buffer as ArrayBuffer, d.byteOffset, d.byteLength);
}
export function writeFileSync(p: string, data: any) {
  const d = bytes(data);
  mkdirSync(dirname(p));
  files.set(p, d);
  if (p.startsWith('/data/') && !p.endsWith('.part')) keeping.push(keep(p, d));
}
export function mkdirSync(p: string, _o?: any) {
  for (let d = p; d !== '/' && d !== '.'; d = dirname(d)) dirs.add(d);
}
export function mkdtempSync(prefix: string) {
  const p = prefix + Math.random().toString(36).slice(2, 8);
  mkdirSync(p);
  return p;
}
export function rmSync(p: string, _o?: any) {
  for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k);
  for (const k of [...dirs]) if (k === p || k.startsWith(`${p}/`)) dirs.delete(k);
  if (p.startsWith('/data/') && !p.endsWith('.part')) keeping.push(keep(p, null));
}
export const rm = (p: string, _o: any, done?: () => void) => {
  rmSync(p);
  done?.();
};
export function statSync(p: string) {
  const f = files.get(p),
    s = f ? { size: f.length, dir: false } : dirs.has(p) ? { size: 0, dir: true } : seen(p);
  if (!s) throw new FsError('ENOENT', p);
  return { size: s.size, mtimeMs: Date.now(), isDirectory: () => s.dir, isFile: () => !s.dir };
}
export function readdirSync(p: string): string[] {
  const root = p === '/' ? '/' : `${p}/`;
  const names = new Set<string>(outside(root) ? JSON.parse(get(listAt(p), false) ?? '[]') : []);
  for (const k of [...files.keys(), ...dirs])
    if (k !== p && k.startsWith(root)) names.add(k.slice(root.length).split('/')[0]);
  return [...names].filter(Boolean).sort();
}
export function copyFileSync(a: string, b: string) {
  writeFileSync(b, readFileSync(a));
}
export function cpSync(a: string, b: string, _o?: any) {
  if (!statSync(a).isDirectory()) return copyFileSync(a, b);
  mkdirSync(b);
  for (const n of readdirSync(a)) cpSync(join(a, n), join(b, n));
}
export function renameSync(a: string, b: string) {
  cpSync(a, b);
  rmSync(a);
}
/** Every file below a folder. */
export function walk(p: string): string[] {
  return readdirSync(p).flatMap((n) =>
    statSync(join(p, n)).isDirectory() ? walk(join(p, n)) : [join(p, n)],
  );
}
export { basename };
export default {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  rm,
  statSync,
  readdirSync,
  copyFileSync,
  cpSync,
  renameSync,
};
