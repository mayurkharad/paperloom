import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import QR from 'qrcode';
import { tempDir } from './runner.ts';

let server: http.Server | null = null;
/** This computer's address on the local network, skipping virtual adapters. */
function address(): string | null {
  const list = Object.entries(os.networkInterfaces()).flatMap(([name, a]) =>
    (a ?? [])
      .filter((x) => x.family === 'IPv4' && !x.internal && !x.address.startsWith('169.254.'))
      .map((x) => ({ name, ip: x.address })),
  );
  const rank = (x: { name: string; ip: string }) =>
    (/virtual|vether|docker|wsl|vmware|vbox|hyper-v|tailscale|zerotier|utun|bridge/i.test(x.name) ||
    x.ip.startsWith('100.')
      ? 10
      : 0) + (x.ip.startsWith('192.168.') ? 0 : x.ip.startsWith('10.') ? 1 : 2);
  return list.sort((a, b) => rank(a) - rank(b))[0]?.ip ?? null;
}
const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Send to Paperloom</title><style>:root{color-scheme:light dark}body{font:17px/1.45 system-ui;margin:0;padding:28px 22px;background:#f1f5f3;color:#14201c;min-height:100vh;box-sizing:border-box}h1{font-size:24px;margin:0 0 6px}p{margin:0 0 22px;color:#51625b}label{display:block;background:#0e6b55;color:#fff;text-align:center;font-weight:600;padding:18px;border-radius:14px;margin-bottom:12px}label.b{background:#fff;color:#0e6b55;border:1.5px solid #b9cdc5}input{position:absolute;opacity:0;pointer-events:none}#s{margin-top:18px;font-weight:600}img{width:84px;height:110px;object-fit:cover;border-radius:8px;margin:8px 8px 0 0}@media(prefers-color-scheme:dark){body{background:#101614;color:#e7eeeb}p{color:#9db0a8}label.b{background:#18201d;color:#6fd3b5;border-color:#2f4139}}</style><h1>Send pages to your computer</h1><p>Take a photo of each page. It appears in Paperloom right away.</p><label>Take a photo<input id="c" type="file" accept="image/*" capture="environment"></label><label class="b">Choose from photos<input id="g" type="file" accept="image/*" multiple></label><div id="s" role="status"></div><div id="t"></div><script>let n=0;const s=document.getElementById('s');async function send(fs){for(const f of fs){s.textContent='Sending…';try{const r=await fetch(location.pathname+'/photo?name='+encodeURIComponent(f.name),{method:'POST',body:f});if(!r.ok)throw 0;n++;s.textContent=n+(n===1?' page':' pages')+' sent';const i=new Image();i.src=URL.createObjectURL(f);t.append(i)}catch{s.textContent='That photo did not arrive. Check that Paperloom is still open, then try again.'}}}c.onchange=e=>{send([...e.target.files]);e.target.value=''};g.onchange=c.onchange</script></html>`;

export async function startPhone(onPhoto: (p: string) => void): Promise<{ url: string; qr: string } | null> {
  stopPhone();
  const ip = address();
  if (!ip) return null;
  const token = randomBytes(9).toString('base64url');
  const dir = tempDir('phone');
  let n = 0;
  const s = http.createServer((q, r) => {
    const u = new URL(q.url ?? '/', 'http://x');
    // the address holds a one-time secret; anything else gets nothing
    if (u.pathname === `/${token}` && q.method === 'GET') {
      r.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
      });
      r.end(PAGE);
      return;
    }
    if (u.pathname === `/${token}/photo` && q.method === 'POST') {
      const ext = (
        /\.(jpe?g|png|webp|heic|heif|avif)$/i.exec(u.searchParams.get('name') ?? '')?.[1] ?? 'jpg'
      ).toLowerCase();
      const file = path.join(dir, `Page ${++n}.${ext}`);
      const w = fs.createWriteStream(file);
      let size = 0;
      q.on('data', (c) => {
        size += c.length;
        if (size > 60e6) {
          q.destroy();
          w.destroy();
          fs.rmSync(file, { force: true });
        }
      });
      q.pipe(w);
      w.on('finish', () => {
        r.writeHead(204);
        r.end();
        if (size > 100) onPhoto(file);
      });
      return;
    }
    r.writeHead(404);
    r.end();
  });
  server = s;
  await new Promise<void>((ok, no) => {
    s.once('error', no);
    s.listen(0, '0.0.0.0', ok);
  });
  const url = `http://${ip}:${(s.address() as any).port}/${token}`;
  return {
    url,
    qr: await QR.toString(url, { type: 'svg', margin: 0, color: { dark: '#14201c', light: '#0000' } }),
  };
}
export function stopPhone() {
  server?.closeAllConnections();
  server?.close();
  server = null;
}
