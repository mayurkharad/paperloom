import { TOOLS, type ToolId } from '../../shared/tools';

/** Every tool is drawn as something happening to a sheet of paper. All of them share one ink. */
const sheet = (x: number, y: number, w: number, h: number, o = 1) => (
  <path
    key={`${x}-${y}-${w}`}
    className="s"
    opacity={o}
    d={`M${x + 1.6} ${y}h${w - 6.4}l3.2 3.2v${h - 4.8}a1.6 1.6 0 0 1-1.6 1.6H${x + 1.6}A1.6 1.6 0 0 1 ${x} ${y + h - 1.6}V${y + 1.6}A1.6 1.6 0 0 1 ${x + 1.6} ${y}z`}
  />
);
const flat = (x: number, y: number, w: number, h: number) => (
  <rect className="s" x={x} y={y} width={w} height={h} rx={1.6} />
);
const L = (d: string, k = 'l') => <path className={k} d={d} />;
const T = (t: string, x = 12, y = 17.2, s = 7) => (
  <text className="t" x={x} y={y} fontSize={s} textAnchor="middle">
    {t}
  </text>
);
const into = <>{L('M2.5 12h5.6M5.8 9.6 8.2 12l-2.4 2.4', 'a')}</>;

const G: Record<ToolId | 'workflow' | 'view', React.ReactNode> = {
  view: (
    <>
      {sheet(5, 3, 14, 18)}
      {L('M8.5 10h7M8.5 13h7M8.5 16h4')}
    </>
  ),
  merge: (
    <>
      {flat(2.5, 5, 7, 14)}
      {flat(14.5, 5, 7, 14)}
      {L('M9.5 12h5M12.6 9.9 14.7 12l-2.1 2.1M11.4 9.9 9.3 12l2.1 2.1', 'a')}
    </>
  ),
  split: (
    <>
      {flat(4.5, 2.5, 15, 7)}
      {flat(4.5, 14.5, 15, 7)}
      {L('M2 12h2.2M6.6 12h2.2M11 12h2.2M15.4 12h2.2M19.8 12H22', 'a')}
    </>
  ),
  remove: (
    <>
      {sheet(4, 3, 14, 18)}
      {L('M14 14.5l6 6M20 14.5l-6 6', 'a')}
    </>
  ),
  extract: (
    <>
      {sheet(3, 6, 11, 15, 0.45)}
      {sheet(10, 3, 11, 15)}
      {L('M13 11h5M15.8 8.8 18 11l-2.2 2.2', 'a')}
    </>
  ),
  organize: (
    <>
      {flat(3, 3, 7.5, 9)}
      {flat(13.5, 12, 7.5, 9)}
      {L(
        'M15 4.5h3.4a1.5 1.5 0 0 1 1.5 1.5v2.6M9 19.5H5.6a1.5 1.5 0 0 1-1.5-1.5v-2.6M18 6.9l1.9 1.9 1.9-1.9M2.2 17.1l1.9-1.9 1.9 1.9',
        'a',
      )}
    </>
  ),
  scan: (
    <>
      {sheet(6.5, 5, 11, 14)}
      {L(
        'M2.5 7V4a1.5 1.5 0 0 1 1.5-1.5h2.5M21.5 7V4A1.5 1.5 0 0 0 20 2.5h-2.5M2.5 17v3A1.5 1.5 0 0 0 4 21.5h2.5M21.5 17v3a1.5 1.5 0 0 1-1.5 1.5h-2.5M3 12h18',
        'a',
      )}
    </>
  ),
  compress: (
    <>
      {sheet(6, 7.5, 12, 9)}
      {L('M12 1.8v3.9M10 4l2 2 2-2M12 22.2v-3.9M10 20l2-2 2 2', 'a')}
    </>
  ),
  repair: (
    <>
      {sheet(4, 3, 14, 18)}
      {L('M17.7 11.5l-3.9 5h3.2l-1 5 4.6-6.2h-3.3z', 'f')}
    </>
  ),
  ocr: (
    <>
      {sheet(5, 3, 14, 18)}
      {T('Aa', 12, 15.2, 7.5)}
      {L('M8.3 18h7.4', 'a')}
    </>
  ),
  'image-to-pdf': (
    <>
      {into}
      {sheet(9, 3, 12.5, 18)}
      {L('M11.2 17.5l3-4 2.1 2.5 1.3-1.5 1.9 3z', 'f')}
      {<circle className="f" cx="13" cy="10" r="1.3" />}
    </>
  ),
  'word-to-pdf': (
    <>
      {into}
      {sheet(9, 3, 12.5, 18)}
      {T('W', 15.2, 16, 8)}
    </>
  ),
  'ppt-to-pdf': (
    <>
      {into}
      {sheet(9, 3, 12.5, 18)}
      {T('P', 15.2, 16, 8)}
    </>
  ),
  'excel-to-pdf': (
    <>
      {into}
      {sheet(9, 3, 12.5, 18)}
      {T('X', 15.2, 16, 8)}
    </>
  ),
  'html-to-pdf': (
    <>
      {into}
      {sheet(9, 3, 12.5, 18)}
      {L('M13.7 10.5l-2 2.5 2 2.5M16.8 10.5l2 2.5-2 2.5', 'a')}
    </>
  ),
  'pdf-to-image': (
    <>
      {sheet(2.5, 3, 12.5, 18)}
      {L('M15.9 12h5.6M19.2 9.6l2.4 2.4-2.4 2.4', 'a')}
      {L('M4.7 17.5l3-4 2.1 2.5 1.3-1.5 1.9 3z', 'f')}
      {<circle className="f" cx="6.5" cy="10" r="1.3" />}
    </>
  ),
  'pdf-to-word': (
    <>
      {sheet(2.5, 3, 12.5, 18)}
      {L('M15.9 12h5.6M19.2 9.6l2.4 2.4-2.4 2.4', 'a')}
      {T('W', 8.7, 16, 8)}
    </>
  ),
  'pdf-to-ppt': (
    <>
      {sheet(2.5, 3, 12.5, 18)}
      {L('M15.9 12h5.6M19.2 9.6l2.4 2.4-2.4 2.4', 'a')}
      {T('P', 8.7, 16, 8)}
    </>
  ),
  'pdf-to-excel': (
    <>
      {sheet(2.5, 3, 12.5, 18)}
      {L('M15.9 12h5.6M19.2 9.6l2.4 2.4-2.4 2.4', 'a')}
      {T('X', 8.7, 16, 8)}
    </>
  ),
  'pdf-to-pdfa': (
    <>
      {sheet(5, 3, 14, 18)}
      {T('A', 12, 15.5, 9)}
      {L('M8.5 18.2h7', 'a')}
    </>
  ),
  'pdf-to-markdown': (
    <>
      {sheet(2.5, 3, 12.5, 18)}
      {L('M15.9 12h5.6M19.2 9.6l2.4 2.4-2.4 2.4', 'a')}
      {T('#', 8.7, 16, 9)}
    </>
  ),
  rotate: (
    <>
      {sheet(6.5, 7, 11, 13.5)}
      {L('M4 8.5A9 9 0 0 1 18.5 4M18.9 1.3V4.3h-3', 'a')}
    </>
  ),
  numbers: (
    <>
      {sheet(5, 3, 14, 18)}
      {T('12', 12, 18.5, 6.5)}
      {L('M8.5 8.5h5M8.5 11h7')}
    </>
  ),
  watermark: (
    <>
      {sheet(5, 3, 14, 18)}
      {L('M12 8c2 2.7 3 4.2 3 5.7a3 3 0 0 1-6 0C9 12.2 10 10.7 12 8z', 'f')}
    </>
  ),
  crop: (
    <>
      {L('M6.5 2.5v15h15M2.5 6.5h15v15', 'a')}
      <rect className="s" x="6.5" y="6.5" width="11" height="11" />
    </>
  ),
  edit: (
    <>
      {sheet(4, 3, 14, 18)}
      {L('M20.3 9.6l1.7 1.7-7.3 7.3-2.400.700.700-2.4z', 'f')}
      {L('M7.3 9h6M7.3 12h4')}
    </>
  ),
  forms: (
    <>
      {sheet(4.5, 3, 15, 18)}
      {L('M10.5 9h6M10.5 15h6')}
      <rect className="k" x="7" y="7.7" width="2.2" height="2.2" />
      <rect className="k" x="7" y="13.7" width="2.2" height="2.2" />
    </>
  ),
  protect: (
    <>
      {sheet(3.5, 3, 14, 18)}
      <rect className="f" x="12" y="13.5" width="9.5" height="7.5" rx="1.4" />
      {L('M14.3 13.5v-1.7a2.45 2.45 0 0 1 4.9 0v1.7', 'a')}
    </>
  ),
  unlock: (
    <>
      {sheet(3.5, 3, 14, 18)}
      <rect className="f" x="12" y="13.5" width="9.5" height="7.5" rx="1.4" />
      {L('M14.3 13.5v-2.7a2.45 2.45 0 0 1 4.7-.9', 'a')}
    </>
  ),
  sign: (
    <>
      {sheet(4.5, 3, 15, 18)}
      {L(
        'M7.2 15.5c1.7-4.5 3.3-6 3.7-4.600.400 1.5-2 5.2-.8 5.2s1.7-2.4 2.5-2.400.300 1.9 1.3 1.9 1.3-1 2.6-1',
        'a',
      )}
    </>
  ),
  redact: (
    <>
      {sheet(5, 3, 14, 18)}
      <rect className="f" x="7.8" y="8.7" width="8.4" height="2.7" />
      <rect className="f" x="7.8" y="13.7" width="5.4" height="2.7" />
    </>
  ),
  compare: (
    <>
      {flat(2.5, 4, 8, 16)}
      {flat(13.5, 4, 8, 16)}
      {L('M4.8 9h3.4M4.8 12h3.4M4.8 15h3.4M15.8 9h3.4M15.8 15h3.4')}
      {L('M15.8 12h3.4', 'a')}
    </>
  ),
  summarize: (
    <>
      {sheet(5, 3, 14, 18)}
      {L('M8 9.5h5', 'a')}
      {L('M8 13h8M8 16h6')}
    </>
  ),
  translate: (
    <>
      {sheet(2.5, 3, 11, 13, 0.55)}
      {sheet(10.5, 8, 11, 13)}
      {T('A', 7.3, 12.5, 7)}
      {T('文', 15.9, 18, 6.5)}
    </>
  ),
  workflow: (
    <>
      {flat(2.5, 3, 7, 7)}
      {flat(14.5, 14, 7, 7)}
      {L('M9.5 6.5h6.5a2 2 0 0 1 2 2V14M16 12l2 2 2-2', 'a')}
    </>
  ),
};
const CAT = new Map<string, string>(TOOLS.map((t) => [t.id, t.cat]));
export function ToolIcon({ id, size = 40 }: { id: string; size?: number }) {
  return (
    <span
      className="ticon"
      data-cat={id === 'workflow' ? 'flow' : CAT.get(id)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" width={size * 0.64} height={size * 0.64}>
        {(G as any)[id] ?? G.view}
      </svg>
    </span>
  );
}
/** The Paperloom mark: a sheet woven from paper strips, with one bright thread. */
export const Mark = ({ size = 20 }: { size?: number }) => (
  <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
    <path
      d="M8 1.5h12.5l8 8V26a4.5 4.5 0 0 1-4.5 4.5H8A4.5 4.5 0 0 1 3.5 26V6A4.5 4.5 0 0 1 8 1.5z"
      fill="var(--brand)"
    />
    <path d="M8 6.5h4v19H8zM14 6.5h4v19h-4zM20 11h4v14.5h-4z" fill="#fff" />
    <path d="M6 14h6.6v4.5H6zM19.4 14H26v4.5h-6.6z" fill="#a9d1f7" />
    <path d="M12.6 14h1.4v4.5h-1.4zM18 14h1.4v4.5H18z" fill="#6ea6dc" />
  </svg>
);
