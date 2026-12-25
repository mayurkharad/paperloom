import { app } from 'electron';
import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ToolError } from './engine.ts';

const root = () =>
  app.isPackaged
    ? path.join(process.resourcesPath, 'soffice')
    : path.join(app.getAppPath(), 'node_modules', '@matbee', 'libreoffice-converter');
let child: ChildProcess | null = null;
let ready: Promise<void> | null = null;
let idle: NodeJS.Timeout | null = null;
const pending = new Map<string, { ok: (v: any) => void; no: (e: Error) => void }>();

function start(): Promise<void> {
  if (ready) return ready;
  ready = new Promise<void>((ok, no) => {
    const c = fork(path.join(root(), 'dist', 'subprocess.worker.cjs'), [], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        WASM_PATH: path.join(root(), 'wasm'),
        VERBOSE: 'false',
      },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      serialization: 'advanced',
    });
    child = c;
    c.on('message', (m: any) => {
      if (m.type === 'ready') send('init', { includeSystemFonts: true }).then(() => ok(), no);
      else if (m.type === 'error') no(new Error(m.error));
      else if (m.type === 'response') {
        const w = pending.get(m.id);
        pending.delete(m.id);
        if (m.success) w?.ok(m.data);
        else w?.no(new Error(m.error));
      }
    });
    c.on('exit', () => {
      if (child === c) {
        child = null;
        ready = null;
      }
      for (const w of pending.values()) w.no(new ToolError('cancelled', 'Stopped.'));
      pending.clear();
      no(new Error('Office engine stopped'));
    });
    c.on('error', no);
  });
  ready.catch(() => stopOffice());
  return ready;
}
function send(type: string, payload: any): Promise<any> {
  return new Promise((ok, no) => {
    const id = randomUUID();
    pending.set(id, { ok, no });
    child?.send({ type, id, payload });
  });
}
export function stopOffice() {
  const c = child;
  child = null;
  ready = null;
  c?.kill();
}

/** Convert a Word, Excel or PowerPoint file (and their open-format cousins) to PDF. */
export async function officeToPdf(
  input: string,
  output: string,
  onStage: (s: string) => void,
): Promise<void> {
  if (idle) clearTimeout(idle);
  const data = fs.readFileSync(input);
  if (!data.length) throw new ToolError('empty', 'This file is empty.');
  const ext = path.extname(input).slice(1).toLowerCase();
  // password-protected OOXML files are wrapped in an OLE container
  if (/^(docx|xlsx|pptx|docm|xlsm|pptm)$/.test(ext) && data.readUInt32BE(0) === 0xd0cf11e0)
    throw new ToolError(
      'password',
      'This file is protected with a password. Open it in Office, remove the password, then try again.',
    );
  const alias: Record<string, string> = {
    docm: 'docx',
    dotx: 'docx',
    xlsm: 'xlsx',
    pptm: 'pptx',
    ppsx: 'pptx',
  };
  for (let attempt = 0; ; attempt++) {
    try {
      onStage(ready ? 'Converting' : 'Starting the Office engine');
      await start();
      onStage('Converting');
      const out = await send('convert', {
        inputData: new Uint8Array(data),
        inputExt: alias[ext] ?? ext,
        outputFormat: 'pdf',
        filterOptions: '',
      });
      const pdf = Buffer.from(out);
      if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('no output');
      fs.writeFileSync(output, pdf);
      break;
    } catch (e: any) {
      if (e instanceof ToolError) throw e;
      stopOffice();
      if (attempt >= 1)
        throw new ToolError(
          'office',
          'This document could not be converted. It may be damaged or saved in an unusual format.',
          String(e?.message ?? e),
        );
    }
  }
  idle = setTimeout(stopOffice, 180000);
}
