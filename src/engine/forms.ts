import fs from 'node:fs';
import { PDFDocument, PDFName, PDFString, TextAlignment, StandardFonts, rgb, degrees } from 'pdf-lib';
import { mupdf, openPath, openBytes, readBytes, saveBytes, savePath, pageGeometry, UserError } from './mu.ts';

export type Field = {
  name: string;
  type: 'text' | 'multiline' | 'checkbox' | 'radio' | 'dropdown' | 'list' | 'signature' | 'button';
  page: number;
  rect: number[];
  value: string;
  checked?: boolean;
  options?: string[];
  readOnly?: boolean;
  required?: boolean;
  index: number;
  maxLen?: number;
};

export function readFields({ path }: { path: string }): Field[] {
  const doc = openPath(path);
  const out: Field[] = [];
  for (let p = 0; p < doc.countPages(); p++) {
    doc
      .loadPage(p)
      .getWidgets()
      .forEach((w, index) => {
        const t = w.getFieldType();
        const flags = w.getFieldFlags();
        const type: Field['type'] = w.isCheckbox()
          ? 'checkbox'
          : w.isRadioButton()
            ? 'radio'
            : w.isPushButton()
              ? 'button'
              : w.isComboBox()
                ? 'dropdown'
                : w.isListBox()
                  ? 'list'
                  : t === 'signature'
                    ? 'signature'
                    : w.isMultiline()
                      ? 'multiline'
                      : 'text';
        const value = w.getValue() ?? '';
        const as = w.getObject().get('AS').toString();
        out.push({
          name: w.getName(),
          type,
          page: p,
          rect: w.getBounds() as any,
          value,
          checked: type === 'checkbox' || type === 'radio' ? as !== '/Off' && as !== 'null' : undefined,
          options: w.isChoice() ? w.getOptions() : undefined,
          readOnly: !!(flags & 1),
          required: !!(flags & 2),
          index,
          maxLen: type === 'text' ? w.getMaxLen() || undefined : undefined,
        });
      });
  }
  return out;
}

/** Drawn looks for answers in scripts the built-in PDF fonts lack. Page `from` of the sheet file is exactly the size of the field. */
export type Looks = { overlayPath: string | null; map: { page: number; index: number; from: number }[] };

export function fillFields({
  path,
  output,
  values,
  flatten,
  looks,
}: {
  looks?: Looks;
  path: string;
  output: string;
  values: { page: number; index: number; value?: string; checked?: boolean }[];
  flatten: boolean;
}) {
  const doc = openPath(path);
  const root = doc.getTrailer().get('Root', 'AcroForm');
  if (root.isDictionary()) root.delete('XFA');
  const byPage = new Map<number, typeof values>();
  for (const v of values) byPage.set(v.page, [...(byPage.get(v.page) ?? []), v]);
  for (const [p, vs] of byPage) {
    const page = doc.loadPage(p);
    const ws = page.getWidgets();
    for (const v of vs) {
      const w = ws[v.index];
      if (!w) continue;
      if (w.isCheckbox() || w.isRadioButton()) {
        const as = w.getObject().get('AS').toString();
        const on = as !== '/Off' && as !== 'null';
        if (v.checked !== undefined && v.checked !== on && !(w.isRadioButton() && !v.checked)) w.toggle();
      } else if (w.isChoice()) w.setChoiceValue(v.value ?? '');
      else if (w.isText()) w.setTextValue(v.value ?? '');
      w.update();
    }
    page.update();
  }
  if (looks?.overlayPath) {
    const src = openPath(looks.overlayPath),
      graft = doc.newGraftMap();
    for (const { page: p, index, from } of looks.map) {
      const page = doc.loadPage(p),
        w = page.getWidgets()[index];
      if (!w) continue;
      const so = src.loadPage(from).getObject(),
        g = pageGeometry(src.loadPage(from)),
        turn = pageGeometry(page).rotate;
      const buf = new mupdf.Buffer(),
        c = so.get('Contents');
      buf.write('/Tx BMC\nq\n');
      if (c.isArray())
        for (let i = 0; i < c.length; i++) {
          buf.writeBuffer(c.get(i).readStream());
          buf.write('\n');
        }
      else buf.writeBuffer(c.readStream());
      buf.write('\nQ\n');
      const bc = w.getObject().get('MK', 'BC'),
        rgb = bc.isArray() ? Array.from({ length: bc.length }, (_, i) => bc.get(i).asNumber()) : [];
      if (rgb.length === 1 || rgb.length === 3) {
        const bw = w.getObject().get('BS', 'W'),
          t = bw.isNumber() ? bw.asNumber() : 1;
        if (t > 0)
          buf.write(
            `q ${rgb.join(' ')} ${rgb.length === 1 ? 'G' : 'RG'} ${t} w ${g.box[0] + t / 2} ${g.box[1] + t / 2} ${g.width - t} ${g.height - t} re S Q\n`,
          );
      }
      buf.write('EMC\n');
      const ref = doc.addStream(buf, {}),
        res = so.getInheritable('Resources');
      ref.put('Type', doc.newName('XObject'));
      ref.put('Subtype', doc.newName('Form'));
      ref.put('BBox', g.box);
      ref.put('Resources', res.isNull() ? doc.newDictionary() : graft.graftObject(res));
      if (turn) {
        const a = (turn * Math.PI) / 180;
        ref.put(
          'Matrix',
          [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0].map((n) => Math.round(n)),
        );
      }
      const ap = doc.newDictionary();
      ap.put('N', ref);
      w.getObject().put('AP', ap);
    }
  }
  if (flatten) doc.bake(false, true);
  savePath(doc, output);
}

