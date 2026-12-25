import { useEffect, useRef, useState } from 'react';
import { Camera, Images, RotateCw, Smartphone, Trash2, Wand2, X } from 'lucide-react';
import { DEVICE, PHONE } from '../../shared/phone';
import { extOf, IMAGES } from '../../shared/tools';
import { call, on, plural, uid } from '../api';
import { useCommand } from '../context';
import { fileUrl } from '../pdf';
import {
  Button,
  cx,
  Dialog,
  Field,
  Group,
  IconButton,
  Note,
  Segmented,
  Select,
  Toggle,
  toast,
} from '../ui/kit';
import { Frame, type Ctx } from './core';
import { OcrLangs } from './options';
import { findPage, straighten, whole, type Look, type P, type Quad } from './warp';

type Shot = { id: string; src: ImageBitmap; quad: Quad; look: Look; turn: number; view: string };
const LOOKS: [Look, string][] = [
  ['clean', 'Clean paper'],
  ['color', 'Original'],
  ['gray', 'Gray'],
  ['bw', 'Black and white'],
];
const thumb = (s: Omit<Shot, 'view'>) =>
  straighten(s.src, s.quad, s.look, s.turn, 900).toDataURL('image/jpeg', 0.85);

export function ScanTool({ c }: { c: Ctx }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  const [adjust, setAdjust] = useState(false);
  const [cam, setCam] = useState(false),
    [phone, setPhone] = useState<{ url: string; qr: string } | null>(null),
    [phoneErr, setPhoneErr] = useState(''),
    [sent, setSent] = useState(0);
  const [busy, setBusy] = useState(0),
    [saving, setSaving] = useState(false);
  const o = c.o,
    shot = shots.find((s) => s.id === cur) ?? shots[shots.length - 1];
  const addImage = async (src: ImageBitmap) => {
    const s = { id: uid(), src, quad: findPage(src), look: (o.look ?? 'clean') as Look, turn: 0 };
    const full = { ...s, view: thumb(s) };
    setShots((l) => [...l, full]);
    setCur(s.id);
  };
  const addFiles = async (paths: string[]) => {
    for (const p of paths.filter((x) => IMAGES.includes(extOf(x)))) {
      setBusy((n) => n + 1);
      try {
        let url = fileUrl(p);
        // formats the window cannot show are converted by the engine first
        if (['heic', 'heif', 'tif', 'tiff'].includes(extOf(p))) {
          const r = await call<any>('photo', p);
          url = fileUrl(r);
        }
        await addImage(
          await createImageBitmap(await (await fetch(url)).blob(), { imageOrientation: 'from-image' }),
        );
      } catch (e: any) {
        toast(e.code ? e.message : 'One picture could not be read.', true);
      }
      setBusy((n) => n - 1);
    }
  };
  useEffect(() => {
    if (c.files.length) {
      const l = c.files.map((f) => f.path);
      c.setFiles([]);
      addFiles(l);
    }
  }, [c.files.length]);
  useCommand(c.active, (k, d) => {
    if (k === 'files') {
      addFiles(d);
      return true;
    }
  });
  useEffect(() => {
    if (!phone) return;
    const off = on('phone-photo', (p: string) => {
      addFiles([p]);
      setSent((n) => n + 1);
    });
    return () => {
      off();
      call('phone-stop');
    };
  }, [!!phone]);
  const startPhone = async () => {
    setPhoneErr('');
    setSent(0);
    try {
      setPhone(await call('phone-start'));
    } catch (e: any) {
      setPhoneErr(e.message);
    }
  };
  const patch = (id: string, p: Partial<Shot>) =>
    setShots((l) =>
      l.map((s) => {
        if (s.id !== id) return s;
        const n = { ...s, ...p };
        return { ...n, view: thumb(n) };
      }),
    );
  const pick = async () => {
    const l = await call<string[]>('pick', {
      exts: IMAGES,
      multi: true,
      title: 'Choose photos',
      name: 'Images',
    });
    if (l.length) addFiles(l);
  };
  const save = async () => {
    setSaving(true);
    try {
      const files: any[] = [];
      for (const [i, s] of shots.entries()) {
        const cv = straighten(s.src, s.quad, s.look, s.turn);
        const blob = await new Promise<Blob>((ok) =>
          cv.toBlob((b) => ok(b!), 'image/jpeg', s.look === 'bw' ? 0.8 : 0.86),
        );
        files.push({
          path: await call<string>(
            'temp-file',
            `${i ? `Page ${i + 1}` : o.name?.trim() || `Scan ${new Date().toLocaleDateString('sv')}`}.jpg`,
            new Uint8Array(await blob.arrayBuffer()),
          ),
        });
      }
      await c.start(
        { size: o.size, orientation: 'auto', margin: 0, ocrAfter: !!o.read, langs: o.langs },
        files,
      );
    } catch (e: any) {
      toast(e.message, true);
    }
    setSaving(false);
  };
  const move = (i: number, d: number) =>
    setShots((l) => {
      const n = [...l],
        j = i + d;
      if (!n[j]) return l;
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  const [drag, setDrag] = useState<number | null>(null);
  /** Android's own camera app takes the picture, so Paperloom needs no camera permission. */
  const shoot = async () => {
    const p = await call<string | null>('camera').catch((e) => toast(e.message, true));
    if (p) addFiles([p]);
  };
  useEffect(() => c.set({ touched: shots.length > 0 }), [shots.length > 0]);
  const Photos = (
    <button type="button" onClick={pick}>
      <Images size={26} />
      <b>Photos</b>
      <small>Pictures already on this {DEVICE}</small>
    </button>
  );
  const Sources = PHONE ? (
    <div className="sources">
      <button type="button" onClick={shoot}>
        <Camera size={26} />
        <b>Camera</b>
        <small>Take a photo of each page</small>
      </button>
      {Photos}
    </div>
  ) : (
    <div className="sources">
      <button type="button" onClick={startPhone}>
        <Smartphone size={26} />
        <b>Phone</b>
        <small>Scan a code and take photos</small>
      </button>
      <button type="button" onClick={() => setCam(true)}>
        <Camera size={26} />
        <b>Webcam</b>
        <small>Hold the page to the camera</small>
      </button>
      {Photos}
    </div>
  );
  return (
    <Frame
      c={c}
      folded
      why={saving ? 'Preparing pages…' : busy ? 'Reading photos…' : !shots.length && 'Add at least one page.'}
      verb={shots.length ? `Create PDF, ${plural(shots.length, 'page')}` : undefined}
      onRun={save}
      side={
        <>
          {shots.length > 0 && (
            <Group label="Add pages">
              <div className="two">
                {PHONE ? (
                  <Button icon={<Camera size={15} />} onClick={shoot}>
                    Camera
                  </Button>
                ) : (
                  <>
                    <Button icon={<Smartphone size={15} />} onClick={startPhone}>
                      Phone
                    </Button>
                    <Button icon={<Camera size={15} />} onClick={() => setCam(true)}>
                      Webcam
                    </Button>
                  </>
                )}
                <Button icon={<Images size={15} />} onClick={pick}>
                  Photos
                </Button>
              </div>
            </Group>
          )}
          {phoneErr && <Note kind="bad">{phoneErr}</Note>}
          {shot && (
            <>
              <Group label="Look">
                <Select
                  label="Look"
                  value={shot.look}
                  onChange={(look) => {
                    patch(shot.id, { look: look as Look });
                    c.set({ look });
                  }}
                  options={LOOKS.map(([value, label]) => ({ value, label }))}
                />
                {shots.length > 1 && (
                  <Button
                    kind="ghost"
                    onClick={() =>
                      setShots((l) =>
                        l.map((s) => {
                          const n = { ...s, look: shot.look };
                          return { ...n, view: thumb(n) };
                        }),
                      )
                    }
                  >
                    Use for all pages
                  </Button>
                )}
              </Group>
            </>
          )}
          <Field label="Page size">
            <Select
              value={o.size}
              onChange={(size) => c.set({ size })}
              options={[
                { value: 'a4', label: 'A4' },
                { value: 'letter', label: 'US Letter' },
                { value: 'fit', label: 'Same as the photo' },
              ]}
            />
          </Field>
          <Field label="File name">
            <input
              type="text"
              value={o.name ?? ''}
              placeholder={`Scan ${new Date().toLocaleDateString('sv')}`}
              onChange={(e) => c.set({ name: e.target.value })}
            />
          </Field>
          <Toggle
            checked={!!o.read}
            onChange={(read) => c.set({ read })}
            hint="So you can search and copy it."
          >
            Recognize the text
          </Toggle>
          {o.read && (
            <OcrLangs value={o.langs?.length ? o.langs : ['eng']} onChange={(langs) => c.set({ langs })} />
          )}
        </>
      }
    >
      {!shots.length ? (
        <div className="zone">
          <div className="zcard wide">
            <h1>Scan to PDF</h1>
            <p>Page edges are found and straightened for you.</p>
            {Sources}
            {busy > 0 && <span className="spin" />}
          </div>
        </div>
      ) : (
        <div className="scan">
          <div className="scanmain">
            {shot &&
              (adjust ? (
                <Corners
                  key={shot.id}
                  s={shot}
                  done={(quad) => {
                    if (quad) patch(shot.id, { quad });
                    setAdjust(false);
                  }}
                />
              ) : (
                <>
                  <img src={shot.view} alt="Scanned page" />
                  <div className="scanbar">
                    <Button icon={<Wand2 size={15} />} onClick={() => setAdjust(true)}>
                      Adjust corners
                    </Button>
                    <IconButton label="Rotate" onClick={() => patch(shot.id, { turn: shot.turn + 90 })}>
                      <RotateCw size={17} />
                    </IconButton>
                    <IconButton
                      label="Delete page"
                      onClick={() => {
                        setShots((l) => l.filter((s) => s.id !== shot.id));
                        setCur(null);
                      }}
                    >
                      <Trash2 size={17} />
                    </IconButton>
                  </div>
                </>
              ))}
          </div>
          <div className="strip">
            {shots.map((s, i) => (
              <button
                type="button"
                key={s.id}
                draggable={!PHONE}
                onDragStart={() => setDrag(i)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (drag !== null && drag !== i) {
                    move(drag, i > drag ? 1 : -1);
                    setDrag(i > drag ? drag + 1 : drag - 1);
                  }
                }}
                onDragEnd={() => setDrag(null)}
                className={cx(s.id === shot?.id && 'on')}
                aria-label={`Page ${i + 1}`}
                onClick={() => {
                  setCur(s.id);
                  setAdjust(false);
                }}
                onKeyDown={(e) => {
                  if (e.altKey && /Left|Right/.test(e.key)) move(i, e.key === 'ArrowLeft' ? -1 : 1);
                }}
              >
                <img src={s.view} alt="" />
                <i>{i + 1}</i>
              </button>
            ))}
            {busy > 0 && <span className="spin" />}
          </div>
        </div>
      )}
      {cam && <Webcam onClose={() => setCam(false)} onShot={addImage} />}
      {phone && (
        <Dialog
          title="Scan with your phone"
          onClose={() => setPhone(null)}
          footer={
            <Button kind="primary" onClick={() => setPhone(null)}>
              Done
            </Button>
          }
        >
          <div className="phone">
            <div className="qr" dangerouslySetInnerHTML={{ __html: phone.qr }} />
            <ol>
              <li>Connect your phone to the same Wi-Fi as this computer.</li>
              <li>Point its camera at the code and open the link.</li>
              <li>Take a photo of each page. It appears here right away.</li>
            </ol>
          </div>
          <p className="fhint">
            Photos go straight from your phone to this computer. If your computer asks, allow Paperloom on
            private networks. The link stops working when you close this window.
          </p>
          <p className="fhint">
            No camera app for codes? Type this address in the phone’s browser:{' '}
            <b className="addr">{phone.url}</b>
          </p>
          {sent > 0 && <Note kind="good">{plural(sent, 'page')} received.</Note>}
        </Dialog>
      )}
    </Frame>
  );
}
function Corners({ s, done }: { s: Shot; done: (q: Quad | null) => void }) {
  const [q, setQ] = useState<Quad>(s.quad);
  const cv = useRef<HTMLCanvasElement>(null),
    box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = cv.current!,
      k = Math.min(1, 1500 / Math.max(s.src.width, s.src.height));
    c.width = s.src.width * k;
    c.height = s.src.height * k;
    c.getContext('2d')!.drawImage(s.src, 0, 0, c.width, c.height);
  }, [s.src]);
  const grab = (e: React.PointerEvent, i: number) => {
    e.preventDefault();
    const mv = (m: PointerEvent) => {
      const r = box.current!.getBoundingClientRect();
      const p: P = [
        Math.min(1, Math.max(0, (m.clientX - r.left) / r.width)),
        Math.min(1, Math.max(0, (m.clientY - r.top) / r.height)),
      ];
      setQ((o) => o.map((x, k) => (k === i ? p : x)) as Quad);
    };
    const up = () => {
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', up);
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  };
  return (
    <>
      <div
        className="corners"
        ref={box}
        style={{ aspectRatio: `${s.src.width}/${s.src.height}`, ['--r' as any]: s.src.width / s.src.height }}
      >
        <canvas ref={cv} />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <polygon points={q.map((p) => `${p[0] * 100},${p[1] * 100}`).join(' ')} />
        </svg>
        {q.map((p, i) => (
          <button
            type="button"
            key={i}
            aria-label={`Corner ${i + 1}`}
            style={{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%` }}
            onPointerDown={(e) => grab(e, i)}
          />
        ))}
      </div>
      <div className="scanbar">
        <Button kind="primary" onClick={() => done(q)}>
          Apply
        </Button>
        <Button onClick={() => setQ(findPage(s.src))}>Find again</Button>
        <Button onClick={() => setQ(whole)}>Whole photo</Button>
        <IconButton label="Cancel" onClick={() => done(null)}>
          <X size={17} />
        </IconButton>
      </div>
    </>
  );
}
function Webcam({ onClose, onShot }: { onClose: () => void; onShot: (b: ImageBitmap) => Promise<void> }) {
  const v = useRef<HTMLVideoElement>(null),
    stream = useRef<MediaStream | null>(null);
  const [err, setErr] = useState(''),
    [list, setList] = useState<MediaDeviceInfo[]>([]),
    [dev, setDev] = useState(''),
    [n, setN] = useState(0),
    [flash, setFlash] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: dev ? { exact: dev } : undefined,
            width: { ideal: 3840 },
            height: { ideal: 2160 },
          },
        });
        if (!live) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.current = s;
        v.current!.srcObject = s;
        await v.current!.play().catch(() => {});
        setList((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'));
      } catch (e: any) {
        setErr(
          e.name === 'NotAllowedError'
            ? 'Camera access is turned off for Paperloom in your system’s privacy settings.'
            : e.name === 'NotFoundError'
              ? 'No camera was found on this computer.'
              : 'The camera could not be started. Another program may be using it.',
        );
      }
    })();
    return () => {
      live = false;
      stream.current?.getTracks().forEach((t) => t.stop());
    };
  }, [dev]);
  return (
    <Dialog
      title="Scan with your webcam"
      onClose={onClose}
      wide
      footer={
        <>
          {list.length > 1 && (
            <Segmented
              label="Camera"
              value={dev || list[0].deviceId}
              onChange={setDev}
              options={list.slice(0, 3).map((d, i) => ({
                value: d.deviceId,
                label: d.label.split('(')[0].trim() || `Camera ${i + 1}`,
              }))}
            />
          )}
          <span className="grow" />
          <Button onClick={onClose}>{n ? `Done, ${plural(n, 'page')}` : 'Close'}</Button>
          <Button
            kind="primary"
            disabled={!!err}
            icon={<Camera size={16} />}
            onClick={async () => {
              if (!v.current?.videoWidth) return;
              setFlash(true);
              setTimeout(() => setFlash(false), 180);
              await onShot(await createImageBitmap(v.current));
              setN((x) => x + 1);
            }}
          >
            Take photo
          </Button>
        </>
      }
    >
      {err ? (
        <Note kind="bad">{err}</Note>
      ) : (
        <div className={cx('cam', flash && 'flash')}>
          <video ref={v} muted playsInline />
        </div>
      )}
    </Dialog>
  );
}
