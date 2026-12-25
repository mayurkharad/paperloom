import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, FolderOpen, Plus, Save, Trash2, X } from 'lucide-react';
import { PHONE } from '../../shared/phone';
import { IMAGES, PDF, SHEETS, SLIDES, toolById, WORD, type ToolId } from '../../shared/tools';
import { call, uid, type Step, type Workflow } from '../api';
import { useApp, useCommand } from '../context';
import { ToolIcon } from '../ui/icons';
import {
  Button,
  cx,
  Field,
  Group,
  IconButton,
  Item,
  Menu,
  Note,
  Num,
  Segmented,
  toast,
  Toggle,
} from '../ui/kit';
import { Busy, Done, FileGrid, useFiles, useRun, type Ctx } from './core';
import {
  CompressOpts,
  ExcelOpts,
  ImageOutOpts,
  NumberOpts,
  OcrOpts,
  PdfaOpts,
  ProtectOpts,
  protectWhy,
  ScanOpts,
  TranslateOpts,
  WatermarkOpts,
  type OptProps,
} from './options';
import { SCREENS } from './screens';

const ACCEPT = PHONE ? [...PDF, ...IMAGES] : [...PDF, ...WORD, ...SLIDES, ...SHEETS, ...IMAGES];
const STEPS: ToolId[] = [
  'merge',
  'split',
  'rotate',
  'compress',
  'ocr',
  'numbers',
  'watermark',
  'translate',
  'protect',
  'pdf-to-word',
  'pdf-to-ppt',
  'pdf-to-excel',
  'pdf-to-image',
  'pdf-to-pdfa',
  'pdf-to-markdown',
];
const LAST = new Set<ToolId>([
  'protect',
  'pdf-to-word',
  'pdf-to-ppt',
  'pdf-to-excel',
  'pdf-to-image',
  'pdf-to-markdown',
]);
const OPTS: Partial<Record<ToolId, React.FC<OptProps>>> = {
  split: ({ o, set }) => (
    <>
      <Segmented
        label="Split by"
        value={o.mode === 'size' ? 'size' : 'every'}
        onChange={(mode) => set({ mode })}
        options={[
          { value: 'every', label: 'Page count' },
          { value: 'size', label: 'File size' },
        ]}
      />
      {o.mode === 'size' ? (
        <Field label="Largest size">
          <Num value={o.limitMB} min={0.1} max={2000} onChange={(limitMB) => set({ limitMB })} unit="MB" />
        </Field>
      ) : (
        <Field label="Pages in each file">
          <Num value={o.every} min={1} onChange={(every) => set({ every })} />
        </Field>
      )}
    </>
  ),
  rotate: ({ o, set }) => (
    <Segmented
      label="Turn"
      value={o.all}
      onChange={(all) => set({ all })}
      options={[
        { value: 90, label: 'Right' },
        { value: 180, label: 'Upside down' },
        { value: 270, label: 'Left' },
      ]}
    />
  ),
  compress: CompressOpts,
  ocr: OcrOpts,
  numbers: NumberOpts as any,
  watermark: WatermarkOpts as any,
  translate: TranslateOpts,
  protect: ProtectOpts,
  'pdf-to-excel': ExcelOpts,
  'pdf-to-image': ImageOutOpts,
  'pdf-to-pdfa': PdfaOpts,
  'pdf-to-word': ScanOpts,
  'pdf-to-ppt': ScanOpts,
  'pdf-to-markdown': ({ o, set }) => (
    <Toggle checked={!!o.images} onChange={(images) => set({ images })}>
      Save pictures too
    </Toggle>
  ),
};
const begin = (tool: ToolId): any => ({
  ...SCREENS[tool].defaults,
  ...(tool === 'split' ? { mode: 'every' } : tool === 'rotate' ? { all: 90 } : {}),
});
type S = Step & { id: string };
const trouble = (s: S) =>
  (s.tool === 'protect'
    ? protectWhy(s.options)
    : s.tool === 'watermark'
      ? s.options.kind === 'text'
        ? !s.options.text?.trim() && 'Type the watermark text.'
        : !s.options.image && 'Choose the watermark image.'
      : s.tool === 'translate' && s.options.from === s.options.to && 'Choose two languages.') || null;

