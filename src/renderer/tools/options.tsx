import { DEVICE } from '../../shared/phone';
import { useEffect, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import {
  numberDefaults,
  watermarkDefaults,
  type NumberOptions,
  type WatermarkOptions,
} from '../../shared/overlay';
import { bytes, call, on } from '../api';
import { fileUrl } from '../pdf';
import { FontPick } from '../ui/fonts';
import {
  Button,
  Choice,
  Colors,
  cx,
  Field,
  Group,
  Num,
  Segmented,
  Select,
  Slider,
  Toggle,
  toast,
} from '../ui/kit';
import { mtName, OCR_LANGS, ocrName } from './languages';

export type OptProps = { o: any; set: (p: any) => void };

export const CompressOpts = ({ o, set }: OptProps) => (
  <Choice
    label="Compression"
    value={o.level ?? 'recommended'}
    onChange={(level) => set({ level })}
    options={[
      { value: 'extreme', title: 'Smallest file', text: 'Pictures are softened. Good for email.' },
      { value: 'recommended', title: 'Balanced', text: 'Much smaller and still sharp.' },
      { value: 'light', title: 'Best quality', text: 'Smaller only where nothing is lost to the eye.' },
    ]}
  />
);

export function OcrLangs({ value, onChange }: { value: string[]; onChange: (l: string[]) => void }) {
  const [have, setHave] = useState<string[]>(['eng']);
  const [load, setLoad] = useState<Record<string, number>>({});
  useEffect(() => {
    call<string[]>('ocr-installed').then(setHave);
    return on('download', (l: string, d: number, t: number) =>
      setLoad((x) => ({ ...x, [l]: Math.min(0.98, d / t) })),
    );
  }, []);
  const add = async (l: string) => {
    if (!l || value.includes(l)) return;
    if (!have.includes(l)) {
      setLoad((x) => ({ ...x, [l]: 0 }));
      try {
        await call('ocr-install', l);
        setHave((h) => [...h, l]);
      } catch (e: any) {
        toast(e.message, true);
        setLoad(({ [l]: _, ...x }) => x);
        return;
      }
      setLoad(({ [l]: _, ...x }) => x);
    }
    onChange([...value, l].slice(-3));
  };
  return (
    <Group label="Language in the document" hint="Up to three. A new language is downloaded once.">
      <div className="chips">
        {value.map((l) => (
          <button
            type="button"
            className="chip on"
            key={l}
            title={value.length > 1 ? 'Remove' : undefined}
            disabled={value.length < 2}
            onClick={() => onChange(value.filter((x) => x !== l))}
          >
            {ocrName(l)}
            {value.length > 1 && ' ×'}
          </button>
        ))}
        {Object.entries(load).map(([l, p]) => (
          <span className="chip" key={l}>
            {ocrName(l)} {Math.round(p * 100)}%
          </span>
        ))}
      </div>
      <Select
        label="Add a language"
        value=""
        onChange={add}
        options={[
          { value: '', label: 'Add a language…' },
          ...OCR_LANGS.filter((l) => !value.includes(l[0])).map(([v, n]) => ({
            value: v,
            label: have.includes(v) ? n : `${n} (download)`,
          })),
        ]}
      />
    </Group>
  );
}
export const OcrOpts = ({ o, set }: OptProps) => (
  <>
    <OcrLangs value={o.langs?.length ? o.langs : ['eng']} onChange={(langs) => set({ langs })} />
    <Toggle
      checked={!!o.force}
      onChange={(force) => set({ force })}
      hint="Use this when copied text comes out as nonsense."
    >
      Also redo pages that already have text
    </Toggle>
  </>
);
/** Shown in converters: scans are read automatically. */
export const ScanOpts = ({ o, set }: OptProps) => (
  <>
    <Toggle
      checked={o.ocr !== false}
      onChange={(ocr) => set({ ocr })}
      hint="Turns pictures of text into real text."
    >
      Read scanned pages
    </Toggle>
    {o.ocr !== false && (
      <OcrLangs value={o.langs?.length ? o.langs : ['eng']} onChange={(langs) => set({ langs })} />
    )}
  </>
);

export const ImagePageOpts = ({ o, set }: OptProps) => (
  <>
    <Field label="Page size">
      <Select
        value={o.size}
        onChange={(size) => set({ size })}
        options={[
          { value: 'fit', label: 'Same as the image' },
          { value: 'a4', label: 'A4' },
          { value: 'letter', label: 'US Letter' },
        ]}
      />
    </Field>
    {o.size !== 'fit' && (
      <Group label="Orientation">
        <Segmented
          label="Orientation"
          value={o.orientation}
          onChange={(orientation) => set({ orientation })}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'portrait', label: 'Portrait' },
            { value: 'landscape', label: 'Landscape' },
          ]}
        />
      </Group>
    )}
    <Group label="Margin">
      <Segmented
        label="Margin"
        value={o.margin}
        onChange={(margin) => set({ margin })}
        options={[
          { value: 0, label: 'None' },
          { value: 18, label: 'Small' },
          { value: 45, label: 'Large' },
        ]}
      />
    </Group>
  </>
);
export const PdfaOpts = ({ o, set }: OptProps) => (
  <Choice
    label="Standard"
    value={o.level ?? '2b'}
    onChange={(level) => set({ level })}
    options={[
      { value: '1b', title: 'PDF/A-1b', text: 'The oldest and strictest. No transparency.' },
      { value: '2b', title: 'PDF/A-2b', text: 'Right for most archives.' },
      { value: '3b', title: 'PDF/A-3b', text: 'Allows attached files.' },
    ]}
  />
);
export const ImageOutOpts = ({ o, set }: OptProps) => (
  <>
    <Choice
      label="What to save"
      value={o.mode ?? 'pages'}
      onChange={(mode) => set({ mode })}
      options={[
        { value: 'pages', title: 'Every page as an image' },
        { value: 'extract', title: 'Only the pictures inside' },
      ]}
    />
    <Group label="Format">
      <Segmented
        label="Format"
        value={o.format ?? 'jpg'}
        onChange={(format) => set({ format })}
        options={[
          { value: 'jpg', label: 'JPG' },
          { value: 'png', label: 'PNG' },
        ]}
      />
    </Group>
    {(o.mode ?? 'pages') === 'pages' && (
      <Group label="Sharpness">
        <Segmented
          label="Sharpness"
          value={o.dpi ?? 150}
          onChange={(dpi) => set({ dpi })}
          options={[
            { value: 96, label: 'Screen', title: '96 dpi' },
            { value: 150, label: 'Good', title: '150 dpi' },
            { value: 300, label: 'Print', title: '300 dpi' },
          ]}
        />
      </Group>
    )}
  </>
);
export const ExcelOpts = ({ o, set }: OptProps) => (
  <Choice
    label="Sheets"
    value={o.mode ?? 'pages'}
    onChange={(mode) => set({ mode })}
    options={[
      { value: 'pages', title: 'One sheet per page', text: 'Tables and the text around them.' },
      { value: 'tables', title: 'One sheet per table', text: 'Only tables, nothing else.' },
      { value: 'single', title: 'Everything on one sheet' },
    ]}
  />
);

