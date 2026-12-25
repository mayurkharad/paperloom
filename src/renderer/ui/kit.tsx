import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';

export const cx = (...a: (string | false | undefined | null)[]) => a.filter(Boolean).join(' ');

export function Button({
  children,
  kind = 'plain',
  icon,
  className,
  ...p
}: {
  kind?: 'primary' | 'plain' | 'ghost' | 'danger';
  icon?: ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...p} className={cx('btn', kind, !children && 'only', className)}>
      {icon}
      {children}
    </button>
  );
}
export function IconButton({
  label,
  active,
  children,
  className,
  ...p
}: { label: string; active?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      {...p}
      className={cx('ib', active && 'on', className)}
    >
      {children}
    </button>
  );
}
export function Field({
  label,
  hint,
  error,
  children,
  row,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  row?: boolean;
}) {
  return (
    <label className={cx('field', row && 'row')}>
      <span className="flabel">{label}</span>
      {children}
      {error ? (
        <span className="ferr" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="fhint">{hint}</span>
      ) : null}
    </label>
  );
}
export function Group({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  const id = useId();
  return (
    <div className="field" role="group" aria-labelledby={id}>
      <span className="flabel" id={id}>
        {label}
      </span>
      {children}
      {hint && <span className="fhint">{hint}</span>}
    </div>
  );
}
export function Segmented<T extends string | number>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; title?: string }[];
  label: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          type="button"
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          title={o.title}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
export function Choice<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; title: string; text?: string }[];
  label: string;
}) {
  return (
    <div className="choice" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          <span className="dot" />
          <span>
            <b>{o.title}</b>
            {o.text && <small>{o.text}</small>}
          </span>
        </button>
      ))}
    </div>
  );
}
export function Toggle({
  checked,
  onChange,
  children,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className={cx('toggle', disabled && 'off')}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="box">
        <Check size={13} strokeWidth={3} />
      </span>
      <span>
        {children}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}
export function Select({
  value,
  onChange,
  options,
  label,
}: {
  value: string | number;
  onChange: (v: string) => void;
  options: { value: string | number; label: string }[];
  label?: string;
}) {
  return (
    <span className="select">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown size={15} />
    </span>
  );
}
/** A number box that lets people finish typing before it corrects them. */
export function Num({
  value,
  onChange,
  min = 0,
  max = 9999,
  step = 1,
  unit,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  label?: string;
}) {
  const [t, setT] = useState(String(value));
  useEffect(() => {
    if (parseFloat(t) !== value) setT(String(value)); /* eslint-disable-next-line */
  }, [value]);
  const fix = (n: number) => +Math.min(max, Math.max(min, n)).toFixed(3);
  return (
    <span className="num">
      <input
        aria-label={label}
        inputMode="decimal"
        value={t}
        onChange={(e) => {
          setT(e.target.value);
          const n = parseFloat(e.target.value.replace(',', '.'));
          if (Number.isFinite(n) && n >= min && n <= max) onChange(n);
        }}
        onBlur={() => {
          const n = parseFloat(t.replace(',', '.'));
          const v = Number.isFinite(n) ? fix(n) : value;
          setT(String(v));
          onChange(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(fix(value + (e.key === 'ArrowUp' ? step : -step)));
          }
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
      {unit && <i>{unit}</i>}
    </span>
  );
}
export function Slider({
  value,
  onChange,
  min,
  max,
  step = 1,
  label,
  show,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  label: string;
  show: (v: number) => string;
}) {
  return (
    <span className="slider">
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--p' as any]: `${((value - min) / (max - min)) * 100}%` }}
        onChange={(e) => onChange(+e.target.value)}
      />
      <output>{show(value)}</output>
    </span>
  );
}
const SWATCHES = ['#111111', '#5b6761', '#c0392b', '#d97a1f', '#1f7a4d', '#1f5fbf', '#6b3fb5', '#ffffff'];
export function Colors({
  value,
  onChange,
  label,
  none,
  swatches = SWATCHES,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  none?: boolean;
  swatches?: string[];
}) {
  return (
    <div className="colors" role="group" aria-label={label}>
      {none && (
        <button
          type="button"
          className={cx('sw none', value === 'transparent' && 'on')}
          aria-label="No color"
          title="No color"
          onClick={() => onChange('transparent')}
        />
      )}
      {swatches.map((c) => (
        <button
          type="button"
          key={c}
          className={cx('sw', value.toLowerCase() === c && 'on')}
          style={{ background: c }}
          aria-label={c}
          aria-pressed={value.toLowerCase() === c}
          onClick={() => onChange(c)}
        />
      ))}
      <label
        className={cx('sw any', value !== 'transparent' && !swatches.includes(value.toLowerCase()) && 'on')}
        title="More colors"
      >
        <input
          type="color"
          aria-label="More colors"
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#111111'}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    </div>
  );
}
export function Dialog({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={cx('modal', wide && 'wide')}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="dlg">
        <header>
          <h2 id={id}>{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={18} />
          </IconButton>
        </header>
        <div className="dbody">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  );
}
export function Menu({
  button,
  children,
  align = 'left',
  label,
}: {
  button: ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        ref.current?.querySelector('button')?.focus();
      }
    };
    addEventListener('pointerdown', out);
    addEventListener('keydown', esc);
    addEventListener('blur', out);
    return () => {
      removeEventListener('pointerdown', out);
      removeEventListener('keydown', esc);
      removeEventListener('blur', out);
    };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button
        type="button"
        className={cx('btn ghost', open && 'on')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen(!open)}
      >
        {button}
      </button>
      {open && (
        <div className={cx('pop', align)} role="menu">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
export const Item = ({
  icon,
  children,
  onClick,
  note,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick: () => void;
  note?: string;
}) => (
  <button type="button" role="menuitem" className="mi" onClick={onClick}>
    {icon}
    <span>{children}</span>
    {note && <kbd>{note}</kbd>}
  </button>
);
export function Note({ kind = 'info', children }: { kind?: 'info' | 'bad' | 'good'; children: ReactNode }) {
  return (
    <p className={cx('note', kind)} role={kind === 'bad' ? 'alert' : undefined}>
      {children}
    </p>
  );
}

/** Short messages at the bottom of the window. */
let push: (t: { text: string; bad?: boolean }) => void = () => {};
export const toast = (text: string, bad = false) => push({ text, bad });
export function Toasts() {
  const [list, set] = useState<{ id: number; text: string; bad?: boolean }[]>([]);
  useEffect(() => {
    let n = 0;
    push = (t) => {
      const id = ++n;
      set((l) => [...l.slice(-2), { id, ...t }]);
      setTimeout(() => set((l) => l.filter((x) => x.id !== id)), t.bad ? 7000 : 3500);
    };
  }, []);
  return (
    <div className="toasts" role="status">
      {list.map((t) => (
        <div key={t.id} className={cx('toast', t.bad && 'bad')}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
