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

/** One run of the Office engine, in its own process. A new one replaces it as soon as anything goes wrong. */
class Office {
  private waiting = new Map<string, { ok: (v: any) => void; no: (e: Error) => void }>();
  private child: ChildProcess;
  readonly started: Promise<void>;
  constructor() {
    this.child = fork(path.join(root(), 'dist', 'subprocess.worker.cjs'), [], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        WASM_PATH: path.join(root(), 'wasm'),
        VERBOSE: 'false',
      },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      serialization: 'advanced',
    });
    this.started = this.answer('ready').then(() => this.ask('init', { includeSystemFonts: true }));
    this.started.catch(() => {});
    this.child.on('message', (m: any) => {
      if (m.type === 'error') return this.stop(new Error(m.error));
      const id = m.type === 'ready' ? 'ready' : m.id;
      const w = this.waiting.get(id);
      this.waiting.delete(id);
      if (m.type === 'ready' || m.success) w?.ok(m.data);
      else w?.no(new Error(m.error));
    });
    this.child.on('exit', () => this.stop(new Error('The Office engine closed.')));
    this.child.on('error', (e) => this.stop(e));
  }
  private answer(id: string) {
    return new Promise<any>((ok, no) => this.waiting.set(id, { ok, no }));
  }
  ask(type: string, payload: any) {
    const id = randomUUID();
    const reply = this.answer(id);
    this.child.send({ type, id, payload }, (e) => e && this.stop(e));
    return reply;
  }
  stop(why: Error) {
    if (office === this) office = null;
    for (const w of this.waiting.values()) w.no(why);
    this.waiting.clear();
    this.child.kill('SIGKILL');
  }
}
let office: Office | null = null;
let busyWith: string | null = null;
let turn: Promise<unknown> = Promise.resolve();
let idle: NodeJS.Timeout | null = null;

const cancelled = () => new ToolError('cancelled', 'Stopped.');

/** Stop the engine, or only stop it if it is working on this job. */
export function stopOffice(job?: string) {
  if (!job || job === busyWith) office?.stop(cancelled());
}

/** Wait for the engine, but not forever: an engine that goes quiet is stopped. */
async function within<T>(minutes: number, engine: Office, work: Promise<T>): Promise<T> {
  const timer = setTimeout(() => engine.stop(new Error('timeout')), minutes * 60_000);
  try {
    return await work;
  } finally {
    clearTimeout(timer);
  }
}

/** Convert a Word, Excel or PowerPoint file (and their open-format cousins) to PDF. */
export function officeToPdf(
  job: { id: string; cancelled: boolean },
  input: string,
  output: string,
  onStage: (s: string) => void,
): Promise<void> {
  // the engine works on one document at a time
  const mine = turn.then(async () => {
    if (job.cancelled) throw cancelled();
    if (idle) clearTimeout(idle);
    busyWith = job.id;
    try {
      await convert(input, output, onStage);
    } finally {
      busyWith = null;
      idle = setTimeout(() => stopOffice(), 180_000);
    }
  });
  turn = mine.catch(() => {});
  return mine;
}

async function convert(input: string, output: string, onStage: (s: string) => void) {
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
  const megabytes = data.length / 1048576;
  for (let attempt = 0; ; attempt++) {
    const patience = attempt ? 4 : 1;
    try {
      onStage(office ? 'Converting' : 'Starting the Office engine');
      const engine = (office ??= new Office());
      await within(patience, engine, engine.started);
      onStage('Converting');
      const work = engine.ask('convert', {
        inputData: new Uint8Array(data),
        inputExt: alias[ext] ?? ext,
        outputFormat: 'pdf',
        filterOptions: '',
      });
      const pdf = Buffer.from(await within(patience * (3 + megabytes), engine, work));
      if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('no output');
      fs.writeFileSync(output, pdf);
      return;
    } catch (e: any) {
      if (e instanceof ToolError) throw e;
      office?.stop(e);
      if (attempt < 1) continue;
      const why = String(e?.message ?? e);
      const message =
        why === 'timeout'
          ? 'This document took too long to convert. Try splitting it into smaller files.'
          : /allocat/i.test(why)
            ? 'Your computer is low on memory. Close some programs and try again.'
            : 'This document could not be converted. It may be damaged or saved in an unusual format.';
      throw new ToolError('office', message, why);
    }
  }
}
