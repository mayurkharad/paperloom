import fs from 'node:fs';
import { createHash } from 'node:crypto';
import forge from 'node-forge';
import { mupdf, openPath, readBytes, saveBytes, pageGeometry, displayToUser, UserError } from './mu.ts';

/** Create a self-signed signing identity (.p12). */
export function makeIdentity({
  name,
  email,
  password,
  output,
}: {
  name: string;
  email?: string;
  password: string;
  output: string;
}) {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, workers: -1 } as any);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '00' + forge.util.bytesToHex(forge.random.getBytesSync(15));
  cert.validity.notBefore = new Date(Date.now() - 60000);
  cert.validity.notAfter = new Date(Date.now() + 5 * 365 * 864e5);
  const attrs: any[] = [
    { name: 'commonName', value: forge.util.encodeUtf8(name), valueTagClass: forge.asn1.Type.UTF8 as any },
    ...(email ? [{ name: 'emailAddress', value: email }] : []),
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, nonRepudiation: true },
    { name: 'subjectKeyIdentifier' },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, {
    algorithm: 'aes256',
    friendlyName: name,
  });
  fs.writeFileSync(output, Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary'), { mode: 0o600 });
}

function loadIdentity(path: string, password: string) {
  let p12: any;
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(
      forge.asn1.fromDer(fs.readFileSync(path).toString('binary')),
      false,
      password,
    );
  } catch {
    throw new UserError('wrong-password', 'The certificate could not be opened. Check its password.');
  }
  const keyBag = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ??
      []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ][0];
  const certs = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [])
    .map((b: any) => b.cert)
    .filter(Boolean);
  if (!keyBag?.key || !certs.length)
    throw new UserError('certificate', 'This certificate file has no usable signing key.');
  const own = certs.find((c: any) => c.publicKey.n?.equals((keyBag.key as any).n)) ?? certs[0];
  return { key: keyBag.key, cert: own, certs };
}

const HOLE = 12000;
const utf8 = (s?: string) => {
  try {
    return forge.util.decodeUtf8(s ?? '');
  } catch {
    return s ?? '';
  }
};

