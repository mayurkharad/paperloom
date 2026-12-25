import { netAt } from './url.ts';

/** The three things the shared code asks Electron for, answered for Android. */
export const app = {
  isPackaged: true,
  getPath: (what: string) => (what === 'temp' ? '/tmp' : what === 'userData' ? '/data' : '/out'),
  getAppPath: () => '/',
};
/** Downloads go through the Android side, which only allows the two servers that hold language packs. */
export const net = { fetch: (url: string, o?: RequestInit) => fetch(netAt(url), o) };
