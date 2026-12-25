import { utilityProcess, type UtilityProcess } from 'electron';
import path from 'node:path';

export type OnProgress = (done: number, total: number, label?: string) => void;
export class ToolError extends Error {
  code: string;
  detail?: string;
  constructor(code: string, message: string, detail?: string) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

/** One PDF engine in its own process, so heavy work never freezes the window and can be stopped at once. */
export class Engine {
  private proc: UtilityProcess | null = null;
  private pending = new Map<
    number,
    { ok: (v: any) => void; no: (e: Error) => void; progress?: OnProgress }
  >();
  private seq = 0;
  private stopped = false;

  private start() {
    if (this.proc) return this.proc;
    const p = utilityProcess.fork(path.join(import.meta.dirname, 'engine.js'), [], {
      serviceName: 'Paperloom engine',
      stdio: process.env.PAPERLOOM_DEBUG ? 'inherit' : 'ignore',
      execArgv: ['--max-old-space-size=6144'],
    });
    p.on('message', (m: any) => {
      const w = this.pending.get(m.id);
      if (!w) return;
      if (m.type === 'progress') w.progress?.(m.done, m.total, m.label);
      else if (m.type === 'done') {
        this.pending.delete(m.id);
        w.ok(m.result);
      } else {
        this.pending.delete(m.id);
        w.no(
          new ToolError(m.code, m.message || 'Something went wrong while working on this file.', m.detail),
        );
      }
    });
    p.on('exit', () => {
      this.proc = null;
      const e = this.stopped
        ? new ToolError('cancelled', 'Stopped.')
        : new ToolError(
            'crash',
            'This file was too large or too damaged to finish. Try the Repair tool, or split it into smaller parts first.',
          );
      for (const w of this.pending.values()) w.no(e);
      this.pending.clear();
    });
    this.proc = p;
    return p;
  }
  call<T = any>(op: string, args: any, progress?: OnProgress): Promise<T> {
    if (this.stopped) return Promise.reject(new ToolError('cancelled', 'Stopped.'));
    return new Promise((ok, no) => {
      const id = ++this.seq;
      this.pending.set(id, { ok, no, progress });
      this.start().postMessage({ id, op, args });
    });
  }
  stop() {
    this.stopped = true;
    this.proc?.kill();
  }
}
