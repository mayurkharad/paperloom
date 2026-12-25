/**
 * Fixes conversions that could take minutes or hours. Runs after every install.
 *
 * The Office engine works on several threads, but only the first one can read files; the others
 * have to ask it for every read. Checking the fonts takes half a million reads, which is quick on
 * the first thread and very slow on any other. Which thread does it is down to chance.
 *
 * So when another thread opens a font, the font goes into memory that all threads share, and that
 * thread reads it for itself.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const engine = fileURLToPath(
  new URL('../node_modules/@matbee/libreoffice-converter/wasm/soffice.cjs', import.meta.url),
);

/**
 * Added to the engine. All of `sharedFonts` is shared memory: `data` holds the fonts one after the
 * other, `start` and `size` say where each one is, `of` which font an open file is (0 for none) and
 * `at` how far it has been read.
 */
const helpers = `
var sharedFonts = ENVIRONMENT_IS_PTHREAD
  ? null
  : {
      data: new SharedArrayBuffer(0, { maxByteLength: 2 ** 31 }),
      start: new Float64Array(new SharedArrayBuffer(8 * 4096)),
      size: new Float64Array(new SharedArrayBuffer(8 * 4096)),
      of: new Int32Array(new SharedArrayBuffer(4 * 4096)),
      at: new Float64Array(new SharedArrayBuffer(8 * 4096)),
    };
var sharedFontCount = 0;
function shareFont(node) {
  const { data, start, size } = sharedFonts;
  const from = data.byteLength;
  if (sharedFontCount > 4094 || from + node.usedBytes > data.maxByteLength) return 0;
  try {
    data.grow(from + node.usedBytes);
  } catch {
    return 0;
  }
  const file = new Uint8Array(data, from, node.usedBytes);
  file.set(node.contents.subarray(0, node.usedBytes));
  node.contents = file;
  start[++sharedFontCount] = from;
  size[sharedFontCount] = node.usedBytes;
  return sharedFontCount;
}
function shareOpenFont(stream) {
  const { fd, flags, node, path } = stream;
  if (!PThread.currentProxiedOperationCallerThread) return stream;
  if (flags & 3 || !node.usedBytes || !/[.](ttf|otf|ttc)$/i.test(path)) return stream;
  node.sharedFont ||= shareFont(node);
  if (!node.sharedFont) return stream;
  const { of, at } = sharedFonts;
  at[fd] = 0;
  of[fd] = node.sharedFont;
  stream.shared = {
    flags,
    get position() {
      return at[fd];
    },
    set position(value) {
      at[fd] = value;
    },
  };
  return stream;
}
function unshareFont(stream) {
  if (!sharedFonts.of[stream.fd]) return;
  sharedFonts.of[stream.fd] = 0;
  stream.shared = { flags: stream.flags, position: stream.position };
}
function readSharedFont(fd, iov, iovcnt, pnum) {
  const font = sharedFonts.of[fd];
  if (!font) return false;
  const start = sharedFonts.start[font];
  const size = sharedFonts.size[font];
  let at = sharedFonts.at[fd];
  let total = 0;
  for (let i = 0; i < iovcnt; i++) {
    const to = GROWABLE_HEAP_U32()[((iov >>> 0) + 8 * i) >>> 2];
    const wanted = GROWABLE_HEAP_U32()[((iov >>> 0) + 8 * i + 4) >>> 2];
    const length = Math.max(0, Math.min(wanted, size - at));
    if (length) GROWABLE_HEAP_U8().set(new Uint8Array(sharedFonts.data, start + at, length), to);
    at += length;
    total += length;
    if (length < wanted) break;
  }
  sharedFonts.at[fd] = at;
  GROWABLE_HEAP_U32()[pnum >>> 2] = total;
  return true;
}
function seekSharedFont(fd, offset, whence, newOffset) {
  const font = sharedFonts.of[fd];
  if (!font || whence > 2) return false;
  const at = Number(offset) + [0, sharedFonts.at[fd], sharedFonts.size[font]][whence];
  if (!(at >= 0)) return false;
  sharedFonts.at[fd] = at;
  GROWABLE_HEAP_U32()[newOffset >>> 2] = at;
  GROWABLE_HEAP_U32()[(newOffset >>> 2) + 1] = 0;
  return true;
}
`;

const edits = [
  ['function _fd_read(', `${helpers}function _fd_read(`],
  // Tell each new thread where the shared fonts are.
  ['{cmd:"run",', '{cmd:"run",sharedFonts,'],
  ['cmd==="run"){', 'cmd==="run"){sharedFonts=msgData.sharedFonts;'],
  // Keep track of which open files are fonts.
  ['return FS.open(path,flags,mode).fd', 'return shareOpenFont(FS.open(path,flags,mode)).fd'],
  ['finally{FS.closeStream(stream.fd)}', 'finally{unshareFont(stream);FS.closeStream(stream.fd)}'],
  ['dupStream(origStream,fd=-1){', 'dupStream(origStream,fd=-1){unshareFont(origStream);'],
  // Read them without asking the first thread.
  [
    'return proxyToMainThread(47,0,1,fd,',
    'return readSharedFont(fd,iov,iovcnt,pnum)?0:proxyToMainThread(47,0,1,fd,',
  ],
  [
    'return proxyToMainThread(48,0,1,fd,',
    'return seekSharedFont(fd,offset,whence,newOffset)?0:proxyToMainThread(48,0,1,fd,',
  ],
  // For everything else: the first thread napped between answers. Told that it may not sleep, it
  // answers at once.
  [
    '__emscripten_thread_init(tb,!ENVIRONMENT_IS_WORKER,1,!ENVIRONMENT_IS_WEB,',
    '__emscripten_thread_init(tb,!ENVIRONMENT_IS_WORKER,1,0,',
  ],
];

export const isPatched = () => {
  const code = fs.readFileSync(engine, 'utf8');
  return edits.every(([, to]) => code.includes(to));
};

if (process.argv[1] === fileURLToPath(import.meta.url) && !isPatched()) {
  let code = fs.readFileSync(engine, 'utf8');
  for (const [from, to] of edits) {
    if (code.split(from).length !== 2)
      throw new Error('The Office engine has changed. Update scripts/patch-office.mjs.');
    code = code.replace(from, () => to);
  }
  fs.writeFileSync(engine, code);
  console.log('Office engine patched.');
}