const SPOT = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'],
  WHERE: Record<string, string> = { t: 'Top', m: 'Middle', b: 'Bottom', l: 'left', c: 'center', r: 'right' };
export const Spots = ({
  value,
  onChange,
  rows = 'tmb',
  off,
}: {
  value: string;
  onChange: (v: string) => void;
  rows?: string;
  off?: boolean;
}) => (
  <div className={cx('spots', off && 'off')} role="radiogroup" aria-label="Position">
    {SPOT.map((p) =>
      rows.includes(p[0]) ? (
        <button
          type="button"
          key={p}
          role="radio"
          aria-checked={!off && value === p}
          aria-label={`${WHERE[p[0]]} ${WHERE[p[1]]}`}
          title={`${WHERE[p[0]]} ${WHERE[p[1]]}`}
          disabled={off}
          className={value === p ? 'on' : ''}
          onClick={() => onChange(p)}
        />
      ) : (
        <span key={p} />
      ),
    )}
  </div>
);
const Range = ({ o, set }: OptProps) => (
  <Group label="Pages">
    <div className="inline">
      <span>From</span>
      <Num label="First page" value={o.from} min={1} onChange={(from) => set({ from })} />
      <span>to</span>
      <EndPage value={o.to} onChange={(to) => set({ to })} />
    </div>
  </Group>
);
const EndPage = ({ value, onChange }: { value: number; onChange: (n: number) => void }) => {
  const [t, setT] = useState(value ? String(value) : '');
  return (
    <input
      className="short"
      inputMode="numeric"
      aria-label="Last page"
      placeholder="end"
      value={t}
      onChange={(e) => {
        const v = e.target.value.replace(/\D/g, '');
        setT(v);
        onChange(v ? +v : 0);
      }}
    />
  );
};

