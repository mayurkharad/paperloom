/** Pictures of the phone screens, for looking at and for the store page. node tests/mobile/shots.ts [folder] [light|dark] [part] */
import fs from 'node:fs';
import path from 'node:path';
import { Phone } from './phone.ts';
import { paperFormPdf, textPdf, workspace } from '../fixtures.ts';

const [out = 'out/shots', theme = 'light', part = ''] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const at = workspace();
fs.mkdirSync(at('phone'));
const phone = new Phone(at('phone'));
const a = await textPdf(at('Harbour ledger.pdf'), 5),
  b = await textPdf(at('Quarterly report.pdf'), 3, 'Report'),
  form = await paperFormPdf(at('Berth form.pdf'));
const page = await phone.start({ width: 412, height: 860 }, theme === 'dark');
page.setDefaultTimeout(8000);
const snap = async (name: string) => {
  await page.waitForTimeout(650);
  await page.screenshot({ path: path.join(out, `${theme === 'dark' ? 'd-' : ''}${name}.png`) });
};
const current = () => page.locator('.stack > .page:not([hidden])');
const back = () => page.locator('.topbar').getByRole('button', { name: 'Back' }).click();
const tool = async (id: string, files: string[]) => {
  await page.locator(`.home [data-tool="${id}"]`).first().click();
  if (!files.length) return;
  phone.picks = files;
  await current().locator('.tray').click();
};
const leave = async () => {
  await back();
  const d = page.getByRole('button', { name: 'Discard' });
  if (await d.isVisible().catch(() => false)) await d.click();
};
const parts: Record<string, () => Promise<void>> = {
  async read() {
    phone.picks = [a, b];
    await page.getByRole('button', { name: 'Open PDF' }).click();
    await page.locator('.vdock').waitFor();
    await snap('viewer');
    await page.locator('.vdock').getByRole('button', { name: 'All tools for this PDF' }).click();
    await snap('viewer-tools');
    await page.keyboard.press('Escape');
    await page.locator('.barcount').click();
    await snap('open-list');
    await page.keyboard.press('Escape');
    await back();
    await snap('home');
    await page.locator('.groups2').getByText('Convert to PDF').click();
    await snap('home-group');
  },
  async tools() {
    await tool('merge', []);
    await snap('merge-start');
    phone.picks = [a, b, form];
    await current().locator('.tray').click();
    await snap('merge');
    await current().locator('.go').click();
    await current().locator('.dcard').waitFor();
    await snap('merge-done');
    await leave();
    for (const [id, f] of [
      ['compress', a],
      ['split', a],
      ['organize', a],
      ['remove', a],
    ] as const) {
      await tool(id, [f]);
      await snap(id);
      await leave();
    }
  },
  async marks() {
    for (const [id, f] of [
      ['edit', a],
      ['sign', a],
      ['redact', a],
      ['crop', a],
      ['forms', form],
      ['numbers', a],
      ['watermark', a],
    ] as const) {
      await tool(id, [f]);
      await snap(id);
      await leave();
    }
  },
  async other() {
    for (const [id, f] of [
      ['scan', []],
      ['html-to-pdf', []],
      ['compare', [a, b]],
      ['summarize', [a]],
      ['translate', [a]],
      ['protect', [a]],
      ['workflow', []],
    ] as const) {
      await tool(id, [...f]);
      await snap(id);
      await leave();
    }
    await page.getByRole('button', { name: 'Settings' }).click();
    await snap('settings');
  },
};
try {
  for (const [k, run] of Object.entries(parts)) if (!part || part === k) await run();
} catch (e: any) {
  console.log(`${part}: ${e.message.split('\n').slice(0, 3).join(' ')}`);
  await snap(`failed-${part}`);
}
await phone.stop();
process.exit(0);
