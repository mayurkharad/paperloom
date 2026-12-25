// Builds the Mac app on any computer: node scripts/mac.mjs <resources folder> <output folder> [arm64|x64]
// It takes Electron's own Mac download, checks it, and puts Paperloom's files, name and icon inside.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import asar from '@electron/asar';
import JSZip from 'jszip';
import plist from 'plist';
import { downloadArtifact } from '@electron/get';

const [resources, outDir, arch = 'arm64'] = process.argv.slice(2);
if (!resources || !outDir)
  throw new Error('usage: node scripts/mac.mjs <resources folder> <output folder> [arm64|x64]');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const pkg = read('package.json'),
  version = read('node_modules/electron/package.json').version;
const file = await downloadArtifact({
  version,
  platform: 'darwin',
  arch,
  artifactName: 'electron',
  checksums: read('node_modules/electron/checksums.json'),
  cacheRoot: process.env.ELECTRON_CACHE_DIR,
});
const from = await JSZip.loadAsync(fs.readFileSync(file)),
  to = new JSZip();
const FILE = 0o100644,
  DIR = 0o40755;

for (const e of Object.values(from.files)) {
  if (!e.name.startsWith('Electron.app/') || /\/(electron\.icns|default_app\.asar)$/.test(e.name)) continue;
  const name = e.name
    .replace(/^Electron\.app\//, 'Paperloom.app/')
    .replace(/^Paperloom\.app\/Contents\/MacOS\/Electron$/, 'Paperloom.app/Contents/MacOS/Paperloom');
  if (e.dir) {
    to.file(name, null, { dir: true, unixPermissions: DIR });
    continue;
  }
  let data = await e.async('nodebuffer');
  if (name === 'Paperloom.app/Contents/Info.plist') {
    const p = plist.parse(data.toString('utf8'));
    Object.assign(p, {
      CFBundleExecutable: 'Paperloom',
      CFBundleName: 'Paperloom',
      CFBundleDisplayName: 'Paperloom',
      CFBundleIdentifier: 'app.paperloom.desktop',
      CFBundleIconFile: 'icon.icns',
      CFBundleShortVersionString: pkg.version,
      CFBundleVersion: pkg.version,
      ElectronAsarIntegrity: {
        'Resources/app.asar': {
          algorithm: 'SHA256',
          hash: createHash('sha256')
            .update(asar.getRawHeader(path.resolve(resources, 'app.asar')).headerString)
            .digest('hex'),
        },
      },
      LSApplicationCategoryType: 'public.app-category.productivity',
      NSCameraUsageDescription: 'Paperloom uses the camera to scan paper pages into a PDF.',
      NSLocalNetworkUsageDescription: 'Paperloom receives the pages you photograph with your phone.',
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: 'PDF document',
          CFBundleTypeRole: 'Editor',
          CFBundleTypeIconFile: 'document.icns',
          LSHandlerRank: 'Alternate',
          LSItemContentTypes: ['com.adobe.pdf'],
          CFBundleTypeExtensions: ['pdf'],
        },
      ],
    });
    data = Buffer.from(plist.build(p));
  }
  to.file(name, data, { unixPermissions: e.unixPermissions || FILE, createFolders: false }); // permissions also carry the framework's symbolic links
}
const add = (src, name) => {
  if (fs.statSync(src).isDirectory()) {
    to.file(name + '/', null, { dir: true, unixPermissions: DIR });
    for (const f of fs.readdirSync(src)) add(path.join(src, f), `${name}/${f}`);
  } else to.file(name, fs.readFileSync(src), { unixPermissions: FILE, createFolders: false });
};
for (const f of fs.readdirSync(resources))
  if (f !== 'elevate.exe' && f !== 'app-update.yml')
    add(path.join(resources, f), `Paperloom.app/Contents/Resources/${f}`);
for (const f of ['icon.icns', 'document.icns'])
  add(path.join('build', f), `Paperloom.app/Contents/Resources/${f}`);

fs.mkdirSync(outDir, { recursive: true });
const out = path.join(
  outDir,
  `Paperloom-${pkg.version}-mac-${arch === 'arm64' ? 'apple-silicon' : 'intel'}.zip`,
);
await new Promise((ok, no) =>
  to
    .generateNodeStream({
      platform: 'UNIX',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
      streamFiles: false,
    })
    .pipe(fs.createWriteStream(out))
    .on('finish', ok)
    .on('error', no),
);
console.log(out, Math.round(fs.statSync(out).size / 1e6) + ' MB');
