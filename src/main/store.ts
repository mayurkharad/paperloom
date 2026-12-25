import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export type Recent = { path: string; name: string; at: number; page?: number };
export type Settings = {
  theme: 'system' | 'light' | 'dark';
  saveMode: 'beside' | 'folder';
  saveFolder: string;
  recents: Recent[];
  signatures: { id: string; kind: 'signature' | 'initials' | 'stamp'; src: string; ratio: number }[];
  workflows: { id: string; name: string; steps: { tool: string; options: any }[] }[];
  toolOptions: Record<string, any>;
  aiKey?: string;
  sealPassword?: string;
  sealName?: string;
  window?: { width: number; height: number; x?: number; y?: number; max?: boolean };
};
const defaults = (): Settings => ({
  theme: 'system',
  saveMode: 'beside',
  saveFolder: path.join(app.getPath('documents'), 'Paperloom'),
  recents: [],
  signatures: [],
  workflows: [],
  toolOptions: {},
});
const file = () => path.join(app.getPath('userData'), 'settings.json');
let cache: Settings | null = null;

export function settings(): Settings {
  if (!cache) {
    try {
      cache = { ...defaults(), ...JSON.parse(fs.readFileSync(file(), 'utf8')) };
    } catch {
      cache = defaults();
    }
  }
  return cache!;
}
export function saveSettings(patch: Partial<Settings>): Settings {
  cache = { ...settings(), ...patch };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file() + '.tmp', JSON.stringify(cache, null, 1));
  fs.renameSync(file() + '.tmp', file());
  return cache;
}
export const lock = (s: string) =>
  safeStorage.isEncryptionAvailable()
    ? 'e:' + safeStorage.encryptString(s).toString('base64')
    : 'p:' + Buffer.from(s).toString('base64');
export const unlock = (s?: string) => {
  if (!s) return '';
  try {
    return s.startsWith('e:')
      ? safeStorage.decryptString(Buffer.from(s.slice(2), 'base64'))
      : Buffer.from(s.slice(2), 'base64').toString();
  } catch {
    return '';
  }
};
/** What the window may see: never the stored secrets themselves. */
export const publicSettings = () => {
  const { aiKey, sealPassword, ...rest } = settings();
  return { ...rest, hasAiKey: !!aiKey, hasSeal: !!sealPassword };
};

export function addRecent(p: string, page?: number) {
  const old = settings().recents.find((r) => r.path === p);
  const recents = [
    { path: p, name: path.basename(p), at: Date.now(), page: page ?? old?.page },
    ...settings().recents.filter((r) => r.path !== p),
  ].slice(0, 30);
  saveSettings({ recents });
}
