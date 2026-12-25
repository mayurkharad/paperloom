import { useEffect, useMemo, useState } from 'react';
import { Camera, FolderOpen, Search, X } from 'lucide-react';
import { CATEGORIES, TOOLS, type Tool } from '../shared/tools';
import { ago, call, plural } from '../renderer/api';
import { useApp, useCommand } from '../renderer/context';
import { ToolIcon } from '../renderer/ui/icons';
import { cx, IconButton } from '../renderer/ui/kit';
import { FileThumb } from '../renderer/ui/PageThumb';

/** The phone's home screen: open or scan, recent files, then every tool as a tile. */
export function Home({ active }: { active: boolean }) {
  const app = useApp();
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const [here, setHere] = useState<Record<string, boolean>>({});
  const recents = app.settings.recents;
  useCommand(active, (c) => {
    if (c === 'back' && (q || group)) {
      setQ('');
      setGroup('');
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
  const tile = (id: string, name: string, blurb: string, open: () => void, key = id) => (
    <li key={key}>
      <button type="button" className="tile" data-tool={id} onClick={open}>
        <ToolIcon id={id} size={42} />
        <span>
          <b>{name}</b>
          <small>{blurb}</small>
        </span>
      </button>
    </li>
  );
  const tool = (t: Tool) => tile(t.id, t.name, t.blurb, () => app.openTool(t.id));
  const shown = recents.filter((r) => here[r.path]);
  const flows = (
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
        {tile('workflow', 'New workflow', 'Run several tools in one go', () => app.openTool('workflow'))}
      </ul>
    </section>
  );
  return (
    <div className="home">
      <div className="quickacts">
        <button type="button" className="btn primary big" onClick={app.pick}>
          <FolderOpen size={20} />
          Open PDF
        </button>
        <button type="button" className="btn big" onClick={() => app.openTool('scan')}>
          <Camera size={20} />
          Scan
        </button>
      </div>
      <div className="find">
        <Search size={19} />
        <input
          type="search"
          enterKeyHint="search"
          value={q}
          placeholder="Search tools"
          aria-label="Search tools"
          onChange={(e) => setQ(e.target.value)}
        />
        {q && (
          <IconButton label="Clear search" onClick={() => setQ('')}>
            <X size={18} />
          </IconButton>
        )}
      </div>
      {hits ? (
        hits.length ? (
          <ul className="tiles">{hits.map(tool)}</ul>
        ) : (
          <p className="empty nohit">Nothing matches “{q}”. Try “Excel”, “sign” or “password”.</p>
        )
      ) : (
        <>
          {shown.length > 0 && !group && (
            <section className="lastfiles">
              <header>
                <h2>Recent files</h2>
                <button
                  type="button"
                  className="link"
                  onClick={async () =>
                    app.setSettings({ ...app.settings, recents: await call('recent-clear') })
                  }
                >
                  Clear
                </button>
              </header>
              <ul>
                {shown.slice(0, 12).map((r) => (
                  <li key={r.path}>
                    <button type="button" onClick={() => app.openDocs([r.path])}>
                      <span>
                        <FileThumb path={r.path} size={92} />
                      </span>
                      <b>{r.name}</b>
                      <small>{ago(r.at)}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="groups2" role="tablist" aria-label="Kind of tool">
            {[{ id: '', name: 'All' }, ...CATEGORIES, { id: 'flow', name: 'Workflows' }].map((c) => (
              <button
                type="button"
                role="tab"
                key={c.id}
                aria-selected={group === c.id}
                className={cx(group === c.id && 'on')}
                onClick={(e) => {
                  setGroup(c.id);
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
                }}
              >
                {c.name}
              </button>
            ))}
          </div>
          {CATEGORIES.filter((c) => !group || c.id === group).map((c) => (
            <section key={c.id}>
              {!group && <h2>{c.name}</h2>}
              <ul className="tiles">{TOOLS.filter((t) => t.cat === c.id).map(tool)}</ul>
            </section>
          ))}
          {(!group || group === 'flow') && flows}
        </>
      )}
    </div>
  );
}
