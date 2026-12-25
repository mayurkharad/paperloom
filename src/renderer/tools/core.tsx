import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  FileX2,
  FolderOpen,
  Plus,
  RotateCcw,
  Share2,
  SquareArrowOutUpRight,
  X,
} from 'lucide-react';
import { baseName, extOf, TOOLS, type Tool, type ToolId } from '../../shared/tools';
import { PHONE } from '../../shared/phone';
import { AppError, bytes, call, engine, on, uid, type Info, type OutFile, type Result } from '../api';
import { useApp } from '../context';
import { ToolIcon } from '../ui/icons';
import { Button, cx, IconButton, Note, toast } from '../ui/kit';
import { FileThumb } from '../ui/PageThumb';

export type Item = {
  id: string;
  path: string;
  work: string;
  name: string;
  size: number;
  rotate: number;
  state: 'loading' | 'ok' | 'locked' | 'damaged';
  password?: string;
  wrong?: boolean;
  pages: number;
  sizes: Info['sizes'];
  outline?: any[];
  encrypted?: boolean;
};

/** The list of files a tool works on, including passwords and basic facts about each. */
export function useFiles(accept: string[], multi: boolean, initial: string[] = []) {
  const [files, setFiles] = useState<Item[]>([]);
  const ref = useRef(files);
  ref.current = files;
  const patch = (id: string, p: Partial<Item>) =>
    setFiles((l) => l.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const look = useCallback(async (f: Item, password?: string) => {
    if (extOf(f.path) !== 'pdf') {
      const [s] = await call<{ size: number }[]>('stat', [f.path]);
      patch(f.id, s.size < 0 ? { state: 'damaged' } : { state: 'ok', size: s.size });
      return;
    }
    try {
      const i = await engine<Info>('info', { path: f.path, password });
      if (i.needsPassword) return patch(f.id, { state: 'locked', size: i.size, wrong: !!password });
      if (i.damaged) return patch(f.id, { state: 'damaged', size: i.size });
      const work = i.encrypted ? await call<string>('prepare', f.path, password) : f.path;
      patch(f.id, {
        state: 'ok',
        size: i.size,
        pages: i.pages,
        sizes: i.sizes,
        outline: i.outline,
        password,
        wrong: false,
        work,
        encrypted: i.encrypted,
      });
    } catch {
      patch(f.id, { state: 'damaged' });
    }
  }, []);
  const add = useCallback(
    (paths: string[]) => {
      const good = paths.filter((p) => accept.includes(extOf(p)));
      if (good.length < paths.length)
        toast(
          good.length
            ? 'Some files were skipped because this tool can’t use them.'
            : `This tool works with ${list(accept)} files.`,
          true,
        );
      if (!good.length) return;
      const use = multi ? good : good.slice(0, 1);
      if (!multi && good.length > 1)
        toast('This tool works on one file at a time, so only the first was added.');
      const items = use.map((p): Item => ({
        id: uid(),
        path: p,
        work: p,
        name: baseName(p),
        size: 0,
        rotate: 0,
        state: 'loading',
        pages: 0,
        sizes: [],
      }));
      setFiles((l) => (multi ? [...l, ...items] : items));
      items.forEach((f) => look(f));
    },
    [accept, multi],
  );
  useEffect(() => {
    if (initial.length) add(initial);
  }, []);
  const unlock = useCallback((id: string, password: string) => {
    const f = ref.current.find((x) => x.id === id);
    if (f) return look(f, password);
  }, []);
  return { files, setFiles, add, patch, unlock };
}
const list = (a: string[]) => {
  const u = a.slice(0, 5).map((x) => x.toUpperCase());
  return u.length === 1 ? u[0] : `${u.slice(0, -1).join(', ')} or ${u[u.length - 1]}`;
};

export type Run = {
  phase: 'idle' | 'busy' | 'done';
  value: number;
  label: string;
  result: Result | null;
  error: string;
};
export function useRun() {
  const [run, set] = useState<Run>({ phase: 'idle', value: 0, label: '', result: null, error: '' });
  const id = useRef('');
  useEffect(
    () =>
      on('progress', (i: string, p: { value: number; label: string }) => {
        if (i === id.current)
          set((r) =>
            r.phase === 'busy' ? { ...r, value: Math.max(r.value, p.value), label: p.label || r.label } : r,
          );
      }),
    [],
  );
  const start = useCallback(
    async (
      tool: string,
      files: { path: string; password?: string; rotate?: number }[],
      options: any,
    ): Promise<Result | null> => {
      const me = (id.current = uid());
      set({ phase: 'busy', value: 0, label: '', result: null, error: '' });
      try {
        const result = await call<Result>(
          'run',
          me,
          tool,
          files.map((f) => ({ path: f.path, password: f.password, rotate: f.rotate })),
          options,
        );
        if (id.current !== me) return null;
        if (!result.outputs.length && result.errors.length) {
          set({
            phase: 'idle',
            value: 0,
            label: '',
            result: null,
            error: result.errors
              .map((e) => (files.length > 1 && e.name ? `${e.name}: ${e.message}` : e.message))
              .join('\n'),
          });
          return null;
        }
        set({ phase: 'done', value: 1, label: '', result, error: '' });
        return result;
      } catch (e: any) {
        if (id.current === me)
          set({
            phase: 'idle',
            value: 0,
            label: '',
            result: null,
            error: e instanceof AppError && e.code === 'cancelled' ? '' : e.message,
          });
        return null;
      }
    },
    [],
  );
  const cancel = useCallback(() => {
    call('cancel', id.current);
    id.current = '';
    set({ phase: 'idle', value: 0, label: '', result: null, error: '' });
  }, []);
  const reset = useCallback(() => set({ phase: 'idle', value: 0, label: '', result: null, error: '' }), []);
  return { run, start, cancel, reset, clearError: () => set((r) => ({ ...r, error: '' })) };
}

export type Ctx = {
  tool: Tool;
  active: boolean;
  files: Item[];
  setFiles: React.Dispatch<React.SetStateAction<Item[]>>;
  add: (p: string[]) => void;
  unlock: (id: string, p: string) => void;
  pick: () => void;
  o: any;
  set: (p: any) => void;
  start: (options: any, files?: Item[]) => Promise<Result | null>;
  error: string;
};

/** Options and the main button on the left, the document on the right. Every tool uses this frame. */
export function Frame({
  c,
  children,
  side,
  why,
  build,
  verb,
  onRun,
  foot,
  folded,
}: {
  c: Ctx;
  children: ReactNode;
  side: ReactNode;
  why?: string | null | false;
  build?: () => any;
  verb?: string;
  onRun?: () => void;
  foot?: ReactNode;
  /** Start with the options folded away on a phone, for tools that draw on the page. */
  folded?: boolean;
}) {
  const bad = c.files.find((f) => f.state === 'locked')
    ? 'Enter the password first.'
    : c.files.some((f) => f.state === 'loading')
      ? 'Reading the file…'
      : c.files.length && c.files.every((f) => f.state === 'damaged') && c.tool.id !== 'repair'
        ? 'This file is damaged. Try the Repair tool.'
        : null;
  const reason = (c.tool.id === 'repair' ? null : bad) || why || null;
  // on a phone the options sit below the document and can be folded away
  const [open, setOpen] = useState(!folded);
  return (
    <div className={cx('frame', PHONE && !open && 'shut')}>
      <aside className="panel" aria-label="Options">
        {PHONE && !!side && (
          <button type="button" className="phandle" aria-expanded={open} onClick={() => setOpen(!open)}>
            Options
            <ChevronDown size={18} />
          </button>
        )}
        <header className="phead">
          <ToolIcon id={c.tool.id} size={38} />
          <div>
            <h1>{c.tool.name}</h1>
            <p>{c.tool.blurb}</p>
          </div>
        </header>
        <div className="pbody">{side}</div>
        <footer className="pfoot">
          {c.error && <Note kind="bad">{c.error}</Note>}
          {foot}
          <Button
            kind="primary"
            className="go"
            disabled={!!reason}
            onClick={() => (onRun ? onRun() : c.start(build ? build() : c.o))}
          >
            {verb ?? c.tool.verb}
          </Button>
          <p className="why" aria-live="polite">
            {reason ?? ''}
          </p>
        </footer>
      </aside>
      <div className="work">{children}</div>
    </div>
  );
}

/** Where a tool starts: a tray to put files in, and the documents you used last within reach. */
export function DropZone({ tool, pick, add }: { tool: Tool; pick: () => void; add: (p: string[]) => void }) {
  const app = useApp(),
    pdf = tool.accept.includes('pdf');
  const what = pdf
    ? tool.multi
      ? 'PDF files'
      : 'a PDF'
    : tool.id === 'word-to-pdf'
      ? 'Word files'
      : tool.id === 'ppt-to-pdf'
        ? 'PowerPoint files'
        : tool.id === 'excel-to-pdf'
          ? 'Excel files'
          : tool.id === 'html-to-pdf'
            ? 'HTML files'
            : 'images';
  const [last, setLast] = useState<string[]>([]);
  useEffect(() => {
    const l = pdf ? app.settings.recents.map((r) => r.path).filter((p) => extOf(p) === 'pdf') : [];
    call<boolean[]>('exists', l)
      .then((ok) => setLast(l.filter((_, i) => ok[i]).slice(0, 6)))
      .catch(() => {});
  }, []);
  return (
    <div className="start">
      <div>
        <header>
          <ToolIcon id={tool.id} size={52} />
          <div>
            <h1>{tool.name}</h1>
            <p>{tool.blurb}</p>
          </div>
        </header>
        <button type="button" className="tray" onClick={pick}>
          <span className="btn primary big">
            <FolderOpen size={20} />
            Select {what}
          </span>
          {!PHONE && <small>or drop {tool.multi || !pdf ? 'them' : 'it'} here</small>}
        </button>
        {last.length > 0 && (
          <section>
            <h2>Recent files</h2>
            <div className="lately">
              {last.map((p) => (
                <button type="button" key={p} title={p} onClick={() => add([p])}>
                  <span>
                    <FileThumb path={p} size={104} />
                  </span>
                  <b>{baseName(p)}</b>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export function LockCard({
  f,
  unlock,
  onRemove,
}: {
  f: Item;
  unlock: (id: string, p: string) => void;
  onRemove?: () => void;
}) {
  const [p, set] = useState('');
  return (
    <form
      className="lockcard"
      onSubmit={(e) => {
        e.preventDefault();
        if (p) unlock(f.id, p);
      }}
    >
      <ToolIcon id="protect" size={44} />
      <b title={f.name}>{f.name}</b>
      <span>This file needs a password.</span>
      <input
        type="password"
        aria-label={`Password for ${f.name}`}
        placeholder="Password"
        value={p}
        onChange={(e) => set(e.target.value)}
      />
      {f.wrong && (
        <span className="ferr" role="alert">
          That password is not right.
        </span>
      )}
      <div>
        <Button kind="primary" type="submit" disabled={!p}>
          Unlock
        </Button>
        {onRemove && <Button onClick={onRemove}>Remove</Button>}
      </div>
    </form>
  );
}
/** Ready-made waiting, locked and damaged views for tools that show one document. */
export function Single({ c, children }: { c: Ctx; children: (f: Item) => ReactNode }) {
  const f = c.files[0];
  if (!f || f.state === 'loading')
    return (
      <div className="center">
        <span className="spin" />
      </div>
    );
  if (f.state === 'locked')
    return (
      <div className="center">
        <LockCard f={f} unlock={c.unlock} />
      </div>
    );
  if (f.state === 'damaged') return <Damaged f={f} />;
  return <>{children(f)}</>;
}
export function Damaged({ f }: { f: Item }) {
  const app = useApp();
  return (
    <div className="center">
      <div className="pwform">
        <FileX2 size={44} />
        <h2>This file can’t be read</h2>
        <p>“{f.name}” seems to be damaged.</p>
        <Button kind="primary" onClick={() => app.openTool('repair', [f.path])}>
          Try to repair it
        </Button>
      </div>
    </div>
  );
}

/** Cards for several files: drag to reorder, rotate, remove, unlock. */
export function FileGrid({ c, order, rotate }: { c: Ctx; order?: boolean; rotate?: boolean }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null);
  const move = (id: string, to: string, after: boolean) =>
    c.setFiles((l) => {
      if (id === to) return l;
      const me = l.find((f) => f.id === id)!;
      const rest = l.filter((f) => f.id !== id);
      const i = rest.findIndex((f) => f.id === to) + (after ? 1 : 0);
      return [...rest.slice(0, i), me, ...rest.slice(i)];
    });
  const shift = (i: number, d: number) =>
    c.setFiles((l) => {
      const j = i + d;
      if (j < 0 || j >= l.length) return l;
      const n = [...l];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  return (
    <div className="fgrid" role="list">
      {c.files.map((f, i) => (
        <div
          key={f.id}
          role="listitem"
          tabIndex={0}
          aria-label={`${f.name}${order ? `, position ${i + 1} of ${c.files.length}` : ''}`}
          className={cx(
            'fcard',
            drag === f.id && 'drag',
            over?.id === f.id && drag !== f.id && (over.after ? 'after' : 'before'),
            order && 'movable',
          )}
          draggable={order && !PHONE}
          onDragStart={(e) => {
            setDrag(f.id);
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/x-paperloom', f.id);
          }}
          onDragEnd={() => {
            setDrag(null);
            setOver(null);
          }}
          onDragOver={(e) => {
            if (!drag) return;
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            setOver({ id: f.id, after: e.clientX > r.left + r.width / 2 });
          }}
          onDrop={(e) => {
            if (drag) {
              e.preventDefault();
              move(drag, f.id, over?.after ?? false);
              setDrag(null);
              setOver(null);
            }
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (order && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
              e.preventDefault();
              shift(i, e.key === 'ArrowLeft' ? -1 : 1);
            }
            if (e.key === 'Delete') c.setFiles((l) => l.filter((x) => x.id !== f.id));
          }}
        >
          {f.state === 'locked' ? (
            <LockCard
              f={f}
              unlock={c.unlock}
              onRemove={() => c.setFiles((l) => l.filter((x) => x.id !== f.id))}
            />
          ) : (
            <>
              <div className="fview">
                <FileThumb
                  path={f.work}
                  size={PHONE ? 60 : 168}
                  rotate={f.rotate}
                  locked={f.state === 'damaged' && extOf(f.path) !== 'pdf'}
                />
              </div>
              <b title={f.path}>{f.name}</b>
              <small>
                {f.state === 'loading'
                  ? 'Reading…'
                  : f.state === 'damaged'
                    ? c.tool.id === 'repair'
                      ? 'Damaged'
                      : 'Can’t be read'
                    : `${f.pages ? `${f.pages} ${f.pages === 1 ? 'page' : 'pages'}, ` : ''}${bytes(f.size)}`}
              </small>
              <div className="fact">
                {PHONE && order && c.files.length > 1 && (
                  <>
                    <IconButton label={`Move ${f.name} up`} disabled={!i} onClick={() => shift(i, -1)}>
                      <ArrowUp size={18} />
                    </IconButton>
                    <IconButton
                      label={`Move ${f.name} down`}
                      disabled={i === c.files.length - 1}
                      onClick={() => shift(i, 1)}
                    >
                      <ArrowDown size={18} />
                    </IconButton>
                  </>
                )}
                {rotate && (
                  <IconButton
                    label="Rotate"
                    onClick={() =>
                      c.setFiles((l) =>
                        l.map((x) => (x.id === f.id ? { ...x, rotate: (x.rotate + 90) % 360 } : x)),
                      )
                    }
                  >
                    <RotateCcw size={15} style={{ transform: 'scaleX(-1)' }} />
                  </IconButton>
                )}
                <IconButton
                  label={`Remove ${f.name}`}
                  onClick={() => c.setFiles((l) => l.filter((x) => x.id !== f.id))}
                >
                  <X size={15} />
                </IconButton>
              </div>
              {order && <span className="ford">{i + 1}</span>}
            </>
          )}
        </div>
      ))}
      {c.tool.multi && (
        <button type="button" className="fadd" onClick={c.pick}>
          <Plus size={22} />
          <span>Add files</span>
        </button>
      )}
    </div>
  );
}

const NEXT: Partial<Record<ToolId, ToolId[]>> = {
  merge: ['compress', 'numbers', 'protect'],
  'image-to-pdf': ['ocr', 'compress', 'merge'],
  scan: ['ocr', 'compress', 'pdf-to-word'],
  ocr: ['pdf-to-word', 'summarize', 'translate'],
  edit: ['sign', 'compress', 'protect'],
  sign: ['protect', 'compress', 'merge'],
  redact: ['protect', 'compress', 'merge'],
};
export function Done({
  tool,
  result,
  again,
  back,
}: {
  tool: Tool | null;
  result: Result;
  again: () => void;
  back: () => void;
}) {
  const app = useApp();
  const pdfs = result.outputs.filter((o) => /\.pdf$/i.test(o.path));
  const files = result.outputs.filter((o) => !o.folder);
  const one = result.outputs[0];
  const same = result.outputs.every(
    (o) => o.path.replace(/[\\/][^\\/]+$/, '') === one?.path.replace(/[\\/][^\\/]+$/, ''),
  );
  const where = one?.path.replace(/[\\/][^\\/]+$/, '') ?? '';
  const open = (o: OutFile) =>
    /\.pdf$/i.test(o.path)
      ? app.openDocs([o.path])
      : call('open-external', o.path).catch((e) => toast(e.message, true));
  const next = (NEXT[(tool?.id ?? 'merge') as ToolId] ?? ['compress', 'edit', 'merge', 'protect'])
    .filter((t) => t !== tool?.id)
    .slice(0, 4) as ToolId[];
  return (
    <div className="done">
      <div className="dcard">
        <span className="dtick">
          <Check size={30} strokeWidth={2.6} />
        </span>
        <h1>{files.length > 1 ? `${files.length} files are ready` : 'Your file is ready'}</h1>
        {same && (
          <p className="dwhere">
            {PHONE ? (
              `Saved in ${one.place}`
            ) : (
              <>
                Saved in{' '}
                <button type="button" className="link" title={where} onClick={() => call('reveal', one.path)}>
                  {where.split(/[\\/]/).pop() || where}
                </button>
              </>
            )}
          </p>
        )}
        <ul className="outs">
          {files.map((o) => (
            <li key={o.path}>
              <button type="button" className="outmain" onClick={() => open(o)} title={o.path}>
                <span className="rthumb">
                  <FileThumb path={o.path} size={52} locked={tool?.id === 'protect'} />
                </span>
                <span>
                  <b>{o.name}</b>
                  <small>{[bytes(o.size), o.note].filter(Boolean).join(' · ')}</small>
                </span>
              </button>
              {!PHONE && (
                <IconButton label={`Open ${o.name}`} onClick={() => open(o)}>
                  <SquareArrowOutUpRight size={16} />
                </IconButton>
              )}
              <IconButton
                label={PHONE ? `Share ${o.name}` : `Show ${o.name} in folder`}
                onClick={() => call('reveal', o.path).catch((e) => toast(e.message, true))}
              >
                {PHONE ? <Share2 size={18} /> : <FolderOpen size={16} />}
              </IconButton>
            </li>
          ))}
        </ul>
        {result.errors.map((e, i) => (
          <Note key={i} kind="bad">
            {e.name ? `${e.name}: ` : ''}
            {e.message}
          </Note>
        ))}
        <div className="dacts">
          {pdfs.length > 1 ? (
            <Button kind="primary" onClick={() => app.openDocs(pdfs.slice(0, 12).map((p) => p.path))}>
              Open {pdfs.length > 12 ? 'the first 12' : 'all'}
            </Button>
          ) : (
            one && (
              <Button kind="primary" onClick={() => open(one)}>
                Open
              </Button>
            )
          )}
          {PHONE && files.length > 0 && (
            <Button
              icon={<Share2 size={17} />}
              onClick={() =>
                call(
                  'share',
                  files.map((f) => f.path),
                ).catch((e) => toast(e.message, true))
              }
            >
              Share
            </Button>
          )}
          <Button icon={<ArrowLeft size={16} />} onClick={back}>
            Change options
          </Button>
          <Button onClick={again}>Start over</Button>
        </div>
        {pdfs.length > 0 && tool?.id !== 'protect' && (
          <div className="dnext">
            <h2>Continue with</h2>
            <div>
              {next.map((t) => (
                <button
                  type="button"
                  key={t}
                  onClick={() =>
                    app.openTool(
                      t,
                      pdfs.map((p) => p.path),
                    )
                  }
                >
                  <ToolIcon id={t} size={28} />
                  {TOOLS.find((x) => x.id === t)!.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
export function Busy({ run, cancel, title }: { run: Run; cancel: () => void; title: string }) {
  const known = run.value > 0.02;
  return (
    <div className="busy" role="status">
      <div>
        <h2>{title}</h2>
        <div
          className={cx('bar', !known && 'wait')}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={known ? Math.round(run.value * 100) : undefined}
        >
          <i style={{ width: known ? `${Math.max(3, run.value * 100)}%` : undefined }} />
        </div>
        <p>
          <span>{run.label || 'Getting ready'}</span>
          {known && <span>{Math.round(run.value * 100)}%</span>}
        </p>
        <Button onClick={cancel}>Cancel</Button>
      </div>
    </div>
  );
}
