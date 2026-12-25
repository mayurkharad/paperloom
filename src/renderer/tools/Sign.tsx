import { DEVICE, hint } from '../../shared/phone';
import { useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  Check,
  PenLine,
  Plus,
  Redo2,
  ShieldCheck,
  Trash2,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import type { El } from '../../shared/overlay';
import { call, uid, type Signature } from '../api';
import { useApp } from '../context';
import { fileUrl } from '../pdf';
import {
  Button,
  Colors,
  cx,
  Dialog,
  Field,
  Group,
  IconButton,
  Note,
  Segmented,
  Slider,
  Toggle,
  toast,
} from '../ui/kit';
import { PageStack } from '../ui/Stack';
import { Frame, Single, type Ctx } from './core';
import { fitText, Layer } from './Elements';
import { finalEls, Props, useBoard } from './Editor';

const INKS = ['#111111', '#1a3f8f', '#1f5fbf', '#7a1f1f'];
/** Cut away the empty border so the signature sits exactly where it is placed. */
function trim(c: HTMLCanvasElement): { src: string; ratio: number } | null {
  const g = c.getContext('2d')!,
    { width: W, height: H } = c,
    d = g.getImageData(0, 0, W, H).data;
  let x0 = W,
    y0 = H,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (d[(y * W + x) * 4 + 3] > 12) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  const p = 6,
    w = x1 - x0 + 1 + p * 2,
    h = y1 - y0 + 1 + p * 2,
    o = document.createElement('canvas');
  o.width = w;
  o.height = h;
  o.getContext('2d')!.drawImage(c, x0 - p, y0 - p, w, h, 0, 0, w, h);
  return { src: o.toDataURL('image/png'), ratio: w / h };
}
type Pt = { x: number; y: number; t: number };
function stroke(g: CanvasRenderingContext2D, p: Pt[], color: string, base: number) {
  g.fillStyle = color;
  let w = base;
  if (p.length < 3) {
    g.beginPath();
    g.arc(p[0].x, p[0].y, base * 0.75, 0, 7);
    g.fill();
    return;
  }
  // faster strokes are thinner, like a real pen
  for (let i = 1; i < p.length - 1; i++) {
    const a = { x: (p[i - 1].x + p[i].x) / 2, y: (p[i - 1].y + p[i].y) / 2 },
      b = { x: (p[i].x + p[i + 1].x) / 2, y: (p[i].y + p[i + 1].y) / 2 };
    const v = Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y) / Math.max(1, p[i + 1].t - p[i].t),
      to = base * Math.max(0.42, Math.min(1.35, 1.35 - v * 0.17)),
      from = w;
    w = from * 0.72 + to * 0.28;
    const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let k = 0; k <= n; k++) {
      const t = k / n,
        u = 1 - t;
      g.beginPath();
      g.arc(
        u * u * a.x + 2 * u * t * p[i].x + t * t * b.x,
        u * u * a.y + 2 * u * t * p[i].y + t * t * b.y,
        (from + (w - from) * t) / 2,
        0,
        7,
      );
      g.fill();
    }
  }
}
const HANDS = ['Caveat', 'Dancing Script', 'Homemade Apple', 'Sacramento'];

