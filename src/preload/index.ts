import { contextBridge, ipcRenderer, webUtils } from 'electron';

contextBridge.exposeInMainWorld('paperloom', {
  /** Answers arrive as plain data ({ ok, value } or { ok, code, message }) because errors lose their details on the way across. */
  call: (ch: string, ...a: any[]) => ipcRenderer.invoke(ch, ...a),
  on: (ch: string, fn: (...a: any[]) => void) => {
    const h = (_e: any, ...a: any[]) => fn(...a);
    ipcRenderer.on(ch, h);
    return () => {
      ipcRenderer.off(ch, h);
    };
  },
  pathOf: (f: File) => {
    const p = webUtils.getPathForFile(f);
    if (p) ipcRenderer.send('grant', p);
    return p;
  },
});
