import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  Copy,
  FilePlus2,
  Plus,
  RotateCw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { PHONE, TAP, hint } from '../../shared/phone';
import { formatPages, parsePages } from '../../shared/tools';
import { bytes, plural, uid } from '../api';
import { useCommand } from '../context';
import { usePdf, type Doc } from '../pdf';
import { Button, Choice, cx, Field, Group, IconButton, Num, Segmented, Select, Toggle } from '../ui/kit';
import { PageThumb } from '../ui/PageThumb';
import { FileGrid, Frame, Single, type Ctx, type Item } from './core';

/** Pages to tick, with shift for a run of pages. */
function PickGrid({
  f,
  chosen,
  onChange,
  mark,
}: {
  f: Item;
  chosen: Set<number>;
  onChange: (s: Set<number>) => void;
  mark: 'remove' | 'keep';
}) {
  const { doc } = usePdf(f.work);
  const last = useRef(0);
  const click = (i: number, shift: boolean) => {
    const n = new Set(chosen);
    const on = !n.has(i);
    if (shift)
      for (let k = Math.min(last.current, i); k <= Math.max(last.current, i); k++)
        on ? n.add(k) : n.delete(k);
    else on ? n.add(i) : n.delete(i);
    last.current = i;
    onChange(n);
  };
  return (
    <div className="pgrid">
      {f.sizes.map((s, i) => (
        <button
          type="button"
          key={i}
          className={cx('pcard', chosen.has(i) && (mark === 'remove' ? 'cut' : 'pick'))}
          aria-pressed={chosen.has(i)}
          aria-label={`Page ${i + 1}`}
          onClick={(e) => click(i, e.shiftKey)}
        >
          <PageThumb doc={doc} page={i} size={158} w={s.w} h={s.h} />
          <span className="pmark">
            {mark === 'remove' ? <Trash2 size={16} /> : <span className="tickbox" />}
          </span>
          <i>{i + 1}</i>
        </button>
      ))}
    </div>
  );
}
function PageField({
  f,
  chosen,
  onChange,
  label,
}: {
  f: Item;
  chosen: Set<number>;
  onChange: (s: Set<number>) => void;
  label: string;
}) {
  const shown = formatPages([...chosen]);
  const [t, setT] = useState(shown);
  const [err, setErr] = useState('');
  useEffect(() => {
    const p = parsePages(t, f.pages);
    if (p.error || formatPages(p.pages) !== shown) {
      setT(shown);
      setErr('');
    }
  }, [shown]);
  return (
    <Field label={label} error={err} hint="For example 1, 4-6, 12-">
      <input
        type="text"
        value={t}
        spellCheck={false}
        onChange={(e) => {
          setT(e.target.value);
          const p = parsePages(e.target.value, f.pages);
          setErr(p.error ?? '');
          if (!p.error) onChange(new Set(p.pages));
        }}
      />
    </Field>
  );
}
const Quick = ({ f, set }: { f: Item; set: (s: Set<number>) => void }) => (
  <div className="quick">
    <button type="button" onClick={() => set(new Set(f.sizes.map((_, i) => i).filter((i) => i % 2 === 0)))}>
      Odd
    </button>
    <button type="button" onClick={() => set(new Set(f.sizes.map((_, i) => i).filter((i) => i % 2 === 1)))}>
      Even
    </button>
    <button type="button" onClick={() => set(new Set(f.sizes.map((_, i) => i)))}>
      All
    </button>
    <button type="button" onClick={() => set(new Set())}>
      None
    </button>
  </div>
);

