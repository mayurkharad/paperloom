import { Buffer } from 'buffer';

Object.assign(globalThis, {
  Buffer,
  process: {
    env: {},
    pid: 1,
    platform: 'android',
    resourcesPath: '/',
    nextTick: (f: () => void) => queueMicrotask(f),
  },
});
