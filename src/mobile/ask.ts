/** Questions from a worker to the page, for things only the page or Android itself can do. */
const open = new Map<number, { ok: (v: any) => void; no: (e: any) => void }>();
let n = 0;
export function ask<T = any>(what: string, args: any, transfer: Transferable[] = []): Promise<T> {
  const id = ++n;
  return new Promise((ok, no) => {
    open.set(id, { ok, no });
    (self as any).postMessage({ type: 'ask', id, what, args }, transfer);
  });
}
export function answer(m: { id: number; ok: boolean; value?: any; code?: string; message?: string }) {
  const w = open.get(m.id);
  open.delete(m.id);
  if (m.ok) w?.ok(m.value);
  else w?.no(Object.assign(new Error(m.message), { code: m.code }));
}