export type NewField = {
  type: 'text' | 'multiline' | 'checkbox' | 'radio' | 'dropdown' | 'signature';
  name: string;
  page: number;
  rect: number[];
  options?: string[];
  required?: boolean;
  fontSize?: number;
  group?: string;
  value?: string;
};

/** Add interactive fields. Rectangles are displayed page points from the top-left. */
export async function addFields({
  path,
  output,
  fields,
}: {
  path: string;
  output: string;
  fields: NewField[];
}) {
  if (!fields.length) throw new UserError('empty', 'Add at least one field first.');
  const mu = openPath(path);
  const geo = Array.from({ length: mu.countPages() }, (_, i) => pageGeometry(mu.loadPage(i)));
  const doc = await PDFDocument.load(saveBytes(mu, 'garbage=1,compress,encrypt=none'), {
    updateMetadata: false,
  });
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const taken = new Set(form.getFields().map((f) => f.getName()));
  const unique = (n: string) => {
    let k = n.trim().replace(/\./g, ' ') || 'Field',
      i = 2;
    while (taken.has(k)) k = `${n} ${i++}`;
    taken.add(k);
    return k;
  };
  const radios = new Map<string, ReturnType<typeof form.createRadioGroup>>();
  for (const f of fields) {
    const page = doc.getPage(f.page);
    const g = geo[f.page];
    const [x0, y0, x1, y1] = g.box;
    const [a, b, c, d] = f.rect;
    // displayed rectangle to user space
    const R =
      g.rotate === 90
        ? [x0 + b, y0 + a, x0 + d, y0 + c]
        : g.rotate === 180
          ? [x1 - c, y0 + b, x1 - a, y0 + d]
          : g.rotate === 270
            ? [x1 - d, y1 - c, x1 - b, y1 - a]
            : [x0 + a, y1 - d, x0 + c, y1 - b];
    const w = R[2] - R[0],
      h = R[3] - R[1];
    const box = {
      x: R[0],
      y: R[1],
      width: w,
      height: h,
      borderWidth: 0.75,
      borderColor: rgb(0.45, 0.52, 0.5),
      backgroundColor: rgb(1, 1, 1),
      font,
      ...(g.rotate ? { rotate: degrees(g.rotate) } : {}),
    };
    if (g.rotate === 90) {
      box.x = R[2];
      box.width = h;
      box.height = w;
    } else if (g.rotate === 180) {
      box.x = R[2];
      box.y = R[3];
    } else if (g.rotate === 270) {
      box.y = R[3];
      box.width = h;
      box.height = w;
    }
    if (f.type === 'text' || f.type === 'multiline') {
      const t = form.createTextField(unique(f.name));
      if (f.type === 'multiline') t.enableMultiline();
      if (f.value) t.setText(f.value);
      t.addToPage(page, box);
      t.setFontSize(f.fontSize ?? (f.type === 'multiline' ? 11 : Math.max(6, Math.min(12, (d - b) * 0.6))));
      t.setAlignment(TextAlignment.Left);
      if (f.required) t.enableRequired();
    } else if (f.type === 'checkbox') {
      const t = form.createCheckBox(unique(f.name));
      t.addToPage(page, box);
      if (f.required) t.enableRequired();
    } else if (f.type === 'radio') {
      const group = f.group || f.name;
      let r = radios.get(group);
      if (!r) {
        r = form.createRadioGroup(unique(group));
        radios.set(group, r);
        if (f.required) r.enableRequired();
      }
      const opts = new Set(r.getOptions());
      let o = f.name || 'Option',
        i = 2;
      while (opts.has(o)) o = `${f.name} ${i++}`;
      r.addOptionToPage(o, page, box);
    } else if (f.type === 'dropdown') {
      const t = form.createDropdown(unique(f.name));
      t.setOptions(f.options?.length ? f.options : ['Option 1', 'Option 2']);
      t.addToPage(page, box);
      t.setFontSize(f.fontSize ?? Math.max(6, Math.min(12, (d - b) * 0.6)));
      if (f.required) t.enableRequired();
    } else if (f.type === 'signature') {
      const ctx = doc.context;
      const widget = ctx.register(
        ctx.obj({
          Type: 'Annot',
          Subtype: 'Widget',
          FT: 'Sig',
          T: PDFString.of(unique(f.name)),
          Rect: R,
          F: 4,
          P: page.ref,
          MK: { BC: [0.45, 0.52, 0.5] },
          BS: { W: 0.75, S: 'S' },
        } as any),
      );
      page.node.addAnnot(widget);
      (form.acroForm.dict.lookup(PDFName.of('Fields')) as any).push(widget);
    }
  }
  fs.writeFileSync(output, await doc.save({ updateFieldAppearances: true }));
}

