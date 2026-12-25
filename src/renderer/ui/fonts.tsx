import { useEffect, useState } from 'react';
import { PHONE } from '../../shared/phone';
import { Select } from './kit';

// Android draws the first of these with its own look-alikes, and has no others to offer
const BASE = PHONE
  ? ['Arial', 'Times New Roman', 'Courier New']
  : [
      'Arial',
      'Calibri',
      'Cambria',
      'Courier New',
      'Georgia',
      'Tahoma',
      'Times New Roman',
      'Trebuchet MS',
      'Verdana',
    ];
let found: string[] | null = null;
/** Every font on this computer, so edits can match the original. */
export function FontPick({ value, onChange }: { value: string; onChange: (f: string) => void }) {
  const [, tick] = useState(0);
  const load = async () => {
    if (found) return;
    try {
      const l = await (window as any).queryLocalFonts();
      found = [...new Set<string>(l.map((f: any) => f.family))]
        .filter((f) => !/^[@.]|symbol|wingding|webding|mdl2|emoji|marlett|icon/i.test(f))
        .sort((a, b) => a.localeCompare(b));
      tick((n) => n + 1);
    } catch {
      found = null;
    }
  };
  useEffect(() => {
    load();
  }, []);
  const list = found ?? BASE;
  return (
    <span onPointerDown={load} style={{ display: 'contents' }}>
      <Select
        label="Font"
        value={value}
        onChange={onChange}
        options={[...(list.includes(value) ? [] : [value]), ...list].map((f) => ({ value: f, label: f }))}
      />
    </span>
  );
}
const metrics = new Map<string, number>();
/** Distance from the top of a line box to its baseline, in ems, for a line height of 1.2. */
export function baselineOf(stack: string, bold?: boolean, italic?: boolean): number {
  const k = `${stack}|${bold}|${italic}`;
  if (!metrics.has(k)) {
    const g = document.createElement('canvas').getContext('2d')!;
    g.font = `${italic ? 'italic ' : ''}${bold ? 700 : 400} 200px ${stack}`;
    const m = g.measureText('Hg');
    const a = m.fontBoundingBoxAscent / 200,
      d = m.fontBoundingBoxDescent / 200;
    metrics.set(k, (1.2 - a - d) / 2 + a);
  }
  return metrics.get(k)!;
}
export function textWidth(t: string, stack: string, size: number, bold?: boolean, italic?: boolean): number {
  const g = document.createElement('canvas').getContext('2d')!;
  g.font = `${italic ? 'italic ' : ''}${bold ? 700 : 400} 100px ${stack}`;
  return (Math.max(0, ...t.split('\n').map((l) => g.measureText(l).width)) * size) / 100;
}
