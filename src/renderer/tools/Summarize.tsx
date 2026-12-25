import { DEVICE, PHONE } from '../../shared/phone';
import { useEffect, useRef, useState } from 'react';
import { Copy, KeyRound, Save, Send, Sparkles } from 'lucide-react';
import { stem } from '../../shared/tools';
import { AppError, call, on, plural, uid, type Result } from '../api';
import { useApp } from '../context';
import { Button, cx, Group, IconButton, Note, Segmented, toast } from '../ui/kit';
import { Frame, Single, type Ctx } from './core';

type Sum = {
  points: { text: string; page: number }[];
  headings: { text: string; page: number; level: number }[];
  terms: string[];
  words: number;
};
/** Small, safe Markdown: headings, bullets, bold and page links only. */
function Md({ text, go }: { text: string; go: (p: number) => void }) {
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*|\[p\. ?\d+(?:[-–, ]+(?:p\. ?)?\d+)*\])/g).map((t, i) =>
      /^\*\*/.test(t) ? (
        <b key={i}>{t.slice(2, -2)}</b>
      ) : /^\[p/.test(t) ? (
        <span key={i}>
          {(t.match(/\d+/g) ?? []).map((n) => (
            <button type="button" className="pref" key={n} onClick={() => go(+n)}>
              p. {n}
            </button>
          ))}
        </span>
      ) : (
        t
      ),
    );
  return (
    <div className="md">
      {text.split('\n').map((l, i) => {
        const h = /^(#{1,4})\s+(.*)/.exec(l),
          b = /^(\s*)(?:[-*•]|\d+\.)\s+(.*)/.exec(l);
        return h ? (
          <h3 key={i}>{inline(h[2])}</h3>
        ) : b ? (
          <p key={i} className="li" style={{ marginLeft: b[1].length * 6 }}>
            {inline(b[2])}
          </p>
        ) : l.trim() ? (
          <p key={i}>{inline(l)}</p>
        ) : null;
      })}
    </div>
  );
}
export function Summarize({ c }: { c: Ctx }) {
  const app = useApp(),
    f = c.files[0],
    o = c.o,
    ai = o.by === 'claude' && app.settings.hasAiKey;
  const [sum, setSum] = useState<Sum | null>(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('');
  const [talk, setTalk] = useState<
    { id: string; q?: string; text: string; note?: string; error?: string; done?: boolean }[]
  >([]);
  const [q, setQ] = useState('');
  const id = useRef('');
  const end = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      on('ai-text', (i: string, t: string) =>
        setTalk((l) => l.map((x) => (x.id === i ? { ...x, text: x.text + t } : x))),
      ),
    [],
  );
  useEffect(() => {
    setSum(null);
    setTalk([]);
    setErr('');
    return () => {
      if (id.current) {
        call('cancel', id.current);
        call('stop-ai', id.current);
      }
    };
  }, [f?.path]);
  const go = (p: number) => app.openDocs([f.path], p);
  const local = async () => {
    setBusy(true);
    setErr('');
    id.current = uid();
    try {
      const r = await call<Result>('run', id.current, 'summarize', [{ path: f.path, password: f.password }], {
        length: o.length,
      });
      if (r.errors.length) setErr(r.errors[0].message);
      else setSum(r.data);
    } catch (e: any) {
      if (e.code !== 'cancelled') setErr(e.message);
    }
    setBusy(false);
  };
  const ask = async (question?: string) => {
    const me = (id.current = uid());
    setBusy(true);
    setErr('');
    setTalk((l) => [...l, { id: me, q: question, text: '' }]);
    setTimeout(() => end.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    try {
      const r = await call<{ text: string; note?: string }>('ask-ai', me, {
        path: f.work,
        kind: o.length,
        question,
      });
      setTalk((l) => l.map((x) => (x.id === me ? { ...x, text: r.text, note: r.note, done: true } : x)));
    } catch (e: any) {
      setTalk((l) =>
        l.map((x) =>
          x.id === me
            ? { ...x, done: true, error: (e as AppError).code === 'cancelled' ? 'Stopped.' : e.message }
            : x,
        ),
      );
    }
    setBusy(false);
  };
  const plain = () =>
    ai
      ? talk.map((t) => `${t.q ? `## ${t.q}\n\n` : ''}${t.text}`).join('\n\n')
      : sum
        ? `# ${stem(f.name)}\n\n${sum.points.map((p) => `- ${p.text} (p. ${p.page + 1})`).join('\n')}${sum.headings.length ? `\n\n## Sections\n\n${sum.headings.map((h) => `- ${h.text} (p. ${h.page + 1})`).join('\n')}` : ''}`
        : '';
  const has = ai ? talk.some((t) => t.text) : !!sum;
  return (
    <Frame
      c={c}
      verb={busy ? 'Stop' : ai ? 'Summarize with Claude' : undefined}
      onRun={() => {
        if (busy) {
          call(ai ? 'stop-ai' : 'cancel', id.current);
          return;
        }
        ai ? ask() : local();
      }}
      side={
        f?.state === 'ok' && (
          <>
            {app.settings.hasAiKey && (
              <Group label="Made by">
                <Segmented
                  label="Made by"
                  value={o.by ?? 'here'}
                  onChange={(by) => c.set({ by })}
                  options={[
                    { value: 'here', label: 'This computer' },
                    { value: 'claude', label: 'Claude' },
                  ]}
                />
              </Group>
            )}
            <Group label="Length">
              <Segmented
                label="Length"
                value={o.length}
                onChange={(length) => c.set({ length })}
                options={[
                  { value: 'short', label: 'Short' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'long', label: 'Long' },
                ]}
              />
            </Group>
            <p className="fhint">
              {ai
                ? 'The text of this PDF is sent to Anthropic, using your own key and paid by your Claude account.'
                : `Picks the most important sentences exactly as they are written. Nothing leaves this ${DEVICE}.`}
            </p>
            {has && (
              <div className="two">
                <Button
                  icon={<Copy size={15} />}
                  onClick={() => navigator.clipboard.writeText(plain()).then(() => toast('Copied.'))}
                >
                  Copy
                </Button>
                <Button
                  icon={<Save size={15} />}
                  onClick={async () => {
                    try {
                      if (await call('save-text', plain(), `${stem(f.name)}-summary.md`, 'md'))
                        toast('Saved.');
                    } catch (e: any) {
                      toast(e.message, true);
                    }
                  }}
                >
                  Save
                </Button>
              </div>
            )}
            {!PHONE && !app.settings.hasAiKey && (
              <div className="sealbox">
                <b>
                  <Sparkles size={15} /> Want to ask questions?
                </b>
                <p className="fhint">
                  Add your own Claude API key to get written summaries and answers about a document.
                </p>
                <Button icon={<KeyRound size={15} />} onClick={app.openSettings}>
                  Open Settings
                </Button>
              </div>
            )}
          </>
        )
      }
    >
      <Single c={c}>
        {(f) => (
          <div className="reading">
            <article>
              <h1>{stem(f.name)}</h1>
              <p className="meta">
                {plural(f.pages, 'page')}
                {sum && !ai ? `, about ${sum.words.toLocaleString()} words` : ''}
              </p>
              {err && <Note kind="bad">{err}</Note>}
              {!ai &&
                (sum ? (
                  <>
                    <h2>Key points</h2>
                    <ul className="points">
                      {sum.points.map((p, i) => (
                        <li key={i}>
                          {p.text}{' '}
                          <button
                            type="button"
                            className="pref"
                            title={`Open page ${p.page + 1}`}
                            onClick={() => go(p.page + 1)}
                          >
                            p. {p.page + 1}
                          </button>
                        </li>
                      ))}
                    </ul>
                    {sum.headings.length > 1 && (
                      <>
                        <h2>Sections</h2>
                        <ul className="secs">
                          {sum.headings.map((h, i) => (
                            <li key={i} style={{ paddingLeft: (h.level - 1) * 16 }}>
                              <button type="button" onClick={() => go(h.page + 1)}>
                                {h.text}
                                <span>{h.page + 1}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    {sum.terms.length > 0 && (
                      <>
                        <h2>Words that come up most</h2>
                        <div className="chips">
                          {sum.terms.map((t) => (
                            <span className="chip" key={t}>
                              {t}
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  !err && (
                    <p className="empty">
                      {busy ? (
                        <>
                          <span className="spin small" /> Reading the document…
                        </>
                      ) : (
                        'Press Summarize to pull out the key points, each with a link to its page.'
                      )}
                    </p>
                  )
                ))}
              {ai && (
                <>
                  {!talk.length && (
                    <p className="empty">Press the button for a summary, or ask a question below.</p>
                  )}
                  {talk.map((t) => (
                    <section key={t.id} className="turn">
                      {t.q && <h2>{t.q}</h2>}
                      {t.text && <Md text={t.text} go={go} />}
                      {!t.done && (
                        <p className={cx('empty')}>
                          <span className="spin small" /> {t.text ? 'Writing…' : 'Reading the document…'}
                        </p>
                      )}
                      {t.note && <Note>{t.note}</Note>}
                      {t.error && <Note kind="bad">{t.error}</Note>}
                    </section>
                  ))}
                  <div ref={end} />
                </>
              )}
            </article>
            {ai && (
              <form
                className="ask"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (q.trim() && !busy) {
                    ask(q.trim());
                    setQ('');
                  }
                }}
              >
                <input
                  type="text"
                  value={q}
                  aria-label="Ask about this document"
                  placeholder="Ask about this document"
                  onChange={(e) => setQ(e.target.value)}
                />
                <IconButton type="submit" label="Ask" disabled={!q.trim() || busy}>
                  <Send size={17} />
                </IconButton>
              </form>
            )}
          </div>
        )}
      </Single>
    </Frame>
  );
}