export function NumberOpts({ o, set }: { o: NumberOptions; set: (p: any) => void }) {
  const formats = ['{n}', 'Page {n}', '{n} / {N}', 'Page {n} of {N}', '- {n} -', '{r}'];
  const custom = !formats.includes(o.format);
  const show = (f: string) => f.replace('{n}', '1').replace('{N}', '9').replace('{r}', 'i, ii, iii');
  return (
    <>
      <Group label="Position">
        <Spots rows="tb" value={o.position} onChange={(position) => set({ position })} />
      </Group>
      <Field label="Style">
        <Select
          value={custom ? 'x' : o.format}
          onChange={(f) => set({ format: f === 'x' ? 'Section {n}' : f })}
          options={[
            ...formats.map((f) => ({ value: f, label: show(f) })),
            { value: 'x', label: 'Your own…' },
          ]}
        />
      </Field>
      {custom && (
        <Field label="Your own style" hint="{n} is the page, {N} the last page.">
          <input type="text" value={o.format} onChange={(e) => set({ format: e.target.value })} />
        </Field>
      )}
      <Range o={o} set={set} />
      <Field label="Start counting at" row>
        <Num value={o.start} min={0} onChange={(start) => set({ start })} />
      </Field>
      <Field label="Distance from the edge" row>
        <Num value={o.margin} min={6} max={150} onChange={(margin) => set({ margin })} unit="pt" />
      </Field>
      <Group label="Text">
        <FontPick value={o.font} onChange={(font) => set({ font })} />
        <div className="inline">
          <Num
            label="Text size"
            value={o.size}
            min={5}
            max={60}
            onChange={(size) => set({ size })}
            unit="pt"
          />
          <button
            type="button"
            className={cx('tb', o.bold && 'on')}
            aria-pressed={o.bold}
            aria-label="Bold"
            onClick={() => set({ bold: !o.bold })}
          >
            <b>B</b>
          </button>
        </div>
        <Colors label="Text color" value={o.color} onChange={(color) => set({ color })} />
      </Group>
      <Toggle
        checked={o.mirror}
        onChange={(mirror) => set({ mirror })}
        hint="Swaps left and right on every other page."
      >
        Facing pages, like a book
      </Toggle>
    </>
  );
}
export async function readImage(p: string, max = 1600): Promise<{ src: string; ratio: number }> {
  const i = new Image();
  i.src = fileUrl(p);
  await i.decode();
  const W = i.naturalWidth || 800,
    H = i.naturalHeight || 600,
    k = Math.min(1, max / Math.max(W, H));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W * k));
  c.height = Math.max(1, Math.round(H * k));
  c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height);
  return {
    src: /\.jpe?g$/i.test(p) ? c.toDataURL('image/jpeg', 0.92) : c.toDataURL('image/png'),
    ratio: W / H,
  };
}
export const pickImage = async (title = 'Choose an image') => {
  const [p] = await call<string[]>('pick', {
    exts: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif'],
    title,
    name: 'Images',
  });
  if (!p) return null;
  try {
    return await readImage(p);
  } catch {
    toast('That image could not be read.', true);
    return null;
  }
};

