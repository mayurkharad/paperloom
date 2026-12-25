import { Buffer } from 'buffer';
import { md5, sha1 } from '@noble/hashes/legacy';
import { sha256, sha384, sha512 } from '@noble/hashes/sha2';

const kinds: Record<string, { create: () => any }> = { md5, sha1, sha256, sha384, sha512 };
export function createHash(name: string) {
  const h = kinds[name.toLowerCase().replace('-', '')]?.create();
  if (!h) throw new Error(`Unknown digest: ${name}`);
  const me = {
    update(d: string | Uint8Array) {
      h.update(typeof d === 'string' ? new TextEncoder().encode(d) : new Uint8Array(d));
      return me;
    },
    digest: (as?: any): any => (as ? Buffer.from(h.digest()).toString(as) : Buffer.from(h.digest())),
  };
  return me;
}
export default { createHash };
