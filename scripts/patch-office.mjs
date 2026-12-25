/**
 * Fixes conversions that could take hours. Runs after every install.
 *
 * The Office engine reads fonts on a second thread, which asks the main thread for every read.
 * Told that it may sleep, the main thread naps between answers, so half a million reads crawl.
 * Told that it may not, it answers them at once.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const file = fileURLToPath(
  new URL('../node_modules/@matbee/libreoffice-converter/wasm/soffice.cjs', import.meta.url),
);
const mayBlock = '__emscripten_thread_init(tb,!ENVIRONMENT_IS_WORKER,1,!ENVIRONMENT_IS_WEB,';
const mayNot = '__emscripten_thread_init(tb,!ENVIRONMENT_IS_WORKER,1,0,';

export const isPatched = () => fs.readFileSync(file, 'utf8').includes(mayNot);

if (process.argv[1] === fileURLToPath(import.meta.url) && !isPatched()) {
  const code = fs.readFileSync(file, 'utf8');
  if (code.split(mayBlock).length !== 2)
    throw new Error('The Office engine has changed. Update scripts/patch-office.mjs.');
  fs.writeFileSync(file, code.replace(mayBlock, mayNot));
  console.log('Office engine patched.');
}