export function WatermarkOpts({ o, set }: { o: WatermarkOptions; set: (p: any) => void }) {
  return (
    <>
      <Segmented
        label="Kind"
        value={o.kind}
        onChange={(kind) => set({ kind })}
        options={[
          { value: 'text', label: 'Text' },
          { value: 'image', label: 'Image' },
        ]}
      />
      {o.kind === 'text' ? (
        <>
          <Field label="Text">
            <textarea rows={2} value={o.text} onChange={(e) => set({ text: e.target.value })} />
          </Field>
          <Group label="Text style">
            <FontPick value={o.font} onChange={(font) => set({ font })} />
            <div className="inline">
              <Num
                label="Text size"
                value={o.size}
                min={6}
                max={400}
                onChange={(size) => set({ size })}
                unit="pt"
              />
              <button
                type="button"
                className={cx('tb', o.bold && 'on')}
                aria-pressed={o.bold}
                aria-label="Bold"
                onClick={() => set({ bold: !o.bold })}
              >
                <b>B</b>
              </button>
              <button
                type="button"
                className={cx('tb', o.italic && 'on')}
                aria-pressed={o.italic}
                aria-label="Italic"
                onClick={() => set({ italic: !o.italic })}
              >
                <i>I</i>
              </button>
            </div>
            <Colors label="Text color" value={o.color} onChange={(color) => set({ color })} />
          </Group>
        </>
      ) : (
        <Group label="Image">
          {o.image ? (
            <div className="wmimg">
              <img src={o.image} alt="Watermark" />
              <Button icon={<Trash2 size={15} />} onClick={() => set({ image: '' })}>
                Remove
              </Button>
            </div>
          ) : (
            <Button
              icon={<ImagePlus size={16} />}
              onClick={async () => {
                const r = await pickImage('Choose a logo or picture');
                if (r) set({ image: r.src, imageRatio: r.ratio });
              }}
            >
              Choose an image
            </Button>
          )}
          {o.image && (
            <Field label="Size">
              <Slider
                label="Size"
                value={o.scale}
                min={5}
                max={100}
                onChange={(scale) => set({ scale })}
                show={(v) => `${v}%`}
              />
            </Field>
          )}
        </Group>
      )}
      <Group label="Position">
        <Spots value={o.position} off={o.tile} onChange={(position) => set({ position })} />
        <Toggle checked={o.tile} onChange={(tile) => set({ tile })}>
          Repeat across the page
        </Toggle>
      </Group>
      <Field label="Strength">
        <Slider
          label="Strength"
          value={Math.round(o.opacity * 100)}
          min={5}
          max={100}
          onChange={(v) => set({ opacity: v / 100 })}
          show={(v) => `${v}%`}
        />
      </Field>
      <Field label="Angle">
        <Slider
          label="Angle"
          value={o.rotation}
          min={-90}
          max={90}
          step={5}
          onChange={(rotation) => set({ rotation })}
          show={(v) => `${v}°`}
        />
      </Field>
      <Range o={o} set={set} />
      <Toggle checked={o.under} onChange={(under) => set({ under })}>
        Place behind the page content
      </Toggle>
    </>
  );
}
export function ProtectOpts({ o, set }: OptProps) {
  const [show, setShow] = useState(false);
  const p: string = o.password ?? '',
    a = o.allow ?? { print: true, copy: true, edit: true, annotate: true };
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/].filter((r) => r.test(p)).length;
  const bits = p.length * (kinds > 2 ? 6 : kinds > 1 ? 5 : 3.5);
  const s = !p ? 0 : bits < 36 ? 1 : bits < 60 ? 2 : 3;
  const limited = Object.values(a).some((v) => !v);
  return (
    <>
      <Field label="Password">
        <input
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          value={p}
          onChange={(e) => set({ password: e.target.value })}
        />
      </Field>
      <div className={`strength s${s}`} aria-live="polite">
        <i />
        <i />
        <i />
        <span>{['', 'Easy to guess', 'Fair', 'Strong'][s]}</span>
      </div>
      <Field
        label="Type it again"
        error={o.again && o.again !== p ? 'The passwords are different.' : undefined}
      >
        <input
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          value={o.again ?? ''}
          onChange={(e) => set({ again: e.target.value })}
        />
      </Field>
      <Toggle checked={show} onChange={setShow}>
        Show password
      </Toggle>
      <Group label="People with the password may" hint="Most PDF apps respect these limits, but not all.">
        {(
          [
            ['print', 'Print'],
            ['copy', 'Copy text'],
            ['edit', 'Change the document'],
            ['annotate', 'Comment and fill in forms'],
          ] as const
        ).map(([k, t]) => (
          <Toggle key={k} checked={a[k]} onChange={(v) => set({ allow: { ...a, [k]: v } })}>
            {t}
          </Toggle>
        ))}
      </Group>
      {limited && (
        <Field label="Owner password" hint="Lifts the limits above. Leave empty if nobody needs that.">
          <input
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            value={o.ownerPassword ?? ''}
            onChange={(e) => set({ ownerPassword: e.target.value })}
          />
        </Field>
      )}
      <p className="fhint">Keep the password safe. Nobody can recover it, not even Paperloom.</p>
    </>
  );
}
export const protectWhy = (o: any) =>
  !o.password
    ? 'Choose a password.'
    : o.password !== o.again
      ? 'Type the same password twice.'
      : o.ownerPassword && o.ownerPassword === o.password
        ? 'The owner password must be different.'
        : null;

