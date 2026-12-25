// Draws every icon in build/. Run from the project folder: npx electron scripts/icons
const { app, BrowserWindow } = require('electron');
const fs = require('fs'),
  path = require('path'),
  os = require('os');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'paperloom-icons-')));
app.commandLine.appendSwitch('force-device-scale-factor', '1');

const sheet = 'M8 1.5h12.5l8 8V26a4.5 4.5 0 0 1-4.5 4.5H8A4.5 4.5 0 0 1 3.5 26V6A4.5 4.5 0 0 1 8 1.5z';
// three paper strips, and one bright thread that goes over, under and over
const weave =
  '<path d="M8 6.5h4v19H8zM14 6.5h4v19h-4zM20 11h4v14.5h-4z" fill="#fff"/><path d="M6 14h6.6v4.5H6zM19.4 14H26v4.5h-6.6z" fill="#f5c842"/><path d="M12.6 14h1.4v4.5h-1.4zM18 14h1.4v4.5H18z" fill="#c99a17"/>';
const mark = `<path d="${sheet}" fill="#0b4a3b"/>${weave}`;
const svg = {
  win: `<svg viewBox="0 0 32 32" width="100%" height="100%">${mark}</svg>`,
  mac: `<svg viewBox="0 0 1024 1024" width="100%" height="100%"><rect x="100" y="100" width="824" height="824" rx="186" fill="#0b4a3b"/><g transform="translate(80 80) scale(27)">${weave}</g></svg>`,
  doc: `<svg viewBox="0 0 32 32" width="100%" height="100%"><path d="${sheet}" fill="#fff" stroke="#b3c2bc" stroke-width=".8"/><path d="M8 8h9M8 11.5h12" stroke="#c4d0cb" stroke-width="1.4" stroke-linecap="round"/><path d="M3.5 16h25v8.5h-25z" fill="#0b4a3b"/><path d="M3.5 16h25v1.3h-25z" fill="#f5c842"/><text x="16" y="23.3" font-family="Segoe UI" font-weight="800" font-size="6" fill="#fff" text-anchor="middle">PDF</text></svg>`,
};
process.on('unhandledRejection', (e) => {
  console.log(e);
  app.exit(1);
});
app.whenReady().then(async () => {
  const out = path.resolve('build'),
    png = {};
  const b = new BrowserWindow({ show: false, width: 400, height: 400 });
  await b.loadURL('data:text/html,<body></body>');
  for (const k of ['win', 'mac', 'doc'])
    for (const s of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) {
      const src = svg[k]
        .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
        .replace('width="100%" height="100%"', `width="${s}" height="${s}"`);
      const url = await b.webContents.executeJavaScript(
        `new Promise((ok, no) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${s}; c.getContext('2d').drawImage(i, 0, 0, ${s}, ${s}); ok(c.toDataURL('image/png')); }; i.onerror = () => no(new Error('svg')); i.src = 'data:image/svg+xml;base64,${Buffer.from(src).toString('base64')}'; })`,
      );
      png[k + s] = Buffer.from(url.split(',')[1], 'base64');
    }
  const ico = (k) => {
    const S = [16, 24, 32, 48, 64, 128, 256];
    const head = Buffer.alloc(6 + 16 * S.length);
    head.writeUInt16LE(1, 2);
    head.writeUInt16LE(S.length, 4);
    let at = head.length;
    S.forEach((s, i) => {
      const o = 6 + i * 16,
        d = png[k + s];
      head[o] = s % 256;
      head[o + 1] = s % 256;
      head.writeUInt16LE(1, o + 4);
      head.writeUInt16LE(32, o + 6);
      head.writeUInt32LE(d.length, o + 8);
      head.writeUInt32LE(at, o + 12);
      at += d.length;
    });
    return Buffer.concat([head, ...S.map((s) => png[k + s])]);
  };
  const icns = (k) => {
    const T = [
      ['icp4', 16],
      ['icp5', 32],
      ['icp6', 64],
      ['ic07', 128],
      ['ic08', 256],
      ['ic09', 512],
      ['ic10', 1024],
      ['ic11', 32],
      ['ic12', 64],
      ['ic13', 256],
      ['ic14', 512],
    ];
    const parts = T.map(([t, s]) => {
      const h = Buffer.alloc(8);
      h.write(t);
      h.writeUInt32BE(png[k + s].length + 8, 4);
      return Buffer.concat([h, png[k + s]]);
    });
    const body = Buffer.concat(parts),
      h = Buffer.alloc(8);
    h.write('icns');
    h.writeUInt32BE(body.length + 8, 4);
    return Buffer.concat([h, body]);
  };
  fs.writeFileSync(out + '/icon.png', png.win512);
  fs.writeFileSync(out + '/icon.ico', ico('win'));
  fs.writeFileSync(out + '/document.ico', ico('doc'));
  fs.writeFileSync(out + '/icon.icns', icns('mac'));
  fs.writeFileSync(out + '/document.icns', icns('doc'));
  app.exit(0);
});