function Maker({
  kind,
  onClose,
  onSave,
}: {
  kind: Signature['kind'];
  onClose: () => void;
  onSave: (s: Signature) => void;
}) {
  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>(kind === 'stamp' ? 'upload' : 'draw');
  const [ink, setInk] = useState('#111111');
  const [name, setName] = useState('');
  const [hand, setHand] = useState(HANDS[1]);
  const strokes = useRef<Pt[][]>([]);
  const [n, setN] = useState(0);
  const pad = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [clean, setClean] = useState(kind !== 'stamp');
  const [level, setLevel] = useState(60);
  const [prev, setPrev] = useState<{ src: string; ratio: number } | null>(null);
  const W = 1560,
    H = 600;
  const paint = () => {
    const g = pad.current?.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, W, H);
    strokes.current.forEach((s) => stroke(g, s, ink, 9));
  };
  useEffect(paint, [ink, n, tab]);
  useEffect(() => {
    if (!img) {
      setPrev(null);
      return;
    }
    const k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)),
      c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0, c.width, c.height);
    if (clean) {
      // paper becomes transparent, ink keeps its colour
      const id = g.getImageData(0, 0, c.width, c.height),
        d = id.data;
      const hist = new Uint32Array(256);
      for (let i = 0; i < d.length; i += 4)
        if (d[i + 3] > 128) hist[((d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10) | 0]++;
      let sum = 0,
        tot = 0;
      hist.forEach((v) => (tot += v));
      let paper = 255;
      for (let i = 255; i >= 0; i--) {
        sum += hist[i];
        if (sum > tot * 0.3) {
          paper = i;
          break;
        }
      }
      const hi = paper * (0.55 + level / 250),
        lo = hi * 0.62;
      for (let i = 0; i < d.length; i += 4) {
        const l = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
        d[i + 3] = Math.min(d[i + 3], Math.max(0, Math.min(255, ((hi - l) / (hi - lo)) * 255)));
      }
      g.putImageData(id, 0, 0);
    }
    setPrev(trim(c));
  }, [img, clean, level]);
  const point = (e: React.PointerEvent): Pt => {
    const r = pad.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * W,
      y: ((e.clientY - r.top) / r.height) * H,
      t: e.timeStamp,
    };
  };
  const make = async () => {
    let r: { src: string; ratio: number } | null = null;
    if (tab === 'draw') r = trim(pad.current!);
    else if (tab === 'type') {
      await document.fonts.load(`500 200px "${hand}"`);
      const c = document.createElement('canvas'),
        g = c.getContext('2d')!;
      g.font = `500 200px "${hand}"`;
      c.width = Math.ceil(g.measureText(name).width) + 240;
      c.height = 460;
      g.font = `500 200px "${hand}"`;
      g.fillStyle = ink;
      g.textBaseline = 'middle';
      g.fillText(name, 120, 230);
      r = trim(c);
    } else r = prev;
    if (r) onSave({ id: uid(), kind, ...r });
  };
  const ok = tab === 'draw' ? n > 0 : tab === 'type' ? !!name.trim() : !!prev;
  return (
    <Dialog
      title={
        kind === 'initials' ? 'Add your initials' : kind === 'stamp' ? 'Add a stamp' : 'Add your signature'
      }
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" disabled={!ok} onClick={make}>
            Save
          </Button>
        </>
      }
    >
      <Segmented
        label="How to add it"
        value={tab}
        onChange={setTab}
        options={[
          {
            value: 'draw',
            label: (
              <>
                <PenLine size={15} />
                Draw
              </>
            ),
          },
          {
            value: 'type',
            label: (
              <>
                <Type size={15} />
                Type
              </>
            ),
          },
          {
            value: 'upload',
            label: (
              <>
                <Upload size={15} />
                Upload
              </>
            ),
          },
        ]}
      />
      {tab === 'draw' && (
        <>
          <div className="pad">
            <canvas
              ref={pad}
              width={W}
              height={H}
              aria-label="Draw here"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                strokes.current.push([point(e)]);
                paint();
                setN((x) => x + 1);
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                const s = strokes.current[strokes.current.length - 1],
                  p = point(e),
                  l = s[s.length - 1];
                if (Math.hypot(p.x - l.x, p.y - l.y) > 4) {
                  s.push(p);
                  paint();
                }
              }}
            />
            {n === 0 && <span>Sign here with your mouse, pen or finger</span>}
          </div>
          <div className="inline">
            <Colors label="Ink" value={ink} swatches={INKS} onChange={setInk} />
            <span className="grow" />
            <Button
              icon={<Undo2 size={15} />}
              disabled={!n}
              onClick={() => {
                strokes.current.pop();
                setN(strokes.current.length);
              }}
            >
              Undo
            </Button>
            <Button
              disabled={!n}
              onClick={() => {
                strokes.current = [];
                setN(0);
              }}
            >
              Clear
            </Button>
          </div>
        </>
      )}
      {tab === 'type' && (
        <>
          <Field label={kind === 'initials' ? 'Initials' : 'Your name'}>
            <input
              type="text"
              autoFocus
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <div className="hands" role="radiogroup" aria-label="Handwriting">
            {HANDS.map((f) => (
              <button
                type="button"
                key={f}
                role="radio"
                aria-checked={hand === f}
                className={hand === f ? 'on' : ''}
                style={{ fontFamily: `"${f}"`, color: ink }}
                onClick={() => setHand(f)}
              >
                {name || 'Your name'}
              </button>
            ))}
          </div>
          <Colors label="Ink" value={ink} swatches={INKS} onChange={setInk} />
        </>
      )}
      {tab === 'upload' && (
        <>
          <div className="pad up">
            {prev ? (
              <img src={prev.src} alt="Preview" />
            ) : (
              <Button icon={<Upload size={16} />} onClick={load}>
                Choose a picture
              </Button>
            )}
          </div>
          {img && (
            <div className="inline">
              <Toggle checked={clean} onChange={setClean}>
                Remove the paper background
              </Toggle>
              <span className="grow" />
              <Button onClick={load}>Choose another</Button>
            </div>
          )}
          {img && clean && (
            <Field label="Keep more ink">
              <Slider
                label="Keep more ink"
                value={level}
                min={10}
                max={100}
                onChange={setLevel}
                show={(v) => `${v}%`}
              />
            </Field>
          )}
        </>
      )}
    </Dialog>
  );
  async function load() {
    const [p] = await call<string[]>('pick', {
      exts: ['png', 'jpg', 'jpeg', 'webp', 'bmp'],
      title: 'Choose a picture',
      name: 'Images',
    });
    if (!p) return;
    const i = new Image();
    i.src = fileUrl(p);
    try {
      await i.decode();
      setImg(i);
    } catch {
      toast('That image could not be read.', true);
    }
  }
}