type Mt = {
  code: string;
  from: boolean;
  to: boolean;
  hasFrom: boolean;
  hasTo: boolean;
  sizeFrom: number;
  sizeTo: number;
};
export function TranslateOpts({ o, set }: OptProps) {
  const [l, setL] = useState<Mt[]>([]);
  useEffect(() => {
    call<Mt[]>('mt-languages')
      .then((x) => setL(x.sort((a, b) => mtName(a.code).localeCompare(mtName(b.code)))))
      .catch(() => {});
  }, []);
  const a = l.find((x) => x.code === o.from),
    b = l.find((x) => x.code === o.to);
  const need =
    (a && a.code !== 'en' && !a.hasFrom ? a.sizeFrom : 0) + (b && b.code !== 'en' && !b.hasTo ? b.sizeTo : 0);
  return (
    <>
      <Field label="From">
        <Select
          value={o.from}
          onChange={(from) => set({ from, ...(from === o.to ? { to: o.from } : {}) })}
          options={l.filter((x) => x.from).map((x) => ({ value: x.code, label: mtName(x.code) }))}
        />
      </Field>
      <Field label="To">
        <Select
          value={o.to}
          onChange={(to) => set({ to, ...(to === o.from ? { from: o.to } : {}) })}
          options={l.filter((x) => x.to).map((x) => ({ value: x.code, label: mtName(x.code) }))}
        />
      </Field>
      <p className="fhint">
        {need
          ? `The language pack is downloaded once (${bytes(need)}). After that it works offline.`
          : `Translated on this ${DEVICE}. Nothing is uploaded.`}
      </p>
      <p className="fhint">Machine translation can make mistakes. Have a person check anything important.</p>
    </>
  );
}
export const webDefaults = { size: 'a4', landscape: false, margin: 28, width: 1280, background: true };
export const WebOpts = ({ o, set }: OptProps) => (
  <>
    <Field label="Page size">
      <Select
        value={o.size}
        onChange={(size) => set({ size })}
        options={[
          { value: 'a4', label: 'A4' },
          { value: 'letter', label: 'US Letter' },
          { value: 'legal', label: 'US Legal' },
          { value: 'a3', label: 'A3' },
          { value: 'long', label: 'One long page' },
        ]}
      />
    </Field>
    {o.size !== 'long' && (
      <Group label="Orientation">
        <Segmented
          label="Orientation"
          value={o.landscape ? 'l' : 'p'}
          onChange={(v) => set({ landscape: v === 'l' })}
          options={[
            { value: 'p', label: 'Portrait' },
            { value: 'l', label: 'Landscape' },
          ]}
        />
      </Group>
    )}
    {o.size === 'long' && (
      <Group label="Screen width">
        <Segmented
          label="Screen width"
          value={o.width}
          onChange={(width) => set({ width })}
          options={[
            { value: 390, label: 'Phone' },
            { value: 820, label: 'Tablet' },
            { value: 1280, label: 'Desktop' },
          ]}
        />
      </Group>
    )}
    <Group label="Margin">
      <Segmented
        label="Margin"
        value={o.margin}
        onChange={(margin) => set({ margin })}
        options={[
          { value: 0, label: 'None' },
          { value: 28, label: 'Normal' },
          { value: 56, label: 'Wide' },
        ]}
      />
    </Group>
    <Toggle checked={o.background} onChange={(background) => set({ background })}>
      Keep background colors and pictures
    </Toggle>
  </>
);
export { numberDefaults, watermarkDefaults };
