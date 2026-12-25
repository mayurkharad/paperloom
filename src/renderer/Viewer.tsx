import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Info as InfoIcon,
  List,
  Maximize,
  Minus,
  Moon,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Plus,
  Printer,
  RotateCw,
  Save,
  Search,
  Share2,
  Signature,
  Square,
  X,
  LayoutGrid,
  ShieldCheck,
  FolderOpen,
} from 'lucide-react';
import 'pdfjs-dist/web/pdf_viewer.css';
import { CATEGORIES, TOOLS } from '../shared/tools';
import { AppError, bytes, call, engine, type Info } from './api';
import { useApp, useCommand } from './context';
import { PHONE } from '../shared/phone';
import { usePinch } from './ui/pinch';
import { acquire, pdfjs, type Doc } from './pdf';
import { ToolIcon } from './ui/icons';
import { Button, cx, Dialog, IconButton, Item, Menu, Note, toast } from './ui/kit';
import { PageThumb } from './ui/PageThumb';

let lib: Promise<any> | null = null;
const loadViewer = () => (lib ??= import('pdfjs-dist/web/pdf_viewer.mjs'));

export function PasswordForm({
  error,
  onSubmit,
  name,
}: {
  error?: string;
  onSubmit: (p: string) => void;
  name: string;
}) {
  const [p, set] = useState('');
  return (
    <form
      className="pwform"
      onSubmit={(e) => {
        e.preventDefault();
        if (p) onSubmit(p);
      }}
    >
      <ToolIcon id="protect" size={56} />
      <h2>This PDF is locked</h2>
      <p>Enter the password for “{name}”.</p>
      <input
        type="password"
        aria-label="Password"
        autoFocus
        value={p}
        onChange={(e) => set(e.target.value)}
      />
      {error && (
        <span className="ferr" role="alert">
          {error}
        </span>
      )}
      <Button kind="primary" type="submit" disabled={!p}>
        Unlock
      </Button>
    </form>
  );
}

