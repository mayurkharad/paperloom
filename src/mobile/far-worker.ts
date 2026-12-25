/**
 * Text recognition runs in a worker of its own, started by the engine, which is a worker too. Android's web
 * view cannot load the script of a worker inside a worker (its request never reaches Web.kt), so the page
 * starts it instead, see Helper in host.ts. This looks like a Worker and passes everything on.
 */
export class FarWorker {
  onmessage: ((e: { data: any }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  private port: MessagePort;
  constructor(url: string) {
    const { port1, port2 } = new MessageChannel();
    this.port = port1;
    port1.onmessage = ({ data: m }) =>
      'error' in m ? this.onerror?.({ message: m.error }) : this.onmessage?.({ data: m.data });
    (self as any).postMessage({ type: 'spawn', url, port: port2 }, [port2]);
  }
  postMessage(data: any) {
    this.port.postMessage({ data });
  }
  terminate() {
    this.port.postMessage({ end: true });
    this.port.close();
  }
}