export function sign({
  path,
  output,
  identity,
  password,
  reason,
  page,
  rect,
}: {
  path: string;
  output: string;
  identity: string;
  password: string;
  reason?: string;
  page?: number;
  rect?: number[];
}) {
  const { key, cert, certs } = loadIdentity(identity, password);
  const now = new Date();
  if (now > cert.validity.notAfter) throw new UserError('certificate', 'This certificate has expired.');
  const name = utf8(cert.subject.getField('CN')?.value) || 'Signer';
  const doc = openPath(path);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stampDate = `D:${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const sig = doc.addObject(doc.newDictionary());
  sig.put('Type', doc.newName('Sig'));
  sig.put('Filter', doc.newName('Adobe.PPKLite'));
  sig.put('SubFilter', doc.newName('adbe.pkcs7.detached'));
  sig.put('ByteRange', [0, 1111111111, 1222222222, 1333333333]);
  sig.put('Contents', doc.newByteString(new Uint8Array(HOLE / 2)));
  sig.put('M', doc.newString(stampDate));
  sig.put('Name', doc.newString(name));
  if (reason) sig.put('Reason', doc.newString(reason));
  const pageObj = doc.findPage(page ?? 0);
  const w = doc.addObject(doc.newDictionary());
  w.put('Type', doc.newName('Annot'));
  w.put('Subtype', doc.newName('Widget'));
  w.put('FT', doc.newName('Sig'));
  w.put('T', doc.newString(`Signature ${Date.now().toString(36)}`));
  w.put('V', sig);
  w.put('F', 132);
  w.put('P', pageObj);
  let box = [0, 0, 0, 0];
  if (rect) {
    const g = pageGeometry(doc.loadPage(page ?? 0));
    const m = displayToUser(g);
    const pt = (u: number, v: number) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]];
    const a = pt(rect[0], g.height - rect[3]),
      b = pt(rect[2], g.height - rect[1]);
    box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  }
  w.put('Rect', box);
  const annots = pageObj.get('Annots');
  if (annots.isArray()) annots.push(w);
  else {
    const list = doc.newArray();
    list.push(w);
    pageObj.put('Annots', list);
  }
  const root = doc.getTrailer().get('Root');
  let form = root.get('AcroForm');
  if (!form.isDictionary()) {
    form = doc.addObject(doc.newDictionary());
    form.put('Fields', doc.newArray());
    root.put('AcroForm', form);
  }
  if (!form.get('Fields').isArray()) form.put('Fields', doc.newArray());
  form.get('Fields').push(w);
  form.put('SigFlags', 3);
  const out = Buffer.from(saveBytes(doc, 'garbage=1,compress,encrypt=none'));
  const text = out.toString('latin1');
  const hole = '<' + '00'.repeat(HOLE / 2) + '>';
  const start = text.indexOf(hole);
  const br = /\[\s*0 1111111111 1222222222 1333333333\s*\]/.exec(text);
  if (start < 0 || !br) throw new Error('signature placeholder not found');
  const end = start + hole.length;
  const range = `[0 ${start} ${end} ${out.length - end}]`.padEnd(br[0].length, ' ');
  out.write(range, br.index, 'latin1');
  const signed = Buffer.concat([out.subarray(0, start), out.subarray(end)]);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(signed.toString('binary'));
  for (const c of certs) p7.addCertificate(c);
  p7.addSigner({
    key,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: now as any },
    ],
  });
  p7.sign({ detached: true });
  const der = Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), 'binary').toString('hex');
  if (der.length > HOLE) throw new UserError('certificate', 'This certificate chain is too large to embed.');
  out.write(der.padEnd(HOLE, '0'), start + 1, 'latin1');
  fs.writeFileSync(output, out);
  return { name };
}

/** Check each embedded signature: does the document still match what was signed? */
export function verify({ path }: { path: string }) {
  const b = Buffer.from(readBytes(path));
  const text = b.toString('latin1');
  const out: { name: string; date: string; intact: boolean; coversAll: boolean }[] = [];
  for (const m of text.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)) {
    const [a, l1, c, l2] = m.slice(1).map(Number);
    const data = Buffer.concat([b.subarray(a, a + l1), b.subarray(c, c + l2)]);
    let name = 'Unknown signer',
      date = '',
      intact = false;
    try {
      const hexs = text.slice(a + l1 + 1, c - 1).replace(/[^0-9a-f]/gi, '');
      const p7: any = forge.pkcs7.messageFromAsn1(
        forge.asn1.fromDer(forge.util.createBuffer(Buffer.from(hexs, 'hex').toString('binary')), {
          parseAllBytes: false,
        } as any),
      );
      const cap = p7.rawCapture;
      const cert = p7.certificates[0];
      name = utf8(p7.certificates.map((q: any) => q.subject.getField('CN')?.value).find(Boolean)) || name;
      const attrs = cap.authenticatedAttributes;
      let digest = '';
      for (const at of attrs) {
        const oid = forge.asn1.derToOid(at.value[0].value);
        if (oid === forge.pki.oids.messageDigest) digest = at.value[1].value[0].value;
        if (oid === forge.pki.oids.signingTime)
          date = forge.asn1.utcTimeToDate(at.value[1].value[0].value).toISOString();
      }
      const algo = forge.pki.oids[forge.asn1.derToOid(cap.digestAlgorithm)] ?? 'sha256';
      const want = createHash(algo).update(data).digest('binary');
      const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attrs);
      const md = (forge.md as any)[algo].create();
      md.update(forge.asn1.toDer(set).data);
      intact = digest === want && cert.publicKey.verify(md.digest().bytes(), cap.signature);
    } catch {
      intact = false;
    }
    out.push({ name, date, intact, coversAll: c + l2 >= b.length - 2 });
  }
  return out;
}
export { mupdf };
