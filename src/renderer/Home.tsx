import { useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, Search, X } from 'lucide-react';
import { CATEGORIES, shortName, toolById, TOOLS, type Tool } from '../shared/tools';
import { ago, call, folderOf, plural } from './api';
import { useApp, useCommand } from './context';
import { Mark, ToolIcon } from './ui/icons';
import { IconButton, toast } from './ui/kit';
import { FileThumb } from './ui/PageThumb';

const GROUPS = CATEGORIES.filter((c) => c.id !== 'to' && c.id !== 'from');

/** Your papers on the desk, a converter that reads as two sentences, and an index of everything else. */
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
  const row = (t: Tool) => (
    <li key={t.id}>
      <button type="button" className="entry" data-tool={t.id} onClick={() => app.openTool(t.id)}>
        <ToolIcon id={t.id} size={34} />
        <span>
          <b>{t.name}</b>
          <small>{t.blurb}</small>
        </span>
      </button>
    </li>
  );
  const chips = (cat: 'to' | 'from') =>
    TOOLS.filter((t) => t.cat === cat && t.id !== 'scan').map((t) => (
      <button
        type="button"
        key={t.id}
        className="fmt"
        data-tool={t.id}
        title={t.blurb}
        aria-label={t.name}
        onClick={() => app.openTool(t.id)}
      >
        <ToolIcon id={t.id} size={26} />
        {shortName(t)}
      </button>
    ));
  const scan = toolById('scan');
  return (
    <div className="home">
      <section className="desk" aria-label="Your documents">
        <header>
          <Mark size={30} plain />
          <b>Paperloom</b>
          <span className="grow" />
          <div className="find">
            <Search size={17} />
            <input
              ref={box}
              type="search"
              value={q}
              placeholder="What do you want to do?"
              aria-label="Find a tool"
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
        </header>
        <div className="papers">
          <button type="button" className="leaf open" onClick={app.pick}>
            <FolderOpen size={24} />
            <b>Open a PDF</b>
            <small>or drop files anywhere</small>
          </button>
          <button type="button" className="leaf" data-tool="scan" onClick={() => app.openTool('scan')}>
            <ToolIcon id="scan" size={34} />
            <b>{scan.name}</b>
            <small>phone, webcam, photos</small>
          </button>
          {recents.length > 0 && <span className="deskline" aria-hidden="true" />}
          {recents.length ? (
            recents.map((r) => {
              const gone = here[r.path] === false;
              return (
                <div key={r.path} className={gone ? 'doc gone' : 'doc'}>
                  <button
                    type="button"
                    onClick={() =>
                      gone ? toast('This file was moved or deleted.', true) : app.openDocs([r.path])
                    }
                    title={r.path}
                  >
                    <span className="docpage">
                      {here[r.path] ? <FileThumb path={r.path} size={132} /> : null}
                    </span>
                    <b>{r.name}</b>
                    <small>{gone ? 'Moved or deleted' : `${folderOf(r.path)}, ${ago(r.at)}`}</small>
                  </button>
                  <IconButton label={`Remove ${r.name} from this list`} onClick={() => drop(r.path)}>
                    <X size={14} />
                  </IconButton>
                </div>
              );
            })
          ) : (
            <p className="deskempty">Documents you open stay here, so you can pick up where you left off.</p>
          )}
        </div>
        {recents.length > 1 && (
          <button type="button" className="deskclear" onClick={() => drop()}>
            Clear this list
          </button>
        )}
      </section>
      <div className="below">
        {hits ? (
          hits.length ? (
            <ul className="hits">{hits.map(row)}</ul>
          ) : (
            <p className="empty nohit">
              Nothing matches “{q}”. Try a file type like “Excel” or a task like “sign”.
            </p>
          )
        ) : (
          <>
            <section className="turn" aria-label="Convert">
              <h2>Make a PDF from</h2>
              <div>{chips('to')}</div>
              <h2>Turn a PDF into</h2>
              <div>{chips('from')}</div>
            </section>
            <div className="index">
              {GROUPS.map((c) => (
                <section key={c.id}>
                  <h2>{c.name}</h2>
                  <ul>{TOOLS.filter((t) => t.cat === c.id).map(row)}</ul>
                </section>
              ))}
              <section>
                <h2>Routines</h2>
                <ul>
                  {app.settings.workflows.map((w) => (
                    <li key={w.id}>
                      <button type="button" className="entry" onClick={() => app.openTool('workflow', [], w)}>
                        <ToolIcon id="workflow" size={34} />
                        <span>
                          <b>{w.name}</b>
                          <small>{plural(w.steps.length, 'step')}</small>
                        </span>
                      </button>
                    </li>
                  ))}
                  <li>
                    <button
                      type="button"
                      className="entry"
                      data-tool="workflow"
                      onClick={() => app.openTool('workflow')}
                    >
                      <ToolIcon id="workflow" size={34} />
                      <span>
                        <b>New routine</b>
                        <small>String several steps together</small>
                      </span>
                    </button>
                  </li>
                </ul>
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
