import { useCallback, useEffect, useRef, useState } from 'react';
import { toolById, type ToolId } from '../shared/tools';
import { call } from './api';
import { useApp, useCommand } from './context';
import { Busy, Done, DropZone, useFiles, useRun, type Ctx } from './tools/core';
import { SCREENS } from './tools/screens';
import { Button, Dialog } from './ui/kit';

/** What people choose is remembered for next time; passwords and document contents never are. */
const FORGET = new Set([
  'password',
  'again',
  'ownerPassword',
  'elements',
  'pages',
  'ranges',
  'text',
  'slots',
  'areas',
  'terms',
  'rects',
  'fields',
  'values',
  'turns',
  'url',
  'name',
  'touched',
]);
/** Work that would be lost by leaving the page. */
const WORK = ['elements', 'areas', 'fields', 'values', 'slots', 'rects', 'pages', 'ranges', 'touched'];
const filled = (v: any) => (v && typeof v === 'object' ? Object.keys(v).length > 0 : !!v);

export function ToolPage({ id, initial, active }: { id: ToolId; initial: string[]; active: boolean }) {
  const app = useApp();
  const tool = toolById(id),
    S = SCREENS[id];
  const { files, setFiles, add, unlock } = useFiles(tool.accept, tool.multi, initial);
  const [o, setO] = useState<any>(() => ({ ...S.defaults, ...app.settings.toolOptions[id] }));
  const [round, setRound] = useState(0);
  const { run, start, cancel, reset, clearError } = useRun();
  const set = useCallback((p: any) => {
    setO((x: any) => ({ ...x, ...p }));
    clearError();
  }, []);
  const pick = useCallback(async () => {
    const f = await call<string[]>('pick', {
      exts: tool.accept,
      multi: tool.multi,
      title: tool.name,
      name: tool.accept.includes('pdf') ? 'PDF files' : 'Files',
    });
    if (f.length) {
      add(f);
      clearError();
    }
  }, [add]);
  const ref = useRef(files);
  ref.current = files;
  const [asking, setAsking] = useState(false);
  useCommand(active, (c, d) => {
    if (c === 'back') {
      if (run.phase === 'busy') cancel();
      else if (run.phase !== 'done' && WORK.some((k) => filled(o[k]))) setAsking(true);
      else return false;
      return true;
    }
    if (c === 'files' && run.phase !== 'busy') {
      if (run.phase === 'done') again();
      add(d);
      return true;
    }
  });
  const go = async (options: any, list?: any[]) => {
    const keep = Object.fromEntries(Object.entries(o).filter(([k]) => !FORGET.has(k)));
    if (Object.keys(keep).length) app.save({ toolOptions: { ...app.settings.toolOptions, [id]: keep } });
    return start(id, list ?? ref.current.filter((f) => f.state === 'ok' || id === 'repair'), options);
  };
  const again = () => {
    reset();
    setFiles([]);
    setO({ ...S.defaults, ...app.settings.toolOptions[id] });
    setRound(round + 1);
  };
  useEffect(() => {
    clearError();
  }, [files.length]);
  const c: Ctx = {
    tool,
    active: active && run.phase === 'idle',
    files,
    setFiles,
    add,
    unlock,
    pick,
    o,
    set,
    start: go,
    error: run.error,
  };
  const Body = S.Body;
  const showBody = files.length > 0 || S.noFiles;
  const finished = run.phase === 'done' && run.result && run.result.outputs.length > 0;
  return (
    <div className="toolpage">
      {showBody ? (
        <div className="tbody" hidden={!!finished} inert={run.phase === 'busy'}>
          <Body key={round} c={c} />
        </div>
      ) : (
        <DropZone tool={tool} pick={pick} add={add} />
      )}
      {run.phase === 'busy' && !S.quiet && (
        <Busy run={run} cancel={cancel} title={S.doing ?? 'Working on it'} />
      )}
      {asking && (
        <Dialog
          title="Discard your changes?"
          onClose={() => setAsking(false)}
          footer={
            <>
              <span className="grow" />
              <Button onClick={() => setAsking(false)}>Keep working</Button>
              <Button kind="primary" onClick={app.leave}>
                Discard
              </Button>
            </>
          }
        >
          <p>What you did on this page has not been saved as a file yet.</p>
        </Dialog>
      )}
      {finished && <Done tool={tool} result={run.result!} again={again} back={reset} />}
    </div>
  );
}