type Find = { open: boolean; q: string; at: number; total: number; none: boolean };
export function Viewer({
  path,
  stamp,
  active,
  goto,
}: {
  path: string;
  stamp: number;
  active: boolean;
  goto?: { page: number };
}) {
  const app = useApp();
  const box = useRef<HTMLDivElement>(null),
    inner = useRef<HTMLDivElement>(null),
    findBox = useRef<HTMLInputElement>(null);
  const v = useRef<any>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [err, setErr] = useState<AppError | null>(null);
  const [password, setPassword] = useState('');
  const [page, setPage] = useState(1);
  const [pageText, setPageText] = useState('1');
  const [zoom, setZoom] = useState({ scale: 1, name: 'page-width' });
  const [side, setSide] = useState<'pages' | 'outline' | null>(null);
  const [outline, setOutline] = useState<any[] | null>(null);
  const [night, setNight] = useState(false);
  const [spread, setSpread] = useState(false);
  const [turn, setTurn] = useState(0);
  const [find, setFind] = useState<Find>({ open: false, q: '', at: 0, total: 0, none: false });
  const [props, setProps] = useState<{ info: Info; seals: any[] } | null>(null);
  const [printing, setPrinting] = useState(false);
  const name = path.split(/[\\/]/).pop()!;
  /** Until someone zooms, pages fill the width but never grow past a comfortable reading size. */
  const easy = useRef(true);
  const comfy = (w: any) => {
    const wide =
      (box.current!.clientWidth - 40) /
      (Math.max(
        ...Array.from({ length: Math.min(50, w.pagesCount) }, (_, i) =>
          w.getPageView(i)?.viewport?.rawDims
            ? w.getPageView(i).viewport.width / w.getPageView(i).viewport.scale
            : 1,
        ),
      ) *
        (w.spreadMode ? 2 : 1));
    w.currentScale = Math.min(1.6, wide / (96 / 72));
  };
  const start = useRef(goto?.page ?? app.settings.recents.find((r) => r.path === path)?.page ?? 1);
  useEffect(() => {
    if (goto) {
      start.current = goto.page;
      go(goto.page);
    }
  }, [goto]);

  // a tab loads when it is first looked at, so opening twenty files at once stays quick
  const [seen, setSeen] = useState(active);
  useEffect(() => {
    if (active) setSeen(true);
  }, [active]);
  useEffect(() => {
    if (!seen) return;
    let live = true;
    setErr(null);
    setDoc(null);
    const a = acquire(path, password, stamp);
    let detach = () => {};
    Promise.all([a.doc, loadViewer()])
      .then(([d, V]) => {
        if (!live) return;
        const bus = new V.EventBus();
        const link = new V.PDFLinkService({
          eventBus: bus,
          externalLinkTarget: V.LinkTarget.BLANK,
          externalLinkRel: 'noopener noreferrer',
        });
        const finder = new V.PDFFindController({ eventBus: bus, linkService: link });
        inner.current!.replaceChildren();
        const viewer = new V.PDFViewer({
          container: box.current,
          viewer: inner.current,
          eventBus: bus,
          linkService: link,
          findController: finder,
          annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
          imageResourcesPath: '/pdfjs/images/',
          maxCanvasPixels: 3.4e7,
          enableAutoLinking: true,
        });
        link.setViewer(viewer);
        let first = true;
        bus.on('pagesinit', () => {
          comfy(viewer);
          if (first && start.current > 1 && start.current <= d.numPages)
            viewer.currentPageNumber = start.current;
          first = false;
        });
        let timer = 0;
        bus.on('pagechanging', (e: any) => {
          setPage(e.pageNumber);
          setPageText(String(e.pageNumber));
          start.current = e.pageNumber;
          clearTimeout(timer);
          timer = window.setTimeout(() => call('recent', path, e.pageNumber).catch(() => {}), 1200);
        });
        // pdf.js reads a field's text back from its drawing, which garbles scripts with joined letters. Show the stored answer instead.
        bus.on('annotationlayerrendered', async (e: any) => {
          try {
            for (const a of await (await d.getPage(e.pageNumber)).getAnnotations()) {
              if (
                a.fieldType !== 'Tx' ||
                typeof a.fieldValue !== 'string' ||
                !/[^\x00-\u024f\u2000-\u20cf]/.test(a.fieldValue)
              )
                continue;
              const i = inner.current?.querySelector<HTMLInputElement>(
                `[data-annotation-id="${a.id}"] input, [data-annotation-id="${a.id}"] textarea`,
              );
              if (i && document.activeElement !== i) i.value = a.fieldValue;
            }
          } catch {
            /* the page went away */
          }
        });
        bus.on('scalechanging', (e: any) => setZoom({ scale: e.scale, name: e.presetValue ?? '' }));
        bus.on('updatefindmatchescount', (e: any) =>
          setFind((f) => ({ ...f, at: e.matchesCount.current, total: e.matchesCount.total, none: false })),
        );
        bus.on('updatefindcontrolstate', (e: any) =>
          setFind((f) => ({
            ...f,
            at: e.matchesCount.current,
            total: e.matchesCount.total,
            none: e.state === V.FindState.NOT_FOUND,
          })),
        );
        viewer.setDocument(d);
        link.setDocument(d, null);
        v.current = { viewer, bus, link };
        const size = new ResizeObserver(() => {
          if (!box.current?.offsetParent) return;
          if (easy.current) comfy(viewer);
          else if (viewer.currentScaleValue === 'page-fit') viewer.currentScaleValue = 'page-fit';
          viewer.update();
        });
        size.observe(box.current!);
        detach = () => {
          size.disconnect();
          clearTimeout(timer);
          viewer.setDocument(null);
          link.setDocument(null);
          viewer.cleanup();
          v.current = null;
        };
        setDoc(d);
        setOutline(null);
        d.getOutline()
          .then((o) => live && setOutline(o ?? []))
          .catch(() => live && setOutline([]));
        call('recent', path, start.current)
          .then((recents) => app.setSettings({ ...app.settings, recents }))
          .catch(() => {});
      })
      .catch(
        (e) =>
          live && setErr(e instanceof AppError ? e : new AppError('damaged', 'This file cannot be shown.')),
      );
    return () => {
      live = false;
      detach();
      a.release();
    };
  }, [path, password, stamp, seen]);
  useEffect(() => {
    if (active)
      requestAnimationFrame(() => {
        v.current?.viewer.update();
        if (!find.open) box.current?.focus({ preventScroll: true });
      });
  }, [active, doc]);

  const zoomBy = (f: number) => {
    const w = v.current?.viewer;
    easy.current = false;
    if (w) w.currentScale = Math.min(6, Math.max(0.15, Math.round(w.currentScale * f * 100) / 100));
  };
  const fit = (n: string) => {
    easy.current = n === 'page-width';
    if (v.current) v.current.viewer.currentScaleValue = n;
  };
  const go = (n: number) => {
    if (v.current && n >= 1 && n <= (doc?.numPages ?? 0)) v.current.viewer.currentPageNumber = n;
  };
  const search = (q: string, type = '', back = false) =>
    v.current?.bus.dispatch('find', {
      source: window,
      type,
      query: q,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: back,
      matchDiacritics: false,
    });
  const closeFind = () => {
    setFind((f) => ({ ...f, open: false }));
    search('');
    v.current?.bus.dispatch('findbarclose', { source: window });
    box.current?.focus();
  };
  const openFind = () => {
    const s = String(getSelection() ?? '').trim();
    setFind((f) => ({ ...f, open: true, q: s && s.length < 80 && !s.includes('\n') ? s : f.q }));
    setFindAt((n) => n + 1);
  };
  const [findAt, setFindAt] = useState(0);
  useEffect(() => {
    const b = findBox.current;
    if (!findAt || !b) return;
    b.focus();
    b.select();
    if (b.value) search(b.value);
  }, [findAt]);
  const saveCopy = async () => {
    try {
      let src = path;
      // include anything typed into form fields
      if (doc && doc.annotationStorage.size) src = await call('temp-file', name, await doc.saveDocument());
      const to = await call<string | null>(
        'save-as',
        src,
        src === path ? undefined : path.replace(/\.pdf$/i, '-filled.pdf'),
      );
      if (to) toast('Saved.');
    } catch (e: any) {
      toast(e.message, true);
    }
  };
  const print = async () => {
    if (printing) return;
    setPrinting(true);
    toast('Preparing to print…');
    try {
      await call('print', path, password);
    } catch (e: any) {
      toast(e.message, true);
    }
    setPrinting(false);
  };
  const showProps = async () => {
    try {
      const [info, seals] = await Promise.all([
        engine<Info>('info', { path, password }),
        engine<any[]>('verify', { path }).catch(() => []),
      ]);
      setProps({ info, seals });
    } catch (e: any) {
      toast(e.message, true);
    }
  };
  useCommand(active, (c) => {
    if (c === 'back') {
      if (find.open) closeFind();
      else if (side) setSide(null);
      else return false;
      return true;
    }
    const w = v.current?.viewer;
    if (c === 'find') openFind();
    else if (c === 'print') print();
    else if (c === 'save') saveCopy();
    else if (c === 'zoom-in') zoomBy(1.15);
    else if (c === 'zoom-out') zoomBy(1 / 1.15);
    else if (c === 'fit') fit('page-width');
    else return false;
    return !!w;
  });
  usePinch(box, (scaleFactor, x, y) => {
    easy.current = false;
    const w = v.current?.viewer;
    // redraws only after the fingers rest, so pages follow them smoothly
    if (w && w.currentScale * scaleFactor > 0.15 && w.currentScale * scaleFactor < 6)
      w.updateScale({ drawingDelay: 300, scaleFactor, origin: [x, y] });
  });
  const wheel = useRef(zoomBy);
  wheel.current = zoomBy;
  useEffect(() => {
    const el = box.current!;
    const f = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        wheel.current(Math.exp(-Math.sign(e.deltaY) * Math.min(0.18, Math.abs(e.deltaY) / 300)));
      }
    };
    el.addEventListener('wheel', f, { passive: false });
    return () => el.removeEventListener('wheel', f);
  }, []);

  const total = doc?.numPages ?? 0;
  const actions = (
    <>
      <Button kind="ghost" icon={<Pencil size={16} />} onClick={() => app.openTool('edit', [path])}>
        Edit
      </Button>
      <Button kind="ghost" icon={<Signature size={17} />} onClick={() => app.openTool('sign', [path])}>
        Sign
      </Button>
      <Menu
        label="All tools for this PDF"
        align="right"
        button={
          <>
            <LayoutGrid size={16} />
            Tools
            <ChevronDown size={13} />
          </>
        }
      >
        {(close) => (
          <div className="toolmenu">
            {CATEGORIES.map((c) => {
              const l = TOOLS.filter((t) => t.cat === c.id && t.accept.includes('pdf'));
              return l.length ? (
                <div key={c.id}>
                  <h3>{c.name}</h3>
                  {l.map((t) => (
                    <Item
                      key={t.id}
                      icon={<ToolIcon id={t.id} size={26} />}
                      onClick={() => {
                        close();
                        app.openTool(t.id, [path]);
                      }}
                    >
                      {t.name}
                    </Item>
                  ))}
                </div>
              ) : null;
            })}
          </div>
        )}
      </Menu>
    </>
  );
  return (
    <div className="viewer">
      <div className="vbar" role="toolbar" aria-label="Document">
        <IconButton label="Pages and contents" active={!!side} onClick={() => setSide(side ? null : 'pages')}>
          <PanelLeft size={18} />
        </IconButton>
        {!PHONE && (
          <>
            <span className="vsep" />
            <IconButton label="Previous page" disabled={page <= 1} onClick={() => go(page - 1)}>
              <ChevronUp size={18} />
            </IconButton>
            <IconButton label="Next page" disabled={page >= total} onClick={() => go(page + 1)}>
              <ChevronDown size={18} />
            </IconButton>
          </>
        )}
        <span className="pagebox">
          <input
            aria-label="Page number"
            value={pageText}
            onChange={(e) => setPageText(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={() => setPageText(String(page))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const n = parseInt(pageText);
                if (n >= 1 && n <= total) {
                  go(n);
                  box.current?.focus();
                } else setPageText(String(page));
              }
            }}
          />{' '}
          of {total || '–'}
        </span>
        {!PHONE && (
          <>
            <span className="vsep" />
            <IconButton label="Zoom out" onClick={() => zoomBy(1 / 1.15)}>
              <Minus size={17} />
            </IconButton>
            <Menu
              label="Zoom"
              button={
                <>
                  <span className="zoomtext">{Math.round(zoom.scale * 100)}%</span>
                  <ChevronDown size={13} />
                </>
              }
            >
              {(close) => (
                <>
                  <Item
                    onClick={() => {
                      fit('page-width');
                      close();
                    }}
                    note={app.platform === 'darwin' ? '⌘0' : 'Ctrl+0'}
                  >
                    Fit width
                  </Item>
                  <Item
                    onClick={() => {
                      fit('page-fit');
                      close();
                    }}
                  >
                    Whole page
                  </Item>
                  <Item
                    onClick={() => {
                      fit('page-actual');
                      close();
                    }}
                  >
                    Actual size
                  </Item>
                  <hr />
                  {[0.5, 0.75, 1, 1.25, 1.5, 2, 4].map((z) => (
                    <Item
                      key={z}
                      onClick={() => {
                        easy.current = false;
                        if (v.current) v.current.viewer.currentScale = z;
                        close();
                      }}
                    >
                      {z * 100}%
                    </Item>
                  ))}
                </>
              )}
            </Menu>
            <IconButton label="Zoom in" onClick={() => zoomBy(1.15)}>
              <Plus size={17} />
            </IconButton>
            <span className="vsep" />
          </>
        )}
        <IconButton
          label="Find in document"
          active={find.open}
          onClick={() => (find.open ? closeFind() : openFind())}
        >
          <Search size={17} />
        </IconButton>
        <span className="grow" />
        {!PHONE && (
          <>
            {actions}
            <span className="vsep" />
          </>
        )}
        <IconButton label="Print" disabled={printing || !doc} onClick={print}>
          <Printer size={17} />
        </IconButton>
        <IconButton label="Save a copy" disabled={!doc} onClick={saveCopy}>
          <Save size={17} />
        </IconButton>
        <Menu label="More" align="right" button={<MoreHorizontal size={18} />}>
          {(close) => (
            <>
              <Item
                icon={<RotateCw size={16} />}
                onClick={() => {
                  const r = (turn + 90) % 360;
                  setTurn(r);
                  if (v.current) v.current.viewer.pagesRotation = r;
                  close();
                }}
              >
                Rotate view
              </Item>
              <Item
                icon={spread ? <Square size={16} /> : <BookOpen size={16} />}
                onClick={() => {
                  if (v.current) v.current.viewer.spreadMode = spread ? 0 : 1;
                  setSpread(!spread);
                  fit('page-width');
                  close();
                }}
              >
                {spread ? 'One page at a time' : 'Two pages side by side'}
              </Item>
              <Item
                icon={<Moon size={16} />}
                onClick={() => {
                  setNight(!night);
                  close();
                }}
              >
                {night ? 'Normal page colors' : 'Dark pages'}
              </Item>
              <Item
                icon={<Maximize size={16} />}
                note={PHONE || app.platform === 'darwin' ? undefined : 'F11'}
                onClick={() => {
                  call('fullscreen', true);
                  close();
                }}
              >
                Full screen
              </Item>
              <hr />
              <Item
                icon={PHONE ? <Share2 size={16} /> : <FolderOpen size={16} />}
                onClick={() => {
                  call('reveal', path);
                  close();
                }}
              >
                {PHONE ? 'Share' : 'Show in folder'}
              </Item>
              <Item
                icon={<InfoIcon size={16} />}
                onClick={() => {
                  showProps();
                  close();
                }}
              >
                Document properties
              </Item>
            </>
          )}
        </Menu>
      </div>
      {find.open && (
        <div className="findbar" role="search">
          <input
            ref={findBox}
            value={find.q}
            placeholder="Find in document"
            aria-label="Find in document"
            onChange={(e) => {
              setFind({ ...find, q: e.target.value });
              search(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') search(find.q, 'again', e.shiftKey);
              if (e.key === 'Escape') closeFind();
            }}
          />
          <output className={cx(find.none && find.q && 'none')}>
            {!find.q ? '' : find.none ? 'Not found' : find.total ? `${find.at} of ${find.total}` : ''}
          </output>
          <IconButton label="Previous match" onClick={() => search(find.q, 'again', true)}>
            <ChevronUp size={16} />
          </IconButton>
          <IconButton label="Next match" onClick={() => search(find.q, 'again')}>
            <ChevronDown size={16} />
          </IconButton>
          <IconButton label="Close search" onClick={closeFind}>
            <X size={16} />
          </IconButton>
        </div>
      )}
      <div className="vmain">
        {side && (
          <aside className="vside">
            <div className="sidetabs">
              <button type="button" className={side === 'pages' ? 'on' : ''} onClick={() => setSide('pages')}>
                <LayoutGrid size={15} />
                Pages
              </button>
              <button
                type="button"
                className={side === 'outline' ? 'on' : ''}
                onClick={() => setSide('outline')}
              >
                <List size={15} />
                Contents
              </button>
            </div>
            {side === 'pages' ? (
              <Thumbs doc={doc} page={page} go={go} />
            ) : (
              <div className="outline">
                {outline?.length ? (
                  <Outline items={outline} go={(d) => v.current?.link.goToDestination(d)} />
                ) : (
                  <p className="empty pad">{outline ? 'This PDF has no table of contents.' : ''}</p>
                )}
              </div>
            )}
          </aside>
        )}
        <div className="vstage">
          <div className={cx('pdfbox', night && 'night')} ref={box} tabIndex={0}>
            <div className="pdfViewer" ref={inner} />
          </div>
          {err && (
            <div className="cover">
              {err.code === 'password' ? (
                <PasswordForm
                  key={password}
                  name={name}
                  error={password ? err.message : undefined}
                  onSubmit={setPassword}
                />
              ) : (
                <div className="pwform">
                  <ToolIcon id="repair" size={56} />
                  <h2>Can’t show this PDF</h2>
                  <p>{err.message}</p>
                  {err.code === 'damaged' && !/moved/.test(err.message) && (
                    <Button kind="primary" onClick={() => app.openTool('repair', [path])}>
                      Try to repair it
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {PHONE && doc && <div className="vdock">{actions}</div>}
      {props && (
        <Dialog title="Document properties" onClose={() => setProps(null)}>
          <dl className="props">
            {(
              [
                ['File', name],
                ['Folder', PHONE ? '' : path.slice(0, path.length - name.length - 1)],
                ['Size', bytes(props.info.size)],
                ['Pages', props.info.pages],
                [
                  'Page size',
                  props.info.sizes[0]
                    ? `${((props.info.sizes[0].w / 72) * 25.4).toFixed(0)} × ${((props.info.sizes[0].h / 72) * 25.4).toFixed(0)} mm`
                    : '',
                ],
                ['Title', props.info.meta.title],
                ['Author', props.info.meta.author],
                ['Subject', props.info.meta.subject],
                ['Made with', props.info.meta.creator || props.info.meta.producer],
                ['Format', props.info.meta.format],
                ['Protection', props.info.encrypted ? props.info.meta.encryption || 'Encrypted' : 'None'],
              ] as [string, any][]
            )
              .filter((r) => r[1])
              .map(([k, t]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{t}</dd>
                </div>
              ))}
          </dl>
          {props.seals.map((s, i) => (
            <Note key={i} kind={s.intact ? 'good' : 'bad'}>
              <ShieldCheck size={16} />{' '}
              {!s.intact
                ? `The seal by ${s.name} is broken. The sealed part was changed after signing.`
                : `Sealed by ${s.name}${s.date ? ` on ${new Date(s.date).toLocaleDateString()}` : ''}. ${s.coversAll ? 'Nothing has changed since.' : 'Something was added to the file later.'}`}
            </Note>
          ))}
        </Dialog>
      )}
    </div>
  );
}

function Thumbs({ doc, page, go }: { doc: Doc | null; page: number; go: (n: number) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }, [page, doc]);
  return (
    <div className="thumbs" ref={list}>
      {doc &&
        Array.from({ length: doc.numPages }, (_, i) => (
          <button
            type="button"
            key={i}
            className={page === i + 1 ? 'on' : ''}
            onClick={() => go(i + 1)}
            aria-label={`Page ${i + 1}`}
            aria-current={page === i + 1 || undefined}
          >
            <PageThumb doc={doc} page={i} size={150} />
            <span>{i + 1}</span>
          </button>
        ))}
    </div>
  );
}
function Outline({ items, go }: { items: any[]; go: (d: any) => void }) {
  return (
    <ul>
      {items.map((o, i) => (
        <li key={i}>
          {o.items?.length ? (
            <details open={items.length < 12}>
              <summary>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    go(o.dest);
                  }}
                >
                  {o.title}
                </button>
              </summary>
              <Outline items={o.items} go={go} />
            </details>
          ) : (
            <button type="button" onClick={() => go(o.dest)}>
              {o.title}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
