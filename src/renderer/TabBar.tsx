import { Plus, Settings2, X } from 'lucide-react';
import type { ToolName } from './context';
import { Mark, ToolIcon } from './ui/icons';
import { cx, IconButton } from './ui/kit';

export type Tab = {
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
export type BarProps = {
  tabs: Tab[];
  active: string;
  show: (id: string) => void;
  close: (id: string) => void;
  back: () => void;
  pick: () => void;
  openSettings: () => void;
};
export const TabIcon = ({ t }: { t: Tab }) =>
  t.kind === 'doc' ? (
    <ToolIcon id="view" size={20} />
  ) : t.kind === 'settings' ? (
    <Settings2 size={15} />
  ) : (
    <ToolIcon id={t.tool!} size={20} />
  );

export function TabBar({ tabs, active, show, close, pick, openSettings }: BarProps) {
  return (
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
              <TabIcon t={t} />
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
      <IconButton label="Settings" className="tabset" active={active === 'settings'} onClick={openSettings}>
        <Settings2 size={17} />
      </IconButton>
    </nav>
  );
}