function SealSetup({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [mode, setMode] = useState<'new' | 'file'>('new');
  const [name, setName] = useState(''),
    [email, setEmail] = useState(''),
    [file, setFile] = useState(''),
    [pw, setPw] = useState(''),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setErr('');
    try {
      app.setSettings(
        mode === 'new'
          ? await call('seal-create', name.trim(), email.trim())
          : await call('seal-import', file, pw),
      );
      onClose();
      toast('Your certificate is ready.');
    } catch (e: any) {
      setErr(e.message);
    }
    setBusy(false);
  };
  return (
    <Dialog
      title="Set up your certificate"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" disabled={busy || (mode === 'new' ? !name.trim() : !file)} onClick={go}>
            {busy ? 'Setting up…' : 'Set up'}
          </Button>
        </>
      }
    >
      <p className="fhint">
        A certificate seals the finished file. PDF readers can then tell whether anything was changed after
        you signed.
      </p>
      <Segmented
        label="Certificate"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'new', label: 'Create one' },
          { value: 'file', label: 'Use my own' },
        ]}
      />
      {mode === 'new' ? (
        <>
          <Field label="Your name">
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Email (optional)">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <p className="fhint">
            This certificate is made on your {DEVICE}. Other people’s PDF readers will show it as valid but
            from an unknown signer. For a verified identity, use one from a certificate authority.
          </p>
        </>
      ) : (
        <>
          <Group label="Certificate file">
            <Button
              onClick={async () => {
                const [p] = await call<string[]>('pick', {
                  exts: ['p12', 'pfx'],
                  title: 'Choose your certificate',
                  name: 'Certificates',
                });
                if (p) setFile(p);
              }}
            >
              {file ? file.split(/[\\/]/).pop() : 'Choose a .p12 or .pfx file'}
            </Button>
          </Group>
          <Field label="Certificate password">
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </Field>
        </>
      )}
      {err && <Note kind="bad">{err}</Note>}
    </Dialog>
  );
}

