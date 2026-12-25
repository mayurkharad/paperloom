import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Settings2, X } from 'lucide-react';
import { baseName, extOf, toolById, IMAGES, SHEETS, SLIDES, WORD, type ToolId } from '../shared/tools';
import { call, on, pathOf, uid, type Settings } from './api';
import { AppContext, sendCommand, type AppApi, type ToolName } from './context';
import { Mark, ToolIcon } from './ui/icons';
import { cx, IconButton, toast, Toasts } from './ui/kit';
import { Home } from './Home';
import { Viewer } from './Viewer';
import { ToolPage } from './ToolPage';
import { WorkflowPage } from './tools/Workflow';
import { SettingsPage } from './SettingsPage';

type Tab = {
  id: string;
  kind: 'home' | 'doc' | 'tool' | 'settings';
  title: string;
  path?: string;
  tool?: ToolName;
  files?: string[];
  extra?: any;
  stamp: number;
  goto?: { page: number };
};
const home: Tab = { id: 'home', kind: 'home', title: 'Home', stamp: 0 };

export function App() {
  const [tabs, setTabs] = useState<Tab[]>([home]);
  const [active, setActive] = useState('home');
  const [settings, setLocal] = useState<Settings | null>(null);
  const [platform, setPlatform] = useState('win32');
  const [version, setVersion] = useState('');
  const [full, setFull] = useState(false);
  const [dropping, setDropping] = useState(false);
  const ref = useRef({ tabs, active });
  ref.current = { tabs, active };
  const before = useRef<string[]>([]);
  const show = (id: string) => {
    if (ref.current.active !== id)
      before.current = [...before.current.filter((x) => x !== id), ref.current.active];
    setActive(id);
  };

  const openDocs = useCallback((paths: string[], page?: number) => {
    const goto = page ? { page } : undefined;
    let last = '';
    setTabs((ts) => {
      const next = [...ts];
      for (const path of paths) {
        const i = next.findIndex((t) => t.kind === 'doc' && t.path === path);
        // opening the same file again reloads it, so a file that was just saved is never shown stale
        if (i >= 0) {
          last = next[i].id;
          next[i] = { ...next[i], stamp: goto ? next[i].stamp : Date.now(), goto };
        } else {
          const t: Tab = { id: uid(), kind: 'doc', title: baseName(path), path, stamp: Date.now(), goto };
          next.push(t);
          last = t.id;
        }
      }
      queueMicrotask(() => last && show(last));
      return next;
    });
  }, []);
  const openTool = useCallback((tool: ToolName, files: string[] = [], extra?: any) => {
    const t: Tab = {
      id: uid(),
      kind: 'tool',
      title: tool === 'workflow' ? 'Workflow' : toolById(tool).name,
      tool,
      files,
      extra,
      stamp: Date.now(),
    };
    setTabs((ts) => [...ts, t]);
    show(t.id);
  }, []);
  const close = useCallback((id: string) => {
    if (id === 'home') return;
    setTabs((ts) => {
      const i = ts.findIndex((t) => t.id === id),
        next = ts.filter((t) => t.id !== id);
      if (ref.current.active === id) {
        const back = [...before.current].reverse().find((x) => next.some((t) => t.id === x));
        setActive(back ?? next[Math.min(i, next.length - 1)]?.id ?? 'home');
      }
      before.current = before.current.filter((x) => x !== id);
      return next;
    });
  }, []);
  const openSettings = useCallback(() => {
    const t = ref.current.tabs.find((x) => x.kind === 'settings');
    if (t) return show(t.id);
    const n: Tab = { id: 'settings', kind: 'settings', title: 'Settings', stamp: 0 };
    setTabs((ts) => [...ts, n]);
    show(n.id);
  }, []);
  const openFiles = useCallback((paths: string[]) => {
    const by = (l: string[]) => paths.filter((p) => l.includes(extOf(p)));
    const pdf = by(['pdf']);
    if (pdf.length) openDocs(pdf);
    const kinds: [ToolId, string[]][] = [
      ['word-to-pdf', by(WORD)],
      ['ppt-to-pdf', by(SLIDES)],
      ['excel-to-pdf', by(SHEETS)],
      ['image-to-pdf', by(IMAGES)],
      ['html-to-pdf', by(['html', 'htm'])],
    ];
    for (const [tool, list] of kinds) if (list.length) openTool(tool, list);
    if (paths.length && !pdf.length && !kinds.some((k) => k[1].length))
      toast('Paperloom can’t open that kind of file.', true);
  }, []);
  const pick = useCallback(async () => {
    const f = await call<string[]>('pick', {
      exts: ['pdf'],
      multi: true,
      name: 'PDF files',
      title: 'Open PDF',
    });
    if (f.length) openDocs(f);
  }, []);
  const save = useCallback(async (patch: any) => setLocal(await call('settings', patch)), []);
  const rename = useCallback(
    (id: string, title: string) =>
      setTabs((ts) => ts.map((t) => (t.id === id && t.title !== title ? { ...t, title } : t))),
    [],
  );

  useEffect(() => {
    call('ready').then((r) => {
      setLocal(r.settings);
      setPlatform(r.platform);
      setVersion(r.version);
      document.documentElement.dataset.theme = r.dark ? 'dark' : 'light';
      if (r.files.length) openDocs(r.files);
    });
    const offs = [
      on('open-files', (p: string[]) => openDocs(p)),
      on('theme', (d: boolean) => {
        document.documentElement.dataset.theme = d ? 'dark' : 'light';
      }),
      on('fullscreen', setFull),
      on('command', (c: string) => {
        const { tabs, active } = ref.current;
        const i = tabs.findIndex((t) => t.id === active);
        const typing = document.activeElement as HTMLElement | null;
        if (
          (c === 'undo' || c === 'redo') &&
          typing &&
          (typing.isContentEditable || /^(INPUT|TEXTAREA)$/.test(typing.tagName))
        ) {
          document.execCommand(c);
          return;
        }
        if (c === 'open') pick();
        else if (c === 'home') show('home');
        else if (c === 'close-tab') {
          if (active !== 'home') close(active);
        } else if (c === 'next-tab') show(tabs[(i + 1) % tabs.length].id);
        else if (c === 'prev-tab') show(tabs[(i - 1 + tabs.length) % tabs.length].id);
        else sendCommand(c);
      }),
    ];
    // files dragged in from the desktop
    let depth = 0;
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
        if (has(e)) {
          depth++;
          setDropping(true);
        }
      },
      leave = (e: DragEvent) => {
        if (has(e) && --depth <= 0) {
          depth = 0;
          setDropping(false);
        }
      };
    const drop = (e: DragEvent) => {
      depth = 0;
      setDropping(false);
      if (!e.dataTransfer?.files.length) return;
      const paths = [...e.dataTransfer.files].map(pathOf).filter(Boolean);
      const t = ref.current.tabs.find((x) => x.id === ref.current.active);
      if (t?.kind === 'tool' && sendCommand('files', paths)) return;
      openFiles(paths);
    };
    addEventListener('dragenter', enter);
    addEventListener('dragleave', leave);
    addEventListener('drop', drop);
    return () => {
      offs.forEach((f) => f());
      removeEventListener('dragenter', enter);
      removeEventListener('dragleave', leave);
      removeEventListener('drop', drop);
    };
  }, []);

  if (!settings) return <div className="boot" />;
  const api: AppApi = {
    settings,
    save,
    setSettings: setLocal,
    openDocs,
    openTool,
    openFiles,
    openSettings,
    pick,
    version,
    platform,
  };
  const cur = tabs.find((t) => t.id === active);
  return (
    <AppContext.Provider value={api}>
      <div className={cx('app', platform === 'darwin' && 'mac', full && 'full')}>
        <nav className="tabs" aria-label="Open tabs">
          <button
            type="button"
            className={cx('tab homebtn', active === 'home' && 'on')}
            onClick={() => show('home')}
            aria-current={active === 'home' || undefined}
          >
            <Mark />
            <span>Home</span>
          </button>
          <div className="tabrow">
            {tabs.slice(1).map((t) => (
              <div
                key={t.id}
                className={cx('tab', active === t.id && 'on')}
                onAuxClick={(e) => e.button === 1 && close(t.id)}
              >
                <button
                  type="button"
                  className="tabmain"
                  title={t.path ?? t.title}
                  aria-current={active === t.id || undefined}
                  onClick={() => show(t.id)}
                >
                  {t.kind === 'doc' ? (
                    <ToolIcon id="view" size={20} />
                  ) : t.kind === 'settings' ? (
                    <Settings2 size={15} />
                  ) : (
                    <ToolIcon id={t.tool!} size={20} />
                  )}
                  <span>{t.title}</span>
                </button>
                <button
                  type="button"
                  className="tabx"
                  aria-label={`Close ${t.title}`}
                  onClick={() => close(t.id)}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
          <IconButton label="Open PDF" className="tabnew" onClick={pick}>
            <Plus size={17} />
          </IconButton>
          <span className="tabgap" />
          <IconButton
            label="Settings"
            className="tabset"
            active={cur?.kind === 'settings'}
            onClick={openSettings}
          >
            <Settings2 size={17} />
          </IconButton>
        </nav>
        <main className="stack">
          {tabs.map((t) => (
            <section key={t.id} className="page" hidden={t.id !== active} aria-label={t.title}>
              {t.kind === 'home' ? (
                <Home active={t.id === active} />
              ) : t.kind === 'doc' ? (
                <Viewer path={t.path!} stamp={t.stamp} goto={t.goto} active={t.id === active} />
              ) : t.kind === 'settings' ? (
                <SettingsPage />
              ) : t.tool === 'workflow' ? (
                <WorkflowPage
                  active={t.id === active}
                  files={t.files ?? []}
                  preset={t.extra}
                  rename={(n) => rename(t.id, n)}
                />
              ) : (
                <ToolPage id={t.tool as ToolId} initial={t.files ?? []} active={t.id === active} />
              )}
            </section>
          ))}
        </main>
        {dropping && (
          <div className="dropveil">
            <div>{cur?.kind === 'tool' ? 'Drop to add to this list' : 'Drop to open'}</div>
          </div>
        )}
        <Toasts />
      </div>
    </AppContext.Provider>
  );
}