export function Remove({ c }: { c: Ctx }) {
  const f = c.files[0],
    pages: number[] = c.o.pages ?? [];
  const chosen = useMemo(() => new Set(pages), [pages]);
  const set = (s: Set<number>) => c.set({ pages: [...s].sort((a, b) => a - b) });
  return (
    <Frame
      c={c}
      why={
        !chosen.size
          ? `${TAP} the pages you want to remove.`
          : chosen.size >= (f?.pages ?? 0)
            ? 'At least one page has to stay.'
            : null
      }
      verb={chosen.size ? `Remove ${plural(chosen.size, 'page')}` : undefined}
      side={
        f?.state === 'ok' && (
          <>
            <PageField f={f} chosen={chosen} onChange={set} label="Pages to remove" />
            <Quick f={f} set={set} />
            <p className="stat">{plural(f.pages - chosen.size, 'page')} will stay.</p>
          </>
        )
      }
    >
      <Single c={c}>{(f) => <PickGrid f={f} chosen={chosen} onChange={set} mark="remove" />}</Single>
    </Frame>
  );
}
export function Extract({ c }: { c: Ctx }) {
  const f = c.files[0],
    pages: number[] = c.o.pages ?? [];
  const chosen = useMemo(() => new Set(pages), [pages]);
  const set = (s: Set<number>) => c.set({ pages: [...s].sort((a, b) => a - b) });
  return (
    <Frame
      c={c}
      why={!chosen.size && `${TAP} the pages you want to keep.`}
      verb={chosen.size ? `Extract ${plural(chosen.size, 'page')}` : undefined}
      side={
        f?.state === 'ok' && (
          <>
            <PageField f={f} chosen={chosen} onChange={set} label="Pages to extract" />
            <Quick f={f} set={set} />
            <Toggle checked={!!c.o.separate} onChange={(separate) => c.set({ separate })}>
              Save each page as its own file
            </Toggle>
          </>
        )
      }
    >
      <Single c={c}>{(f) => <PickGrid f={f} chosen={chosen} onChange={set} mark="keep" />}</Single>
    </Frame>
  );
}

export function Merge({ c }: { c: Ctx }) {
  const total = c.files.reduce((a, f) => a + f.pages, 0);
  const sort = (d: 1 | -1) =>
    c.setFiles((l) => [...l].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) * d));
  return (
    <Frame
      c={c}
      why={
        c.files.length < 2
          ? 'Add at least one more PDF.'
          : c.files.some((f) => f.state === 'damaged') && 'Remove the file that can’t be read.'
      }
      verb={c.files.length > 1 ? `Merge ${c.files.length} files` : undefined}
      side={
        <>
          <Group
            label="Order"
            hint={PHONE ? 'Use the arrows to arrange the files.' : 'Drag the files to arrange them.'}
          >
            <div className="two">
              <Button icon={<ArrowDownUp size={15} />} onClick={() => sort(1)}>
                A to Z
              </Button>
              <Button icon={<ArrowDownUp size={15} />} onClick={() => sort(-1)}>
                Z to A
              </Button>
            </div>
          </Group>
          <Field label="File name" hint="Leave empty to use the first file’s name.">
            <input
              type="text"
              value={c.o.name ?? ''}
              placeholder={c.files[0] ? `${c.files[0].name.replace(/\.pdf$/i, '')}-merged` : ''}
              onChange={(e) => c.set({ name: e.target.value })}
            />
          </Field>
          <Toggle
            checked={c.o.bookmarks !== false}
            onChange={(bookmarks) => c.set({ bookmarks })}
            hint="Each file becomes a chapter in the table of contents."
          >
            Add a bookmark for each file
          </Toggle>
          <p className="stat">
            {plural(total, 'page')}, {bytes(c.files.reduce((a, f) => a + f.size, 0))}
          </p>
        </>
      }
    >
      <FileGrid c={c} order rotate />
    </Frame>
  );
}
export function Rotate({ c }: { c: Ctx }) {
  const one = c.files.length === 1 && c.files[0].state === 'ok' ? c.files[0] : null;
  const turn = (d: number) => c.setFiles((l) => l.map((f) => ({ ...f, rotate: (f.rotate + d + 360) % 360 })));
  const pages: Record<number, number> = c.o.turns ?? {};
  const some = c.files.some((f) => f.rotate) || Object.values(pages).some((v) => v % 360);
  const { doc } = usePdf(one?.work);
  const run = () =>
    one && Object.values(pages).some((v) => v % 360)
      ? c.start({
          perPage: Object.fromEntries(one.sizes.map((_, i) => [i, ((pages[i] ?? 0) + one.rotate) % 360])),
        })
      : c.start({});
  return (
    <Frame
      c={c}
      onRun={run}
      why={!some && 'Turn at least one page or file.'}
      side={
        <>
          <Group label={one ? 'All pages' : 'All files'}>
            <div className="two">
              <Button
                icon={<RotateCw size={15} style={{ transform: 'scaleX(-1)' }} />}
                onClick={() => turn(-90)}
              >
                Left
              </Button>
              <Button icon={<RotateCw size={15} />} onClick={() => turn(90)}>
                Right
              </Button>
            </div>
          </Group>
          <p className="fhint">
            {one
              ? hint('Or click single pages to turn only those.')
              : 'Or use the button on each file to turn it on its own.'}
          </p>
          {some && (
            <Button
              kind="ghost"
              icon={<Undo2 size={15} />}
              onClick={() => {
                c.setFiles((l) => l.map((f) => ({ ...f, rotate: 0 })));
                c.set({ turns: {} });
              }}
            >
              Reset
            </Button>
          )}
          {one && (
            <Button icon={<Plus size={15} />} onClick={c.pick}>
              Add more files
            </Button>
          )}
        </>
      }
    >
      {one ? (
        <div className="pgrid">
          {one.sizes.map((s, i) => (
            <button
              type="button"
              key={i}
              className="pcard"
              aria-label={`Rotate page ${i + 1}`}
              onClick={() => c.set({ turns: { ...pages, [i]: ((pages[i] ?? 0) + 90) % 360 } })}
            >
              <PageThumb
                doc={doc}
                page={i}
                size={158}
                w={s.w}
                h={s.h}
                rotate={(pages[i] ?? 0) + one.rotate}
              />
              <span className="pmark">
                <RotateCw size={15} />
              </span>
              <i>{i + 1}</i>
            </button>
          ))}
        </div>
      ) : (
        <FileGrid c={c} rotate />
      )}
    </Frame>
  );
}