export function Sign({ c }: { c: Ctx }) {
  const app = useApp(),
    f = c.files[0],
    sigs = app.settings.signatures;
  const [pick, setPick] = useState<Signature | null>(null);
  const [make, setMake] = useState<Signature['kind'] | null>(null);
  const [seal, setSeal] = useState(false);
  const [setup, setSetup] = useState(false);
  const { b, h, stack, setStyle } = useBoard(c, f, 'select', () => {
    if (!pick) return null;
    const w = Math.min(pick.kind === 'initials' ? 70 : 170, 70 * pick.ratio);
    return { type: 'image', src: pick.src, kind: pick.kind, w, h: w / pick.ratio };
  });
  const add = (kind: Signature['kind']) => setMake(kind);
  const choose = (s: Signature) => {
    setPick(s);
    b.setMode('place');
  };
  const word = (text: string) => {
    const p = stack.current?.page ?? 0,
      g = f.sizes[p];
    const e = fitText({
      id: uid(),
      page: p,
      type: 'text',
      text,
      font: 'Arial',
      size: 12,
      color: '#111111',
      x: g.w * 0.4,
      y: g.h * 0.45,
      w: 10,
      h: 14,
      nowrap: true,
    } as El);
    b.put((l) => [...l, e]);
    b.setMode('select');
    b.setSel([e.id]);
    if (!text) b.setEditing(e.id);
  };
  const els = finalEls(b.els),
    signed = els.some((e) => e.type === 'image');
  return (
    <Frame
      c={c}
      why={
        !els.length &&
        !seal &&
        (sigs.length ? hint('Choose a signature, then click the page.') : 'Add your signature first.')
      }
      build={() => ({ elements: els, seal })}
      side={
        f?.state === 'ok' && (
          <>
            {(['signature', 'initials', 'stamp'] as const).map((k) => {
              const l = sigs.filter((s) => s.kind === k);
              const title = { signature: 'Signatures', initials: 'Initials', stamp: 'Stamps' }[k];
              return (
                <Group key={k} label={title}>
                  <div className="siglist">
                    {l.map((s) => (
                      <div key={s.id} className={cx('sig', b.mode === 'place' && pick?.id === s.id && 'on')}>
                        <button type="button" onClick={() => choose(s)} aria-label={`Place this ${k}`}>
                          <img src={s.src} alt="" />
                        </button>
                        <IconButton
                          label="Delete"
                          onClick={() => app.save({ signatures: sigs.filter((x) => x.id !== s.id) })}
                        >
                          <Trash2 size={14} />
                        </IconButton>
                      </div>
                    ))}
                    <button type="button" className="signew" onClick={() => add(k)}>
                      <Plus size={16} />
                      {l.length ? 'Another' : `Add ${k === 'initials' ? 'initials' : `a ${k}`}`}
                    </button>
                  </div>
                </Group>
              );
            })}
            {b.mode === 'place' && (
              <p className="tip">{hint('Click the page where it should go. Press Esc to stop.')}</p>
            )}
            <Group label="Also add">
              <div className="two">
                <Button
                  icon={<CalendarDays size={15} />}
                  onClick={() => word(new Date().toLocaleDateString())}
                >
                  Date
                </Button>
                <Button icon={<Type size={15} />} onClick={() => word('')}>
                  Text
                </Button>
                <Button
                  icon={<Check size={15} />}
                  className={b.mode === 'tick' ? 'on' : ''}
                  onClick={() => b.setMode(b.mode === 'tick' ? 'select' : 'tick')}
                >
                  Tick
                </Button>
              </div>
            </Group>
            {b.sel.length > 0 && <Props b={b} setStyle={setStyle} sign />}
            <div className="sealbox">
              <Toggle
                checked={seal}
                disabled={!app.settings.hasSeal}
                onChange={setSeal}
                hint={
                  app.settings.hasSeal
                    ? `Certificate of ${app.settings.sealName}. Later changes will show.`
                    : 'Lets readers check that nothing was changed later.'
                }
              >
                Seal with a certificate
              </Toggle>
              <Button kind="ghost" icon={<ShieldCheck size={15} />} onClick={() => setSetup(true)}>
                {app.settings.hasSeal ? 'Change certificate' : 'Set up a certificate'}
              </Button>
            </div>
            {signed && (
              <p className="fhint">Some contracts ask for a certified signature. Check what yours needs.</p>
            )}
          </>
        )
      }
    >
      <Single c={c}>
        {(f) => (
          <PageStack
            ref={stack}
            path={f.work}
            sizes={f.sizes}
            onBlank={() => {
              b.setSel([]);
              b.setEditing(null);
            }}
            layer={(p, z) => <Layer b={b} page={p} z={z} />}
            bar={
              <div className="ebar" role="toolbar" aria-label="Signing tools">
                <span className="ehint">
                  {b.mode === 'place'
                    ? hint('Click to place your signature')
                    : 'Choose a signature on the left'}
                </span>
                <span className="grow" />
                <IconButton label="Undo" disabled={!h.canUndo} onClick={h.undo}>
                  <Undo2 size={18} />
                </IconButton>
                <IconButton label="Redo" disabled={!h.canRedo} onClick={h.redo}>
                  <Redo2 size={18} />
                </IconButton>
              </div>
            }
          />
        )}
      </Single>
      {make && (
        <Maker
          kind={make}
          onClose={() => setMake(null)}
          onSave={(s) => {
            app.save({ signatures: [...sigs, s] });
            setMake(null);
            choose(s);
          }}
        />
      )}
      {setup && (
        <SealSetup
          onClose={() => {
            setSetup(false);
          }}
        />
      )}
    </Frame>
  );
}
