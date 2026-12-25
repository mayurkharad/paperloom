import { useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, Search, X } from 'lucide-react';
import { CATEGORIES, TOOLS, type Tool } from '../shared/tools';
import { ago, call, folderOf, plural } from './api';
import { useApp, useCommand } from './context';
import { Mark, ToolIcon } from './ui/icons';
import { IconButton, toast } from './ui/kit';
import { FileThumb } from './ui/PageThumb';

/** Recent files on the left, every tool as a tile on the right. */
export function Home({ active }: { active: boolean }) {
  const app = useApp();
  const [q, setQ] = useState('');
  const [here, setHere] = useState<Record<string, boolean>>({});
  const box = useRef<HTMLInputElement>(null);
  const recents = app.settings.recents;
  useCommand(active, (c) => {
    if (c === 'find') {
      box.current?.focus();
      return true;
    }
  });
  useEffect(() => {
    if (active)
      call<boolean[]>(
        'exists',
        recents.map((r) => r.path),
      ).then((r) => setHere(Object.fromEntries(recents.map((x, i) => [x.path, r[i]]))));
  }, [active, recents]);
  const hits = useMemo(() => {
    const w = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return w.length
      ? TOOLS.filter((t) =>
          w.every((x) =>
            ` ${t.name} ${t.blurb} ${t.words}`.toLowerCase().replace(/[,/-]/g, ' ').includes(` ${x}`),
          ),
        )
      : null;
  }, [q]);
  const drop = async (p?: string) =>
    app.setSettings({ ...app.settings, recents: await call('recent-clear', p) });
  const tile = (id: string, name: string, blurb: string, open: () => void, key = id) => (
    <li key={key}>
      <button type="button" className="tile" data-tool={id} onClick={open}>
        <ToolIcon id={id} size={44} />
        <span>
          <b>{name}</b>
          <small>{blurb}</small>
        </span>
      </button>
    </li>
  );
  const tool = (t: Tool) => tile(t.id, t.name, t.blurb, () => app.openTool(t.id));
  return (
    <div className="home">
      <aside className="side" aria-label="Your files">
        <div className="sidebrand">
          <Mark size={30} />
          <b>Paperloom</b>
        </div>
        <button type="button" className="btn primary big" onClick={app.pick}>
          <FolderOpen size={19} />
          Open PDF
        </button>
        <p className="fhint">Or drop files anywhere in this window.</p>
        <header>
          <h2>Recent files</h2>
          {recents.length > 0 && (
            <button type="button" className="link" onClick={() => drop()}>
              Clear
            </button>
          )}
        </header>
        {recents.length ? (
          <ul className="recents">
            {recents.map((r) => {
              const gone = here[r.path] === false;
              return (
                <li key={r.path} className={gone ? 'recent gone' : 'recent'}>
                  <button
                    type="button"
                    title={r.path}
                    onClick={() =>
                      gone ? toast('This file was moved or deleted.', true) : app.openDocs([r.path])
                    }
                  >
                    <span className="rthumb">
                      {here[r.path] ? <FileThumb path={r.path} size={44} /> : null}
                    </span>
                    <span>
                      <b>{r.name}</b>
                      <small>{gone ? 'Moved or deleted' : `${folderOf(r.path)}, ${ago(r.at)}`}</small>
                    </span>
                  </button>
                  <IconButton label={`Remove ${r.name} from this list`} onClick={() => drop(r.path)}>
                    <X size={14} />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="fhint">Files you open appear here.</p>
        )}
      </aside>
      <div className="tools">
        <div className="find">
          <Search size={19} />
          <input
            ref={box}
            type="search"
            value={q}
            placeholder="Search tools: merge, Word, password…"
            aria-label="Search tools"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && hits?.length) {
                app.openTool(hits[0].id);
                setQ('');
              }
              if (e.key === 'Escape') setQ('');
            }}
          />
        </div>
        {hits ? (
          hits.length ? (
            <ul className="tiles">{hits.map(tool)}</ul>
          ) : (
            <p className="empty nohit">
              Nothing matches “{q}”. Try a file type like “Excel” or a task like “sign”.
            </p>
          )
        ) : (
          <>
            {CATEGORIES.map((c) => (
              <section key={c.id}>
                <h2>{c.name}</h2>
                <ul className="tiles">{TOOLS.filter((t) => t.cat === c.id).map(tool)}</ul>
              </section>
            ))}
            <section>
              <h2>Workflows</h2>
              <ul className="tiles">
                {app.settings.workflows.map((w) =>
                  tile(
                    'workflow',
                    w.name,
                    plural(w.steps.length, 'step'),
                    () => app.openTool('workflow', [], w),
                    w.id,
                  ),
                )}
                {tile('workflow', 'New workflow', 'Run several tools in one go', () =>
                  app.openTool('workflow'),
                )}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
