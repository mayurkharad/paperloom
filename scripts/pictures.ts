/**
 * Makes the pictures in docs/images and, with a folder as argument, the ones for Google Play.
 * Run after `npm run build` and `npm run build:mobile`: node scripts/pictures.ts [folder]
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { _electron, chromium, type Page } from 'playwright-core';
import { workspace } from '../tests/fixtures.ts';
import { Phone } from '../tests/mobile/phone.ts';

const at = workspace();
fs.mkdirSync(at('Documents'));
const store = process.argv[2] && path.resolve(process.argv[2]);

// ---- documents to show, all made up
const css = `@page{size:A4;margin:22mm 20mm}body{font:11.5pt/1.55 Calibri,Carlito,sans-serif;color:#1c2733}h1{font-size:25pt;margin:0 0 2mm;color:#17406d}
h2{font-size:14.5pt;margin:7mm 0 1.5mm;color:#2666ab}p{margin:0 0 3mm}.lead{font-size:13pt;color:#4a5b6d;margin-bottom:6mm}table{border-collapse:collapse;width:100%;margin:3mm 0}
td,th{border-bottom:.3mm solid #ccd7e2;padding:1.6mm 2mm;text-align:left}th{color:#4a5b6d}td:not(:first-child),th:not(:first-child){text-align:right}`;
const chart = [62, 71, 90, 84, 118, 131]
  .map(
    (v, i) =>
      `<rect x="${20 + i * 78}" y="${150 - v}" width="50" height="${v}" rx="4" fill="${i === 5 ? '#2666ab' : '#a9cbea'}"/><text x="${45 + i * 78}" y="168" text-anchor="middle" font-size="12" fill="#4a5b6d">${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'][i]}</text><text x="${45 + i * 78}" y="${143 - v}" text-anchor="middle" font-size="12" fill="#1c2733">${v}</text>`,
  )
  .join('');
const report = `<h1>Half-year harbour report</h1><p class="lead">Arrivals, berths and the new east quay, January to June</p>
<h2>Summary</h2><p>Six hundred and fifty-six boats called at the harbour in the first half of the year, a fifth more than last year. June was the busiest month since the east quay opened. Waiting times stayed below twenty minutes on all but four days.</p>
<h2>Boats per month</h2><svg viewBox="0 0 500 175" width="100%">${chart}</svg>
<h2>Berths by size</h2><table><tr><th>Length</th><th>Berths</th><th>Average use</th></tr><tr><td>Up to 8 m</td><td>84</td><td>71%</td></tr><tr><td>8 to 12 m</td><td>52</td><td>88%</td></tr><tr><td>Over 12 m</td><td>18</td><td>94%</td></tr></table>
<h2 style="break-before:page">East quay</h2><p>The second row of piles was finished in April, three weeks early. Power and water reach every berth, and the new crane has lifted forty-one boats without an incident.</p><p>The lamps along the quay were changed to a warmer light after residents asked for it.</p>
<h2>Next steps</h2><p>The visitor pontoon needs new decking before winter. Two offers are in, and the board decides in September.</p>
<h2 style="break-before:page">Weather days</h2><p>The harbour closed on two days in February because of storm surge. No damage was reported.</p>`;
const agreement = (fee: string, notice: string, extra = '') => `<h1>Mooring agreement</h1>
<p>Between <b>Northgate Harbour Trust</b> and <b>Asha Rao</b>, owner of the sailing boat <i>Kestrel</i>.</p>
<h2>1. Berth</h2><p>The Trust provides berth 14 on the east quay for a boat of up to eleven metres.</p>
<h2>2. Fee</h2><p>The fee is ${fee} a month, due on the first working day. Payments go to account DE89 3704 0044 0532 0130 00.</p>
<h2>3. Notice</h2><p>Either side may end this agreement in writing with ${notice} notice.</p>${extra}
<h2>Contact</h2><p>Asha Rao, asha.rao@example.com, telephone +44 20 7946 0958</p>`;
const browser = await chromium
  .launch({ channel: 'chrome' })
  .catch(() => chromium.launch({ channel: 'msedge' }));
const make = async (name: string, html: string) => {
  const p = await browser.newPage();
  await p.setContent(`<style>${css}</style>${html}`);
  await p.pdf({ path: at(`Documents/${name}`), preferCSSPageSize: true, printBackground: true });
  await p.close();
  return at(`Documents/${name}`);
};
const doc = {
  report: await make('Harbour report.pdf', report),
  old: await make('Mooring agreement.pdf', agreement('240 euros', 'three months')),
  new: await make(
    'Mooring agreement (new).pdf',
    agreement(
      '265 euros',
      'two months',
      '<h2>4. Winter</h2><p>From November to March the boat may be kept ashore at no extra cost.</p>',
    ),
  ),
  tides: await make('Tide table.pdf', `<h1>Tide table</h1><p class="lead">Northgate, July</p>${report}`),
};

async function desktop() {
  const out = (n: string) => path.resolve('docs/images', `${n}.png`);
  fs.mkdirSync(at('user'));
  const recents = [doc.report, doc.tides, doc.old, doc.new].map((file, i) => ({
    path: file,
    name: path.basename(file),
    at: Date.now() - i * 26 * 3600_000,
  }));
  fs.writeFileSync(at('user/settings.json'), JSON.stringify({ theme: 'light', recents }));
  const app = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron') as string,
    args: ['.', doc.old, doc.tides, doc.report],
    env: { ...process.env, PAPERLOOM_USERDATA: at('user'), PAPERLOOM_HIDDEN: '1' } as Record<string, string>,
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(20_000);
  // shown, or it would not be drawn, but outside the screen
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    w.setContentSize(1282, 864);
    w.setPosition(-6000, 0);
    w.showInactive();
  });
  const current = () => page.locator('.stack > .page:not([hidden])');
  const shot = async (n: string) => {
    await page.mouse.move(640, 5);
    await page.waitForTimeout(900);
    await page.screenshot({ path: out(n) });
  };
  const open = async (tool: string, files: string[]) => {
    await page.click('.homebtn');
    await page.locator(`.home [data-tool="${tool}"]`).first().click();
    await app.evaluate(({ dialog }, filePaths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths });
    }, files);
    await current()
      .getByRole('button', { name: /^(Choose|Select) / })
      .first()
      .click();
  };
  await current().locator('.textLayer span').first().waitFor();
  await shot('viewer');
  await page.click('.homebtn');
  await shot('home');
  await page.evaluate(() => (window as any).paperloom.call('settings', { theme: 'dark' }));
  await shot('home-dark');
  await page.evaluate(() => (window as any).paperloom.call('settings', { theme: 'light' }));
  await open('compare', [doc.old, doc.new]);
  await current()
    .getByText(/text changes/)
    .waitFor();
  await shot('compare');
  await open('redact', [doc.old]);
  for (const kind of ['Email addresses', 'Phone numbers', 'Bank accounts'])
    await current().getByRole('button', { name: kind }).click();
  await shot('redact');
  await app.close();
}

async function phone(to: string) {
  fs.mkdirSync(to, { recursive: true });
  const p = new Phone(at('phone'));
  fs.mkdirSync(at('phone'));
  const page = await p.start({ width: 405, height: 720 }, false, 1080 / 405);
  const current = () => page.locator('.stack > .page:not([hidden])');
  let n = 0;
  const shot = async (name: string) => {
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(to, `${++n}-${name}.png`) });
  };
  const open = async (tool: string, files: string[]) => {
    await page.locator(`.home [data-tool="${tool}"]`).first().tap();
    p.picks = files;
    await current().locator('.tray').tap();
  };
  const home = async () => {
    for (let i = 0; i < 4 && !(await page.locator('.home').isVisible()); i++) {
      await p.back();
      await page.waitForTimeout(250);
      const sure = page.getByRole('button', { name: 'Discard' });
      if (await sure.isVisible()) await sure.tap();
    }
  };
  await page.locator('.home').waitFor();
  for (const f of [doc.tides, doc.old, doc.report]) {
    p.picks = [f];
    await page.getByRole('button', { name: 'Open PDF' }).tap();
    await current().locator('.textLayer span').first().waitFor();
    if (f !== doc.report) await home();
  }
  await page.waitForTimeout(800);
  await home();
  await shot('home');
  p.picks = [doc.report];
  await page.getByRole('button', { name: 'Open PDF' }).tap();
  await current().locator('.textLayer span').first().waitFor();
  await shot('view');
  await home();
  await open('merge', [doc.report, doc.old, doc.tides]);
  await current().getByText('Tide table.pdf').waitFor();
  await shot('merge');
  await home();
  await open('compress', [doc.report]);
  await shot('compress');
  await home();
  await open('redact', [doc.old]);
  for (const kind of ['Email addresses', 'Phone numbers'])
    await current().getByRole('button', { name: kind }).tap();
  await shot('redact');
  await home();
  await page.evaluate(() => (window as any).paperloom.call('settings', { theme: 'dark' }));
  await shot('dark');
  await p.stop();
  // the icon and the banner that Google Play asks for
  const logo = fs.readFileSync('docs/logo.svg', 'utf8');
  const bars = logo.replace(/<path fill="#2666ab"[^>]*>/, '').replace(/width="96" height="96"/, '');
  const art = await browser.newPage();
  const paint = async (w: number, h: number, html: string, name: string) => {
    await art.setViewportSize({ width: w, height: h });
    await art.setContent(
      `<style>*{box-sizing:border-box}body{margin:0;width:${w}px;height:${h}px}</style>${html}`,
    );
    await art.screenshot({ path: path.join(to, `${name}.png`) });
  };
  await paint(512, 512, `<div style="background:#2666ab;height:100%;padding:76px">${bars}</div>`, 'icon-512');
  const font = `url(data:font/woff2;base64,${fs.readFileSync('node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2').toString('base64')})`;
  await paint(
    1024,
    500,
    `<style>@font-face{font-family:I;src:${font};font-weight:400 700}</style><div style="background:#2666ab;height:100%;display:flex;align-items:center;gap:52px;padding:0 84px;font-family:I;color:#fff"><div style="width:200px;flex:none">${bars}</div><div><div style="font-size:76px;font-weight:680;letter-spacing:-.02em">Paperloom</div><div style="font-size:34px;line-height:1.35;color:#d6e8fa">Every PDF tool,<br>on your own phone</div></div></div>`,
    'banner-1024x500',
  );
}
await Promise.all([process.argv[3] === 'phone' ? null : desktop(), store ? phone(store) : null]);
await browser.close();
process.exit(0);
