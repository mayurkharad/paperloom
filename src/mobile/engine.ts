import { describe, run } from '../engine/index.ts';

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
/** On Android the engine shares its worker with the job. Stopping a job ends that worker, see host.ts. */
export class Engine {
  async call<T = any>(op: string, args: any, progress?: OnProgress): Promise<T> {
    let last = 0;
    try {
      return (await run(op, args, (d, t, l) => {
        const now = Date.now();
        if (progress && (now - last > 60 || d >= t)) {
          last = now;
          progress(d, t, l);
        }
      })) as T;
    } catch (e) {
      const { code, message, detail } = describe(e);
      throw new ToolError(code, message || 'Something went wrong while working on this file.', detail);
    }
  }
  stop() {}
}
