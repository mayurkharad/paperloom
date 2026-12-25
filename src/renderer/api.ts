import type { ToolId } from '../shared/tools';

const bridge = (window as any).paperloom as {
  call: (ch: string, ...a: any[]) => Promise<any>;
  on: (ch: string, fn: (...a: any[]) => void) => () => void;
  pathOf: (f: File) => string;
};
export class AppError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
export async function call<T = any>(ch: string, ...a: any[]): Promise<T> {
  const r = await bridge.call(ch, ...a);
  if (r.ok) return r.value;
  throw new AppError(r.code, r.message);
}
export const on = bridge.on;
export const pathOf = bridge.pathOf;
export const engine = <T = any>(op: string, args: any) => call<T>('engine', op, args);

export type Recent = { path: string; name: string; at: number; page?: number };
export type Signature = { id: string; kind: 'signature' | 'initials' | 'stamp'; src: string; ratio: number };
export type Step = { tool: ToolId; options: any };
export type Workflow = { id: string; name: string; steps: Step[] };
export type Settings = {
  theme: 'system' | 'light' | 'dark';
  saveMode: 'beside' | 'folder';
  saveFolder: string;
  recents: Recent[];
  signatures: Signature[];
  workflows: Workflow[];
  toolOptions: Record<string, any>;
  hasAiKey: boolean;
  hasSeal: boolean;
  sealName?: string;
};
export type Info = {
  path: string;
  size: number;
  pages: number;
  damaged: boolean;
  needsPassword: boolean;
  wrongPassword?: boolean;
  encrypted?: boolean;
  sizes: { w: number; h: number; rotate: number }[];
  meta: Record<string, string>;
  outline?: any[];
};
export type OutFile = {
  path: string;
  name: string;
  size: number;
  from?: string;
  note?: string;
  /** On a phone: the folder's name for people, such as Downloads/Paperloom. */
  place?: string;
  folder?: boolean;
};
export type Result = {
  outputs: OutFile[];
  errors: { name: string; code: string; message: string }[];
  data?: any;
};

export const uid = () => Math.random().toString(36).slice(2, 10);
export const bytes = (n: number) =>
  n >= 1073741824
    ? `${(n / 1073741824).toFixed(1)} GB`
    : n >= 1048576
      ? `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB`
      : `${Math.max(1, Math.round(n / 1024))} KB`;
export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const folderOf = (p: string) => {
  const s = p.split(/[\\/]/);
  return s[s.length - 2] ?? '';
};
export const ago = (t: number) => {
  const d = (Date.now() - t) / 1000;
  if (d < 90) return 'just now';
  if (d < 3600) return `${Math.round(d / 60)} min ago`;
  if (d < 86400) return plural(Math.round(d / 3600), 'hour') + ' ago';
  if (d < 172800) return 'yesterday';
  return new Date(t).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: d > 3e7 ? 'numeric' : undefined,
  });
};