export function Split({ c }: { c: Ctx }) {
  const f = c.files[0],
    o = c.o,
    mode = o.mode ?? 'ranges';
  const rows: { id: string; text: string }[] = o.ranges ?? [
    { id: 'a', text: f?.pages > 1 ? `1-${Math.ceil(f.pages / 2)}` : '1' },
  ];
  useEffect(() => {
    if (f?.state === 'ok' && !o.ranges) {
      const h = Math.ceil(f.pages / 2);
      c.set({
        ranges:
          f.pages > 1
            ? [
                { id: uid(), text: `1-${h}` },
                { id: uid(), text: h + 1 === f.pages ? `${f.pages}` : `${h + 1}-${f.pages}` },
              ]
            : [{ id: uid(), text: '1' }],
      });
    }
  }, [f?.state]);
  const parsed = rows.map((r) => parsePages(r.text, f?.pages ?? 1));
  const err = parsed.find((p) => p.error)?.error;
  const groups = useMemo((): number[][] => {
    if (!f || f.state !== 'ok') return [];
    if (mode === 'every') {
      const k = Math.max(1, o.every || 1);
      return Array.from({ length: Math.ceil(f.pages / k) }, (_, i) =>
        Array.from({ length: Math.min(k, f.pages - i * k) }, (_, j) => i * k + j),
      );
    }
    if (mode === 'ranges') return parsed.map((p) => p.pages).filter((p) => p.length);
    if (mode === 'bookmarks') {
      const t = [...new Set((f.outline ?? []).map((x: any) => x.page).filter((p: number) => p >= 0))].sort(
        (a, b) => a - b,
      ) as number[];
      if (t.length < 2) return [];
      if (t[0] > 0) t.unshift(0);
      return t.map((a, i) => Array.from({ length: (t[i + 1] ?? f.pages) - a }, (_, j) => a + j));
    }
    return [];
  }, [f, mode, o.every, JSON.stringify(rows)]);
  const { doc } = usePdf(f?.work);
  const why =
    mode === 'ranges'
      ? (err ?? (!groups.length && 'Type at least one range.'))
      : mode === 'bookmarks' && !groups.length
        ? 'This PDF has no chapters to split by.'
        : mode === 'every' && f?.pages === 1
          ? 'This PDF has only one page.'
          : null;
  return (
    <Frame
      c={c}
      why={f?.state === 'ok' && why}
      build={() => ({
        mode,
        every: o.every || 1,
        limitMB: o.limitMB || 5,
        mergeRanges: !!o.mergeRanges,
        ranges: groups,
      })}
      verb={
        mode !== 'size' && groups.length > 1 && !(mode === 'ranges' && o.mergeRanges)
          ? `Split into ${groups.length} files`
          : undefined
      }
      side={
        f?.state === 'ok' && (
          <>
            <Choice
              label="How to split"
              value={mode}
              onChange={(m) => c.set({ mode: m })}
              options={[
                { value: 'ranges', title: 'By page ranges' },
                { value: 'every', title: 'Every few pages' },
                { value: 'size', title: 'By file size' },
                { value: 'bookmarks', title: 'By chapters' },
              ]}
            />
            {mode === 'ranges' && (
              <Group label="Ranges" hint={err ? undefined : 'Each range becomes one file.'}>
                {rows.map((r, i) => (
                  <div className="rrow" key={r.id}>
                    <span>{i + 1}</span>
                    <input
                      type="text"
                      aria-label={`Range ${i + 1}`}
                      aria-invalid={!!parsed[i].error}
                      value={r.text}
                      onChange={(e) =>
                        c.set({
                          ranges: rows.map((x) => (x.id === r.id ? { ...x, text: e.target.value } : x)),
                        })
                      }
                    />
                    {rows.length > 1 && (
                      <IconButton
                        label={`Remove range ${i + 1}`}
                        onClick={() => c.set({ ranges: rows.filter((x) => x.id !== r.id) })}
                      >
                        <X size={15} />
                      </IconButton>
                    )}
                  </div>
                ))}
                <Button
                  icon={<Plus size={15} />}
                  onClick={() => {
                    const last = Math.max(0, ...parsed.flatMap((p) => p.pages)) + 1;
                    c.set({
                      ranges: [
                        ...rows,
                        { id: uid(), text: last < f.pages ? `${last + 1}-${f.pages}` : `${f.pages}` },
                      ],
                    });
                  }}
                >
                  Add range
                </Button>
                {rows.length > 1 && (
                  <Toggle checked={!!o.mergeRanges} onChange={(mergeRanges) => c.set({ mergeRanges })}>
                    Put all ranges in one file
                  </Toggle>
                )}
              </Group>
            )}
            {mode === 'every' && (
              <Field label="Pages in each file">
                <Num
                  value={o.every || 1}
                  min={1}
                  max={f.pages}
                  onChange={(every) => c.set({ every })}
                  unit={o.every > 1 ? 'pages' : 'page'}
                />
              </Field>
            )}
            {mode === 'size' && (
              <Field label="Largest size of each file" hint={`This file is ${bytes(f.size)}.`}>
                <Num
                  value={o.limitMB || 5}
                  min={0.1}
                  max={2000}
                  step={1}
                  onChange={(limitMB) => c.set({ limitMB })}
                  unit="MB"
                />
              </Field>
            )}
            {mode === 'bookmarks' && groups.length > 0 && (
              <p className="stat">{plural(groups.length, 'chapter')} found.</p>
            )}
          </>
        )
      }
    >
      <Single c={c}>
        {(f) =>
          mode === 'size' || !groups.length ? (
            <div className="pgrid">
              {f.sizes.map((s, i) => (
                <div key={i} className="pcard still">
                  <PageThumb doc={doc} page={i} size={158} w={s.w} h={s.h} />
                  <i>{i + 1}</i>
                </div>
              ))}
            </div>
          ) : (
            <div className="groups">
              {groups.slice(0, 300).map((g, i) => (
                <div className="pgroup" key={i}>
                  <h2>
                    {mode === 'ranges' && o.mergeRanges ? `Part ${i + 1}` : `File ${i + 1}`}
                    <small>{plural(g.length, 'page')}</small>
                  </h2>
                  <div>
                    {(g.length > 6 ? [...g.slice(0, 3), -1, g[g.length - 1]] : g).map((p, k) =>
                      p < 0 ? (
                        <span className="gap" key={k}>
                          {g.length - 4} more
                        </span>
                      ) : (
                        <div className="pcard still" key={k}>
                          <PageThumb doc={doc} page={p} size={112} w={f.sizes[p].w} h={f.sizes[p].h} />
                          <i>{p + 1}</i>
                        </div>
                      ),
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        }
      </Single>
    </Frame>
  );
}

type Slot = { id: string; file: string; page: number; rotate: number; blank?: { w: number; h: number } };
/** One pdf.js document per source file, for grids that mix files. */
function Page({ f, s, size }: { f?: Item; s: Slot; size: number }) {
  const { doc } = usePdf(s.blank ? undefined : f?.work);
  const g = s.blank ?? f?.sizes[s.page];
  if (s.blank) {
    const k = size / Math.max(s.blank.w, s.blank.h);
    return <div className="pthumb blank" style={{ width: s.blank.w * k, height: s.blank.h * k }} />;
  }
  return <PageThumb doc={doc as Doc | null} page={s.page} size={size} w={g?.w} h={g?.h} rotate={s.rotate} />;
}
export function Organize({ c }: { c: Ctx }) {
  const [hist, setHist] = useState<{ list: Slot[]; at: number; all: Slot[][] }>({
    list: [],
    at: -1,
    all: [],
  });
  const slots = hist.list;
  const seen = useRef(new Set<string>());
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<string[]>([]);
  const [at, setAt] = useState<{ id: string; after: boolean } | null>(null);
  const [size, setSize] = useState(158);
  const last = useRef('');
  const put = (list: Slot[]) =>
    setHist((h) => {
      const all = [...h.all.slice(0, h.at + 1), list].slice(-80);
      return { list, at: all.length - 1, all };
    });
  const step = (d: number) =>
    setHist((h) => {
      const i = h.at + d;
      return h.all[i] ? { ...h, at: i, list: h.all[i] } : h;
    });
  useEffect(() => {
    const fresh = c.files.filter((f) => f.state === 'ok' && !seen.current.has(f.id));
    if (!fresh.length) return;
    fresh.forEach((f) => seen.current.add(f.id));
    put([
      ...slots,
      ...fresh.flatMap((f) => f.sizes.map((_, i): Slot => ({ id: uid(), file: f.id, page: i, rotate: 0 }))),
    ]);
  }, [c.files]);
  const picked = () => slots.filter((s) => sel.has(s.id)).map((s) => s.id);
  const act = (ids: string[], fn: (s: Slot) => Slot | null) =>
    put(slots.flatMap((s) => (ids.includes(s.id) ? (fn(s) ? [fn(s)!] : []) : [s])));
  const target = (id: string) => (sel.has(id) ? picked() : [id]);
  const remove = (ids: string[]) => {
    act(ids, () => null);
    setSel(new Set());
  };
  const rotate = (ids: string[]) => act(ids, (s) => ({ ...s, rotate: (s.rotate + 90) % 360 }));
  const copy = (ids: string[]) => {
    const i = slots.reduce((a, s, k) => (ids.includes(s.id) ? k : a), -1);
    put([
      ...slots.slice(0, i + 1),
      ...slots.filter((s) => ids.includes(s.id)).map((s) => ({ ...s, id: uid() })),
      ...slots.slice(i + 1),
    ]);
  };
  const blank = () => {
    const ids = picked();
    const i = ids.length ? slots.findIndex((s) => s.id === ids[ids.length - 1]) : slots.length - 1;
    const near = slots[i] ?? slots[0];
    const f = c.files.find((x) => x.id === near?.file);
    const g = near?.blank ?? f?.sizes[near?.page ?? 0] ?? { w: 595.28, h: 841.89 };
    put([
      ...slots.slice(0, i + 1),
      { id: uid(), file: '', page: 0, rotate: 0, blank: { w: g.w, h: g.h } },
      ...slots.slice(i + 1),
    ]);
  };
  const drop = () => {
    if (!at || !drag.length) return;
    const rest = slots.filter((s) => !drag.includes(s.id));
    if (drag.includes(at.id)) return;
    const i = rest.findIndex((s) => s.id === at.id) + (at.after ? 1 : 0);
    put([...rest.slice(0, i), ...slots.filter((s) => drag.includes(s.id)), ...rest.slice(i)]);
  };
  const nudge = (id: string, d: number) => {
    const ids = target(id);
    const rest = slots.filter((s) => !ids.includes(s.id));
    const first = slots.findIndex((s) => ids.includes(s.id));
    const before = slots.slice(0, first).filter((s) => !ids.includes(s.id)).length;
    const i = Math.max(0, Math.min(rest.length, before + d));
    put([...rest.slice(0, i), ...slots.filter((s) => ids.includes(s.id)), ...rest.slice(i)]);
  };
  useCommand(c.active, (k) => {
    if (k === 'undo') {
      if (hist.at > 0) step(-1);
      return true;
    }
    if (k === 'redo') {
      step(1);
      return true;
    }
  });
  const many = c.files.length > 1,
    ok = c.files.filter((f) => f.state === 'ok');
  const base = ok.flatMap((f) => f.sizes.map((_, i) => `${f.id}:${i}:0`)).join();
  const changed = many || slots.map((s) => `${s.file}:${s.page}:${s.rotate}`).join() !== base;
  const n = sel.size;
  const build = () => {
    const used = ok.filter((f) => slots.some((s) => s.file === f.id));
    return {
      opt: {
        slots: slots.map((s) =>
          s.blank
            ? { blank: s.blank, rotate: s.rotate }
            : { src: used.findIndex((f) => f.id === s.file), page: s.page, rotate: s.rotate },
        ),
      },
      used,
    };
  };
  return (
    <Frame
      c={c}
      why={
        !slots.length
          ? ok.length
            ? 'Keep at least one page.'
            : null
          : !changed &&
            (PHONE
              ? 'Tap a page to move, turn or remove it.'
              : 'Drag pages to a new place, turn or remove them.')
      }
      onRun={() => {
        const b = build();
        c.start(b.opt, b.used.length ? b.used : ok.slice(0, 1));
      }}
      side={
        <>
          <Group
            label={n ? `${plural(n, 'page')} selected` : 'Pages'}
            hint={
              n
                ? undefined
                : PHONE
                  ? 'Tap pages to select them.'
                  : 'Drag to reorder. Click to select, Shift for a range.'
            }
          >
            <div className="two">
              {PHONE && (
                <>
                  <Button icon={<ArrowLeft size={15} />} disabled={!n} onClick={() => nudge(picked()[0], -1)}>
                    Earlier
                  </Button>
                  <Button icon={<ArrowRight size={15} />} disabled={!n} onClick={() => nudge(picked()[0], 1)}>
                    Later
                  </Button>
                </>
              )}
              <Button icon={<RotateCw size={15} />} disabled={!n} onClick={() => rotate(picked())}>
                Rotate
              </Button>
              <Button icon={<Copy size={15} />} disabled={!n} onClick={() => copy(picked())}>
                Duplicate
              </Button>
              <Button icon={<Trash2 size={15} />} disabled={!n} onClick={() => remove(picked())}>
                Remove
              </Button>
              <Button icon={<FilePlus2 size={15} />} disabled={!slots.length} onClick={blank}>
                Add blank
              </Button>
            </div>
          </Group>
          <Group label="Add">
            <Button icon={<Plus size={15} />} onClick={c.pick}>
              Pages from another PDF
            </Button>
          </Group>
          <Group label="Arrange">
            <div className="two">
              <Button onClick={() => put([...slots].reverse())}>Reverse</Button>
              <Button disabled={hist.at <= 0} icon={<Undo2 size={15} />} onClick={() => step(-1)}>
                Undo
              </Button>
            </div>
          </Group>
          <Group label="Page size on screen">
            <Segmented
              label="Page size on screen"
              value={size}
              onChange={setSize}
              options={[
                { value: 112, label: 'Small' },
                { value: 158, label: 'Medium' },
                { value: 260, label: 'Large' },
              ]}
            />
          </Group>
          <p className="stat">{plural(slots.length, 'page')}</p>
        </>
      }
    >
      {c.files.some((f) => f.state === 'locked') && (
        <FileGrid c={{ ...c, files: c.files.filter((f) => f.state === 'locked') }} />
      )}
      {!slots.length && c.files.every((f) => f.state !== 'ok') ? (
        <Single c={c}>{() => null}</Single>
      ) : (
        <div className="pgrid">
          {slots.map((s, i) => {
            const fi = c.files.findIndex((f) => f.id === s.file);
            return (
              <div
                key={s.id}
                className={cx(
                  'pcard movable',
                  sel.has(s.id) && 'pick',
                  drag.includes(s.id) && 'drag',
                  at?.id === s.id && !drag.includes(s.id) && (at.after ? 'after' : 'before'),
                )}
                draggable={!PHONE}
                tabIndex={0}
                role="button"
                aria-pressed={sel.has(s.id)}
                aria-label={`Position ${i + 1}, ${s.blank ? 'blank page' : `page ${s.page + 1}`}`}
                onClick={(e) => {
                  const nx = new Set(e.shiftKey || e.ctrlKey || e.metaKey || sel.size ? sel : []);
                  if (e.shiftKey && last.current) {
                    const a = slots.findIndex((x) => x.id === last.current);
                    for (let k = Math.min(a, i); k <= Math.max(a, i); k++) nx.add(slots[k].id);
                  } else nx.has(s.id) ? nx.delete(s.id) : nx.add(s.id);
                  last.current = s.id;
                  setSel(nx);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Delete') remove(target(s.id));
                  else if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    (e.currentTarget as HTMLElement).click();
                  } else if (e.altKey && e.key === 'ArrowLeft') {
                    e.preventDefault();
                    nudge(s.id, -1);
                  } else if (e.altKey && e.key === 'ArrowRight') {
                    e.preventDefault();
                    nudge(s.id, 1);
                  }
                }}
                onDragStart={(e) => {
                  setDrag(target(s.id));
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/x-paperloom', s.id);
                }}
                onDragEnd={() => {
                  setDrag([]);
                  setAt(null);
                }}
                onDragOver={(e) => {
                  if (!drag.length) return;
                  e.preventDefault();
                  const r = e.currentTarget.getBoundingClientRect();
                  setAt({ id: s.id, after: e.clientX > r.left + r.width / 2 });
                }}
                onDrop={(e) => {
                  if (drag.length) {
                    e.preventDefault();
                    drop();
                    setDrag([]);
                    setAt(null);
                  }
                }}
              >
                <Page f={c.files[fi]} s={s} size={size} />
                {many && fi >= 0 && (
                  <span className={`pfile f${fi % 6}`} title={c.files[fi].name}>
                    {String.fromCharCode(65 + (fi % 26))}
                  </span>
                )}
                <i>{i + 1}</i>
                <span className="pacts">
                  <IconButton
                    label="Rotate"
                    onClick={(e) => {
                      e.stopPropagation();
                      rotate([s.id]);
                    }}
                  >
                    <RotateCw size={14} />
                  </IconButton>
                  <IconButton
                    label="Remove"
                    onClick={(e) => {
                      e.stopPropagation();
                      remove([s.id]);
                    }}
                  >
                    <X size={14} />
                  </IconButton>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </Frame>
  );
}
export { Select };
