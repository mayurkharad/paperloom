import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, ChevronDown, ChevronUp, FilePlus2 } from 'lucide-react';
import { AppError, call, plural, uid, type Result } from '../api';
import { drawPage, usePdf } from '../pdf';
import { Button, cx, Group, IconButton, Note, Segmented } from '../ui/kit';
import { PageStack, type StackApi } from '../ui/Stack';
import { Damaged, Frame, LockCard, type Ctx, type Item } from './core';

type Part = { page: number; rects: number[][] }[];
type Change = {
  id: number;
  kind: 'added' | 'removed' | 'changed';
  before: string;
  after: string;
  a: Part;
  b: Part;
};

/** Both versions on one page: red is only in the old file, blue only in the new one. */
function Overlay({ a, b, page }: { a: Item; b: Item; page: number }) {
  const da = usePdf(a.work).doc,
    db = usePdf(b.work).doc;
  const cv = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(900);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(Math.max(300, Math.min(1100, e.contentRect.width - 60))));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    if (!da || !db) return;
    let live = true;
    (async () => {
      const mk = async (d: any, n: number) => {
        const c = document.createElement('canvas');
        if (page < n) await drawPage(d, page, c, w);
        return c;
      };
      const [ca, cb] = await Promise.all([mk(da, a.pages), mk(db, b.pages)]);
      if (!live || !cv.current) return;
      const W = Math.max(ca.width, cb.width) || 1,
        H = Math.max(ca.height, cb.height) || 1;
      const px = (c: HTMLCanvasElement) => {
        const t = document.createElement('canvas');
        t.width = W;
        t.height = H;
        const g = t.getContext('2d')!;
        g.fillStyle = '#fff';
        g.fillRect(0, 0, W, H);
        if (c.width) g.drawImage(c, 0, 0);
        return g.getImageData(0, 0, W, H);
      };
      const A = px(ca),
        B = px(cb),
        o = new ImageData(W, H);
      for (let i = 0; i < o.data.length; i += 4) {
        const x = (A.data[i] * 3 + A.data[i + 1] * 6 + A.data[i + 2]) / 10,
          y = (B.data[i] * 3 + B.data[i + 1] * 6 + B.data[i + 2]) / 10;
        o.data[i] = y;
        o.data[i + 1] = x * 0.55 + y * 0.45;
        o.data[i + 2] = x;
        o.data[i + 3] = 255;
        if (Math.abs(x - y) < 40) o.data[i] = o.data[i + 1] = o.data[i + 2] = 130 + Math.min(x, y) * 0.49;
      }
      cv.current.width = W;
      cv.current.height = H;
      cv.current.getContext('2d')!.putImageData(o, 0, 0);
    })();
    return () => {
      live = false;
    };
  }, [da, db, page, w]);
  return (
    <div className="ovl" ref={box}>
      <canvas ref={cv} style={{ width: w }} />
    </div>
  );
}
export function Compare({ c }: { c: Ctx }) {
  const two = c.files.slice(0, 2),
    ready = two.length === 2 && two.every((f) => f.state === 'ok');
  const [res, setRes] = useState<{ changes: Change[]; wordsA: number; wordsB: number } | null>(null);
  const [err, setErr] = useState('');
  const [mode, setMode] = useState<'side' | 'over'>('side');
  const [at, setAt] = useState(-1);
  const [page, setPage] = useState(0);
  const A = useRef<StackApi>(null),
    B = useRef<StackApi>(null);
  const key = ready ? two.map((f) => f.work).join('|') : '';
  useEffect(() => {
    setRes(null);
    setErr('');
    setAt(-1);
    if (!key) return;
    let live = true;
    const id = uid();
    call<Result>(
      'run',
      id,
      'compare',
      two.map((f) => ({ path: f.path, password: f.password })),
      { report: false },
    )
      .then((r) => {
        if (!live) return;
        if (r.errors.length) setErr(r.errors[0].message);
        else setRes(r.data);
      })
      .catch((e: AppError) => live && e.code !== 'cancelled' && setErr(e.message));
    return () => {
      live = false;
      call('cancel', id);
    };
  }, [key]);
  useEffect(() => {
    if (c.files.length > 2) c.setFiles((l) => l.slice(-2));
  }, [c.files.length]);
  const go = (i: number) => {
    const ch = res?.changes[i];
    if (!ch) return;
    setAt(i);
    const pa = ch.a[0] ?? null,
      pb = ch.b[0] ?? null;
    const p = pb?.page ?? pa?.page ?? 0;
    setPage(p);
    if (pa) A.current?.goto(pa.page, pa.rects[0][1]);
    else if (pb) A.current?.goto(Math.min(pb.page, two[0].pages - 1), pb.rects[0][1]);
    if (pb) B.current?.goto(pb.page, pb.rects[0][1]);
    else if (pa) B.current?.goto(Math.min(pa.page, two[1].pages - 1), pa.rects[0][1]);
  };
  const marks = (side: 'a' | 'b') => (p: number, z: number) => (
    <div className="layer">
      {res?.changes.flatMap((ch, i) =>
        ch[side]
          .filter((x) => x.page === p)
          .flatMap((x) =>
            x.rects.map((r, k) => (
              <button
                type="button"
                key={`${i}-${k}`}
                className={cx('chg', side === 'a' ? 'old' : 'new', at === i && 'on')}
                aria-label={`Change ${i + 1}`}
                style={{ left: r[0] * z, top: r[1] * z, width: (r[2] - r[0]) * z, height: (r[3] - r[1]) * z }}
                onClick={() => go(i)}
              />
            )),
          ),
      )}
    </div>
  );
  const n = res?.changes.length ?? 0,
    max = ready ? Math.max(two[0].pages, two[1].pages) : 1;
  const wait = two.find((f) => f.state === 'locked'),
    bad = two.find((f) => f.state === 'damaged');
  return (
    <Frame
      c={c}
      why={
        !ready
          ? 'Add the two versions to compare.'
          : !res
            ? err
              ? 'The text could not be compared.'
              : 'Comparing…'
            : !n && 'There is nothing to report.'
      }
      verb="Save comparison report"
      build={() => ({ report: true, changes: res?.changes })}
      side={
        ready && (
          <>
            <Segmented
              label="View"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'side', label: 'Side by side' },
                { value: 'over', label: 'Overlay' },
              ]}
            />
            {err && <Note kind="bad">{err}</Note>}
            {!res && !err && (
              <p className="tip">
                <span className="spin small" /> Comparing word by word…
              </p>
            )}
            {res &&
              (n ? (
                <Group label={plural(n, 'text change')}>
                  <div className="inline">
                    <IconButton label="Previous change" disabled={at <= 0} onClick={() => go(at - 1)}>
                      <ChevronUp size={17} />
                    </IconButton>
                    <IconButton label="Next change" disabled={at >= n - 1} onClick={() => go(at + 1)}>
                      <ChevronDown size={17} />
                    </IconButton>
                  </div>
                  <ul className="changes">
                    {res.changes.slice(0, 500).map((x, i) => (
                      <li key={x.id}>
                        <button type="button" className={at === i ? 'on' : ''} onClick={() => go(i)}>
                          <small>
                            {x.kind === 'added' ? 'Added' : x.kind === 'removed' ? 'Removed' : 'Changed'},
                            page {(x.b[0] ?? x.a[0]).page + 1}
                          </small>
                          {x.before && <del>{x.before.slice(0, 160)}</del>}
                          {x.after && <ins>{x.after.slice(0, 160)}</ins>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </Group>
              ) : (
                <Note kind="good">
                  The text is the same in both files. Use Overlay to check pictures and layout.
                </Note>
              ))}
            <Button icon={<ArrowLeftRight size={15} />} onClick={() => c.setFiles((l) => [l[1], l[0]])}>
              Swap old and new
            </Button>
          </>
        )
      }
    >
      {wait ? (
        <div className="center">
          <LockCard f={wait} unlock={c.unlock} />
        </div>
      ) : bad ? (
        <Damaged f={bad} />
      ) : !ready ? (
        <div className="pairs">
          {[0, 1].map((i) =>
            two[i] ? (
              <div className="pairslot full" key={i}>
                <h2>{i ? 'New version' : 'Old version'}</h2>
                <b>{two[i].name}</b>
              </div>
            ) : (
              <button type="button" key={i} className="pairslot" onClick={c.pick}>
                <h2>{i ? 'New version' : 'Old version'}</h2>
                <FilePlus2 size={26} />
                <span>Choose a PDF</span>
              </button>
            ),
          )}
        </div>
      ) : mode === 'side' ? (
        <div className="sideby">
          {(
            [
              [two[0], 'a', A, 'Old'],
              [two[1], 'b', B, 'New'],
            ] as const
          ).map(([f, s, r, t]) => (
            <PageStack
              key={f.id}
              ref={r}
              path={f.work}
              sizes={f.sizes}
              layer={marks(s)}
              bar={
                <div className="ebar">
                  <b className={`ver ${s}`}>{t}</b>
                  <span className="ehint">{f.name}</span>
                </div>
              }
            />
          ))}
        </div>
      ) : (
        <div className="overwrap">
          <div className="ebar">
            <IconButton label="Previous page" disabled={!page} onClick={() => setPage(page - 1)}>
              <ChevronUp size={17} />
            </IconButton>
            <IconButton label="Next page" disabled={page >= max - 1} onClick={() => setPage(page + 1)}>
              <ChevronDown size={17} />
            </IconButton>
            <span className="ehint">
              Page {page + 1} of {max}
            </span>
            <span className="grow" />
            <span className="key old">Only in old</span>
            <span className="key new">Only in new</span>
          </div>
          <Overlay a={two[0]} b={two[1]} page={page} />
        </div>
      )}
    </Frame>
  );
}
