import { DEVICE } from '../../shared/phone';
import { useEffect, useState } from 'react';
import { ArrowDownUp, Globe, Plus } from 'lucide-react';
import { numberHtml, watermarkHtml } from '../../shared/overlay';
import { engine, plural } from '../api';
import { Ink, PageStack } from '../ui/Stack';
import { Button, Field, Group, Note, Select, Toggle } from '../ui/kit';
import { Damaged, FileGrid, Frame, LockCard, type Ctx, type Item } from './core';
import {
  CompressOpts,
  ExcelOpts,
  ImageOutOpts,
  ImagePageOpts,
  NumberOpts,
  OcrOpts,
  PdfaOpts,
  ProtectOpts,
  protectWhy,
  ScanOpts,
  TranslateOpts,
  WatermarkOpts,
  WebOpts,
  type OptProps,
} from './options';

/** Grid of files plus a panel of options: enough for most tools. */
const simple = (
  Opts?: React.FC<OptProps>,
  why?: (c: Ctx) => string | null | false,
  rotate?: boolean,
  order?: boolean,
) =>
  function Simple({ c }: { c: Ctx }) {
    return (
      <Frame c={c} why={why?.(c)} side={Opts ? <Opts o={c.o} set={c.set} /> : null}>
        <FileGrid c={c} rotate={rotate} order={order} />
      </Frame>
    );
  };
export const Compress = simple(CompressOpts),
  Pdfa = simple(PdfaOpts),
  ToImage = simple(ImageOutOpts),
  Translate = simple(TranslateOpts, (c) => c.o.from === c.o.to && 'Choose two different languages.');
export const Repair = simple(() => (
  <p className="fhint">
    Paperloom rebuilds the file’s structure and saves every page it can read. Your original stays as it is.
  </p>
));
export const Office = simple(() => (
  <p className="fhint">
    Layout, fonts, pictures and page numbers are kept. If a document uses a font that is not on this computer,
    the closest match is used.
  </p>
));
export const ToWord = simple((p) => (
  <>
    <p className="fhint">
      Headings, lists, tables, columns and pictures become real Word content you can edit.
    </p>
    <ScanOpts {...p} />
  </>
));
export const ToPpt = simple((p) => (
  <>
    <p className="fhint">Each page becomes a slide with text boxes and pictures you can edit.</p>
    <ScanOpts {...p} />
  </>
));
export const ToExcel = simple((p) => (
  <>
    <ExcelOpts {...p} />
    <ScanOpts {...p} />
  </>
));
export const ToMarkdown = simple(({ o, set }) => (
  <>
    <Toggle
      checked={!!o.images}
      onChange={(images) => set({ images })}
      hint="Pictures go in a folder next to the text."
    >
      Save pictures too
    </Toggle>
    <ScanOpts o={o} set={set} />
  </>
));
export const Protect = simple(ProtectOpts, (c) => protectWhy(c.o));
export const Unlock = simple(
  () => (
    <p className="fhint">
      Type the password once and save a copy that opens without it. Paperloom can’t open a file whose password
      you don’t know.
    </p>
  ),
  (c) =>
    c.files.length > 0 &&
    c.files.every((f) => f.state === 'ok' && !f.encrypted) &&
    'This PDF has no password or restrictions.',
);

export function Ocr({ c }: { c: Ctx }) {
  const [scan, setScan] = useState<Record<string, number>>({});
  useEffect(() => {
    for (const f of c.files)
      if (f.state === 'ok' && scan[f.id] === undefined) {
        setScan((s) => ({ ...s, [f.id]: -1 }));
        engine<{ scanned: number[] }>('scannedPages', { path: f.work })
          .then((r) => setScan((s) => ({ ...s, [f.id]: r.scanned.length })))
          .catch(() => {});
      }
  }, [c.files]);
  const known = c.files.filter((f) => scan[f.id] >= 0),
    n = known.reduce((a, f) => a + scan[f.id], 0);
  return (
    <Frame
      c={c}
      side={
        <>
          {known.length > 0 && (
            <Note>
              {n ? `${plural(n, 'scanned page')} found.` : 'Every page already has selectable text.'}
            </Note>
          )}
          <OcrOpts o={c.o} set={c.set} />
          <p className="fhint">
            Pages keep their look. The text is added invisibly, so you can search and copy it.
          </p>
        </>
      }
    >
      <FileGrid c={c} />
    </Frame>
  );
}
export function Images({ c }: { c: Ctx }) {
  const o = c.o,
    many = c.files.length > 1;
  return (
    <Frame
      c={c}
      verb={many && !o.separate ? 'Create one PDF' : many ? `Create ${c.files.length} PDFs` : undefined}
      side={
        <>
          <ImagePageOpts o={o} set={c.set} />
          {many && (
            <Toggle checked={!o.separate} onChange={(v) => c.set({ separate: !v })}>
              Put all images in one PDF
            </Toggle>
          )}
          {!o.separate && (
            <Field label="File name">
              <input
                type="text"
                value={o.name ?? ''}
                placeholder={c.files[0]?.name.replace(/\.[^.]+$/, '')}
                onChange={(e) => c.set({ name: e.target.value })}
              />
            </Field>
          )}
          {many && (
            <Group label="Order">
              <Button
                icon={<ArrowDownUp size={15} />}
                onClick={() =>
                  c.setFiles((l) =>
                    [...l].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
                  )
                }
              >
                Sort by name
              </Button>
            </Group>
          )}
        </>
      }
    >
      <FileGrid c={c} order rotate />
    </Frame>
  );
}