/** Suggest fields from blank lines, boxes and tick squares already drawn on the page. */
export async function detectFields({ path }: { path: string }): Promise<NewField[]> {
  const { analyse } = await import('./layout.ts');
  const doc = openPath(path);
  const pages = analyse(doc, { looseTables: false });
  const out: NewField[] = [];
  const hits = (r: number[], page: number) =>
    out.some(
      (o) =>
        o.page === page &&
        r[0] < o.rect[2] - 1 &&
        r[2] > o.rect[0] + 1 &&
        r[1] < o.rect[3] - 1 &&
        r[3] > o.rect[1] + 1,
    );
  for (const p of pages) {
    const label = (r: number[], after = false) => {
      const cy = (r[1] + r[3]) / 2;
      const cand = p.lines.filter(
        (l) =>
          l.upright &&
          (after ? l.x0 >= r[2] - 2 && l.x0 - r[2] < 40 : l.x1 <= r[0] + 6 && r[0] - l.x1 < 160) &&
          Math.abs((l.y0 + l.y1) / 2 - cy) < 12,
      );
      const best =
        cand.sort((a, b) => (after ? a.x0 - b.x0 : b.x1 - a.x1))[0] ??
        p.lines
          .filter((l) => l.upright && l.y1 <= r[1] + 6 && r[1] - l.y1 < 18 && l.x0 < r[2] && l.x1 > r[0])
          .sort((a, b) => b.y1 - a.y1)[0];
      return (
        (best?.text ?? '')
          .replace(/[_.…:*]+\s*$/, '')
          .replace(/_{3,}.*/, '')
          .trim()
          .slice(0, 40) || 'Field'
      );
    };
    const empty = (r: number[]) =>
      !p.lines.some(
        (l) =>
          l.text.replace(/[_\s.…]/g, '') &&
          l.x0 < r[2] - 2 &&
          l.x1 > r[0] + 2 &&
          l.y0 < r[3] - 3 &&
          l.y1 > r[1] + 3,
      );
    const add = (type: NewField['type'], r: number[], name: string) => {
      if (!hits(r, p.index) && empty(r))
        out.push({ type, page: p.index, rect: r.map((n) => Math.round(n * 10) / 10), name });
    };
    // underscores typed as a blank
    for (const l of p.lines)
      for (const m of l.text.matchAll(/_{4,}|[.…]{12,}/g)) {
        const a = l.xs[m.index!],
          b = l.xe[m.index! + m[0].length - 1];
        const before = l.text
          .slice(0, m.index!)
          .replace(/[_\s:]+$/, '')
          .split(/_{3,}/)
          .pop()!
          .trim();
        const r = [a, l.base - l.size * 1.05, b, l.base + 2.5];
        if (!hits(r, p.index))
          out.push({
            type: /sign/i.test(before) ? 'signature' : 'text',
            page: p.index,
            rect: r.map((n) => Math.round(n * 10) / 10),
            name: before.slice(-40) || label(r),
          });
      }
    const hs = p.rules.filter((r) => r.y0 === r.y1),
      vs = p.rules.filter((r) => r.y0 !== r.y1);
    // closed boxes drawn from four rules
    for (const t of hs)
      for (const b of hs) {
        const h = b.y0 - t.y0,
          w = t.x1 - t.x0;
        if (h < 7 || h > 140 || Math.abs(t.x0 - b.x0) > 2 || Math.abs(t.x1 - b.x1) > 2) continue;
        const side = (x: number) =>
          vs.some((v) => Math.abs(v.x0 - x) < 2 && v.y0 <= t.y0 + 2 && v.y1 >= b.y0 - 2);
        if (!side(t.x0) || !side(t.x1)) continue;
        const r = [t.x0 + 0.5, t.y0 + 0.5, t.x1 - 0.5, b.y0 - 0.5];
        if (w < 20 && Math.abs(w - h) < 4) add('checkbox', r, label(r, true));
        else if (w >= 36) {
          const name = label(r);
          add(/sign/i.test(name) ? 'signature' : h > 34 ? 'multiline' : 'text', r, name);
        }
      }
    // ruled blanks: a lone line with a label nearby
    for (const h of hs) {
      const w = h.x1 - h.x0;
      if (
        w < 45 ||
        w > p.width * 0.8 ||
        vs.some((v) => v.y0 <= h.y0 + 2 && v.y1 >= h.y0 - 2 && v.x0 >= h.x0 - 2 && v.x0 <= h.x1 + 2)
      )
        continue;
      const r = [h.x0, h.y0 - 15, h.x1, h.y0 - 0.5];
      const name = label(r);
      if (name === 'Field') continue;
      add(/sign/i.test(name) ? 'signature' : 'text', r, name);
    }
    // ballot box characters
    for (const l of p.lines)
      for (const m of l.text.matchAll(/[☐□◻❑❏]/g)) {
        const a = l.xs[m.index!],
          b = l.xe[m.index!];
        const s = Math.max(b - a, l.size * 0.8);
        add(
          'checkbox',
          [a, l.base - s * 0.85, a + s, l.base + s * 0.15],
          l.text
            .slice(m.index! + 1)
            .trim()
            .slice(0, 40) || 'Tick',
        );
        if (!hits([a, l.base - s, a + s, l.base], p.index))
          out.push({
            type: 'checkbox',
            page: p.index,
            rect: [a, l.base - s * 0.85, a + s, l.base + s * 0.15],
            name:
              l.text
                .slice(m.index! + 1)
                .trim()
                .slice(0, 40) || 'Tick',
          });
      }
  }
  return out;
}
export { mupdf, openBytes, readBytes };
