import { useState } from 'react';
import { ArrowLeft, Settings2, X } from 'lucide-react';
import { TabIcon, type BarProps } from '../renderer/TabBar';
import { Mark } from '../renderer/ui/icons';
import { cx, Dialog, IconButton } from '../renderer/ui/kit';

export * from '../renderer/TabBar';

/** On a phone one thing shows at a time: its name, the way back, and a count of what else is open. */
export function TabBar({ tabs, active, show, close, back, openSettings }: BarProps) {
  const [list, setList] = useState(false);
  const cur = tabs.find((t) => t.id === active)!;
  const open = tabs.filter((t) => t.kind === 'doc' || t.kind === 'tool');
  return (
    <nav className="topbar" aria-label="Navigation">
      {cur.kind === 'home' ? (
        <>
          <Mark size={28} />
          <b className="barname">Paperloom</b>
        </>
      ) : (
        <>
          <IconButton label="Back" onClick={back}>
            <ArrowLeft size={22} />
          </IconButton>
          <b>{cur.title}</b>
        </>
      )}
      <span className="grow" />
      {open.length > (cur.kind === 'home' || cur.kind === 'settings' ? 0 : 1) && (
        <button
          type="button"
          className="barcount"
          aria-label={`${open.length} open`}
          onClick={() => setList(true)}
        >
          {open.length}
        </button>
      )}
      {cur.kind === 'home' && (
        <IconButton label="Settings" onClick={openSettings}>
          <Settings2 size={21} />
        </IconButton>
      )}
      {list && (
        <Dialog title="Open now" onClose={() => setList(false)}>
          <ul className="openlist">
            {open.map((t) => (
              <li key={t.id} className={cx(t.id === active && 'on')}>
                <button
                  type="button"
                  onClick={() => {
                    show(t.id);
                    setList(false);
                  }}
                >
                  <TabIcon t={t} />
                  <span>{t.title}</span>
                </button>
                <IconButton
                  label={`Close ${t.title}`}
                  onClick={() => {
                    close(t.id);
                    if (open.length < 2) setList(false);
                  }}
                >
                  <X size={18} />
                </IconButton>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </nav>
  );
}