export function WorkflowPage({
  active,
  files: initial,
  preset,
  rename,
}: {
  active: boolean;
  files: string[];
  preset?: Workflow;
  rename: (n: string) => void;
}) {
  const app = useApp();
  const [id, setId] = useState(preset?.id ?? '');
  const [name, setName] = useState(preset?.name ?? '');
  const [steps, setSteps] = useState<S[]>(() => (preset?.steps ?? []).map((s) => ({ ...s, id: uid() })));
  const [open, setOpen] = useState<string | null>(null);
  const { files, setFiles, add, unlock } = useFiles(ACCEPT, true, initial);
  const { run, start, cancel, reset } = useRun();
  useEffect(() => {
    if (name) rename(name);
  }, [name]);
  useCommand(active, (c, d) => {
    if (c === 'files') {
      if (run.phase === 'done') reset();
      add(d);
      return true;
    }
  });
  const pick = async () => {
    const f = await call<string[]>('pick', {
      exts: ACCEPT,
      multi: true,
      title: 'Add files',
      name: 'Documents and images',
    });
    if (f.length) add(f);
  };
  const ends = steps.findIndex((s) => LAST.has(s.tool));
  const order =
    ends >= 0 && ends < steps.length - 1
      ? `“${toolById(steps[ends].tool).name}” has to be the last step.`
      : null;
  const bad = steps.map(trouble).find(Boolean);
  const why = !steps.length
    ? 'Add at least one step.'
    : (order ??
      bad ??
      (!files.length
        ? 'Add the files to work on.'
        : files.some((f) => f.state === 'locked')
          ? 'Enter the password first.'
          : null));
  const put = (i: number, p: any) =>
    setSteps((l) => l.map((s, k) => (k === i ? { ...s, options: { ...s.options, ...p } } : s)));
  const move = (i: number, d: number) =>
    setSteps((l) => {
      const n = [...l];
      if (!n[i + d]) return l;
      [n[i], n[i + d]] = [n[i + d], n[i]];
      return n;
    });
  const save = async () => {
    const w: Workflow = {
      id: id || uid(),
      name:
        name.trim() ||
        steps
          .map((s) => toolById(s.tool).name)
          .slice(0, 3)
          .join(', '),
      steps: steps.map(({ tool, options }) => {
        const { password: _, again: _a, ownerPassword: _o, ...rest } = options;
        return { tool, options: rest };
      }),
    };
    setId(w.id);
    setName(w.name);
    await app.save({
      workflows: app.settings.workflows.some((x) => x.id === w.id)
        ? app.settings.workflows.map((x) => (x.id === w.id ? w : x))
        : [...app.settings.workflows, w],
    });
    toast('Workflow saved. You’ll find it on Home.');
  };
  const go = () =>
    start(
      'workflow',
      files.filter((f) => f.state === 'ok'),
      {
        name: name.trim(),
        steps: [
          ...(['word-to-pdf', 'ppt-to-pdf', 'excel-to-pdf', 'image-to-pdf'] as ToolId[]).map((tool) => ({
            tool,
            options:
              tool === 'image-to-pdf' ? { size: 'fit', orientation: 'auto', margin: 0, separate: true } : {},
          })),
          ...steps.map(({ tool, options }) => ({ tool, options })),
        ],
      },
    );
  const c = {
    tool: { ...toolById('merge'), id: 'merge' },
    active,
    files,
    setFiles,
    add,
    unlock,
    pick,
    o: {},
    set: () => {},
    start: async () => null,
    error: '',
  } as Ctx;
  const done = run.phase === 'done' && run.result;
  return (
    <div className="toolpage">
      <div className="tbody" hidden={!!done} inert={run.phase === 'busy'}>
        <div className="frame">
          <aside className="panel" aria-label="Options">
            <header className="phead">
              <ToolIcon id="workflow" size={38} />
              <div>
                <h1>Workflow</h1>
                <p>Several steps, one click</p>
              </div>
            </header>
            <div className="pbody">
              <Field label="Name">
                <input
                  type="text"
                  value={name}
                  placeholder="For example: Invoices"
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Group label="Keep it">
                <Button icon={<Save size={15} />} disabled={!steps.length || !!order} onClick={save}>
                  {id ? 'Save changes' : 'Save workflow'}
                </Button>
                {id && (
                  <Button
                    kind="ghost"
                    icon={<Trash2 size={15} />}
                    onClick={async () => {
                      await app.save({ workflows: app.settings.workflows.filter((w) => w.id !== id) });
                      setId('');
                      toast('Workflow deleted.');
                    }}
                  >
                    Delete workflow
                  </Button>
                )}
              </Group>
              <p className="fhint">Passwords are never saved with a workflow. You type them each time.</p>
            </div>
            <footer className="pfoot">
              {run.error && <Note kind="bad">{run.error}</Note>}
              <Button kind="primary" className="go" disabled={!!why} onClick={go}>
                Run workflow
              </Button>
              <p className="why" aria-live="polite">
                {why ?? ''}
              </p>
            </footer>
          </aside>
          <div className="work">
            <div className="flow">
              <h1>{id ? 'Edit workflow' : 'New workflow'}</h1>
              <p>Each step hands its result to the next one.</p>
              <ol>
                {steps.map((s, i) => {
                  const t = toolById(s.tool),
                    O = OPTS[s.tool],
                    w = trouble(s);
                  return (
                    <li key={s.id} className={cx(open === s.id && 'open')}>
                      <div className="fstep">
                        <span className="fnum">{i + 1}</span>
                        <ToolIcon id={t.id} size={34} />
                        <button
                          type="button"
                          className="fname"
                          aria-expanded={open === s.id}
                          disabled={!O}
                          onClick={() => setOpen(open === s.id ? null : s.id)}
                        >
                          <b>{t.name}</b>
                          <small className={w ? 'warn' : ''}>{w ?? t.blurb}</small>
                          {O && <ChevronDown size={16} />}
                        </button>
                        <IconButton label="Move up" disabled={!i} onClick={() => move(i, -1)}>
                          <ArrowUp size={15} />
                        </IconButton>
                        <IconButton
                          label="Move down"
                          disabled={i === steps.length - 1}
                          onClick={() => move(i, 1)}
                        >
                          <ArrowDown size={15} />
                        </IconButton>
                        <IconButton
                          label="Remove step"
                          onClick={() => setSteps((l) => l.filter((x) => x.id !== s.id))}
                        >
                          <X size={15} />
                        </IconButton>
                      </div>
                      {open === s.id && O && (
                        <div className="fopts">
                          <O o={s.options} set={(p) => put(i, p)} />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
              <Menu
                label="Add a step"
                button={
                  <>
                    <Plus size={16} />
                    Add a step
                  </>
                }
              >
                {(close) =>
                  STEPS.map((t) => (
                    <Item
                      key={t}
                      icon={<ToolIcon id={t} size={26} />}
                      onClick={() => {
                        const s = { id: uid(), tool: t, options: begin(t) };
                        setSteps((l) => {
                          const at = l.findIndex((x) => LAST.has(x.tool));
                          return at >= 0 && !LAST.has(t) ? [...l.slice(0, at), s, ...l.slice(at)] : [...l, s];
                        });
                        if (OPTS[t]) setOpen(s.id);
                        close();
                      }}
                    >
                      {toolById(t).name}
                    </Item>
                  ))
                }
              </Menu>
              {order && <Note kind="bad">{order}</Note>}
              <h2>Files</h2>
              {files.length ? (
                <FileGrid c={c} />
              ) : (
                <button type="button" className="flowdrop" onClick={pick}>
                  <FolderOpen size={22} />
                  Choose files
                  <small>
                    {PHONE ? 'PDFs or images.' : 'PDF, Word, PowerPoint, Excel or images.'} Everything is
                    turned into PDF first.
                  </small>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      {run.phase === 'busy' && <Busy run={run} cancel={cancel} title="Running your workflow" />}
      {done && (
        <Done
          tool={null}
          result={run.result!}
          again={() => {
            reset();
            setFiles([]);
          }}
          back={reset}
        />
      )}
    </div>
  );
}
