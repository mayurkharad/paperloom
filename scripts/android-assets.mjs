/** Puts the phone screens, the PDF engine and the test files where the Android project expects them. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const web = path.resolve('out/android/web');
fs.rmSync('out/android', { recursive: true, force: true });
fs.cpSync('out/mobile', web, { recursive: true });
// the Android build tools unpack .gz files unless they are called something else, see Web.kt
for (const f of fs.readdirSync(web, { recursive: true }))
  if (f.endsWith('.gz')) fs.renameSync(path.join(web, f), path.join(web, `${f}.bin`));
execFileSync(process.execPath, ['tests/mobile/samples.ts', 'out/android-test'], { stdio: 'inherit' });
