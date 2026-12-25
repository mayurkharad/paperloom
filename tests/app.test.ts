/**
 * The real app, clicked like a person would. Run with: npm run test:app (builds first)
 * Set PAPERLOOM_EXE to a packaged app to test that instead.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { run } from '../src/engine/index.ts';
import { textPdf, wordFile, workspace } from './fixtures.ts';

const packaged = process.env.PAPERLOOM_EXE;
const at = workspace();
const pages = async (file: string) => (await run('info', { path: file }, () => {})).pages;
let app: ElectronApplication;
let page: Page;

const current = () => page.locator('.stack > .page:not([hidden])');

/** Open a tool from the home screen, give it files, press its main button, return what it saved. */
async function use(tool: string, files: string[]) {
  await page.click('.homebtn');
  await page.locator(`.home [data-tool="${tool}"]`).first().click();
  await app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths });
  }, files);
  const before = new Set(fs.readdirSync(at('saved')));
  await current()
    .getByRole('button', { name: /^(Choose|Select) / })
    .first()
    .click();
  await current().locator('.go:not([disabled])').click();
  await current().locator('.dcard').waitFor({ timeout: 90_000 });
  return fs
    .readdirSync(at('saved'))
    .filter((f) => !before.has(f))
    .map((f) => path.join(at('saved'), f));
}

/** Run a tool directly, without its page. */
async function start(id: string, tool: string, file: string) {
  await app.evaluate(({ ipcMain }, f) => void ipcMain.emit('grant', null, f), file);
  const running = page.evaluate(
    (job) => (window as any).paperloom.call('run', ...job),
    [id, tool, [{ path: file }], {}],
  );
  return { result: () => running };
}

/** End the Office engine as if it had crashed. Returns how many were running. */
const stopOfficeEngine = () =>
  app.evaluate(() => {
    const running = (process as any)
      ._getActiveHandles()
      .filter((h: any) => h.spawnargs?.some((a: string) => a.includes('subprocess.worker')));
    running.forEach((h: any) => h.kill('SIGKILL'));
    return running.length as number;
  });

describe('app', () => {
  before(async () => {
    fs.mkdirSync(at('user'));
    fs.mkdirSync(at('saved'));
    const settings = { theme: 'light', saveMode: 'folder', saveFolder: at('saved') };
    fs.writeFileSync(at('user/settings.json'), JSON.stringify(settings));
    app = await _electron.launch({
      executablePath: packaged ?? (createRequire(import.meta.url)('electron') as string),
      args: [...(packaged ? [] : ['.']), await textPdf(at('ledger.pdf'), 3)],
      env: { ...process.env, PAPERLOOM_USERDATA: at('user'), PAPERLOOM_HIDDEN: '1' } as Record<
        string,
        string
      >,
    });
    page = await app.firstWindow();
    page.setDefaultTimeout(15_000);
    await app.evaluate(({ BrowserWindow }) => {
      const [w] = BrowserWindow.getAllWindows();
      w.setPosition(-5000, 50);
      w.showInactive();
    });
  });
  after(() => app?.close());

  test('a PDF given at start opens in its own tab', async () => {
    await page.locator('.tabs').getByText('ledger.pdf').waitFor();
    await current().getByText('of 3').first().waitFor();
  });

  test('search on the home screen understands everyday words', async () => {
    await page.click('.homebtn');
    await page.fill('.find input', 'merge');
    await page.locator('.home [data-tool="merge"]').waitFor();
    assert.equal(await page.locator('.home [data-tool="rotate"]').count(), 0);
    await page.fill('.find input', '');
  });

  test('combining two files', async () => {
    const saved = await use('merge', [at('ledger.pdf'), await textPdf(at('report.pdf'), 2, 'Report')]);
    assert.equal(saved.length, 1);
    assert.equal(await pages(saved[0]), 5);
  });

  test('turning a Word file into a PDF', async () => {
    const [pdf] = await use('word-to-pdf', [await wordFile(at('letter.docx'))]);
    const text = await run('text', { path: pdf }, () => {});
    assert.match(text.join(' '), /harbour office keeps a daily ledger/);
  });

  test('the Office engine starts again if it stops halfway', async () => {
    const working = await start('halfway', 'word-to-pdf', await wordFile(at('long.docx'), 1500));
    await setTimeout(600);
    assert.equal(await stopOfficeEngine(), 1);
    const { value } = await working.result();
    assert.deepEqual(value.errors, []);
    assert.equal(value.outputs.length, 1);
  });

  test('cancelling one job leaves a Word conversion alone', async () => {
    const working = await start('letter', 'word-to-pdf', at('letter.docx'));
    const other = await start('other', 'compress', at('ledger.pdf'));
    await page.evaluate(() => (window as any).paperloom.call('cancel', 'other'));
    await other.result();
    const { value } = await working.result();
    assert.deepEqual(value.errors, []);
    assert.equal(value.outputs.length, 1);
  });

  test('turning a PDF into a Word file', async () => {
    const [word] = await use('pdf-to-word', [at('ledger.pdf')]);
    assert.equal(path.extname(word), '.docx');
  });
});