export function Web({ c }: { c: Ctx }) {
  const o = c.o,
    url: string = o.url ?? '';
  const full = /^https?:\/\//i.test(url.trim()) ? url.trim() : url.trim() ? `https://${url.trim()}` : '';
  let ok = false;
  try {
    ok = !!full && /\.|localhost/.test(new URL(full).hostname);
  } catch {
    ok = false;
  }
  const files = c.files.length > 0;
  return (
    <Frame
      c={c}
      why={!files && !ok && 'Enter a web address or add an HTML file.'}
      build={() => ({ ...o, url: full })}
      side={<WebOpts o={o} set={c.set} />}
    >
      {files ? (
        <FileGrid c={c} />
      ) : (
        <div className="zone">
          <div className="zcard web">
            <Globe size={54} strokeWidth={1.4} />
            <h1>Save a web page as PDF</h1>
            <p>Paste its address. The page is opened on this {DEVICE} and saved as you would see it.</p>
            <input
              type="text"
              inputMode="url"
              aria-label="Web address"
              placeholder="example.com/article"
              value={url}
              spellCheck={false}
              autoFocus
              onChange={(e) => c.set({ url: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && ok) c.start({ ...o, url: full }, []);
              }}
            />
            <Button icon={<Plus size={16} />} onClick={c.pick}>
              Or choose HTML files
            </Button>
            <span className="zhint">Pages that need you to sign in will show their sign-in screen.</span>
          </div>
        </div>
      )}
    </Frame>
  );
}

/** Live preview on the real pages, using the same markup that is written to the file. */
function Preview({ c, html }: { c: Ctx; html: (i: number, w: number, h: number, n: number) => string }) {
  const [at, setAt] = useState(0);
  const ok = c.files.filter((f) => f.state === 'ok');
  const f: Item | undefined = ok[Math.min(at, ok.length - 1)];
  const locked = c.files.filter((x) => x.state === 'locked');
  if (locked.length)
    return (
      <div className="center">
        <LockCard
          f={locked[0]}
          unlock={c.unlock}
          onRemove={() => c.setFiles((l) => l.filter((x) => x.id !== locked[0].id))}
        />
      </div>
    );
  if (!f)
    return c.files.some((x) => x.state === 'loading') ? (
      <div className="center">
        <span className="spin" />
      </div>
    ) : c.files[0] ? (
      <Damaged f={c.files[0]} />
    ) : null;
  return (
    <PageStack
      key={f.id}
      path={f.work}
      sizes={f.sizes}
      layer={(p, z) => (
        <Ink
          w={f.sizes[p].w}
          h={f.sizes[p].h}
          z={z}
          html={html(p, f.sizes[p].w, f.sizes[p].h, f.pages)}
          className="under"
        />
      )}
      bar={
        <div className="ebar">
          {ok.length > 1 ? (
            <Select
              label="File"
              value={ok.indexOf(f)}
              onChange={(v) => setAt(+v)}
              options={ok.map((x, i) => ({ value: i, label: x.name }))}
            />
          ) : (
            <span className="ehint">{f.name}</span>
          )}
          <span className="grow" />
          {c.files.length > 1 && (
            <Button kind="ghost" onClick={() => c.setFiles((l) => l.filter((x) => x.id !== f.id))}>
              Remove this file
            </Button>
          )}
          <Button kind="ghost" icon={<Plus size={15} />} onClick={c.pick}>
            Add files
          </Button>
        </div>
      }
    />
  );
}
export const Numbers = ({ c }: { c: Ctx }) => (
  <Frame c={c} side={<NumberOpts o={c.o} set={c.set} />}>
    <Preview c={c} html={(i, _w, _h, n) => numberHtml(c.o, i, n)} />
  </Frame>
);
export const Watermark = ({ c }: { c: Ctx }) => (
  <Frame
    c={c}
    why={
      c.o.kind === 'text' ? !c.o.text?.trim() && 'Type the watermark text.' : !c.o.image && 'Choose an image.'
    }
    side={<WatermarkOpts o={c.o} set={c.set} />}
  >
    <Preview c={c} html={(i, w, h, n) => watermarkHtml(c.o, i, n, w, h)} />
  </Frame>
);
