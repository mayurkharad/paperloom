/** Straighten a photographed page: find its corners, undo the perspective, clean the paper. */
export type P = [number, number];
export type Quad = [P, P, P, P];
export type Look = 'color' | 'clean' | 'gray' | 'bw';
const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};
export const whole: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

/** Corners as fractions of the picture. Falls back to the whole picture when no clear sheet is visible. */
export function findPage(src: CanvasImageSource & { width: number; height: number }): Quad {
  const k = 260 / Math.max(src.width, src.height),
    W = Math.round(src.width * k),
    H = Math.round(src.height * k),
    c = canvas(W, H),
    g = c.getContext('2d', { willReadFrequently: true })!;
  g.filter = 'blur(1.6px)';
  g.drawImage(src, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data,
    l = new Uint8Array(W * H),
    hist = new Uint32Array(256);
  for (let i = 0; i < l.length; i++) {
    const r = d[i * 4],
      gr = d[i * 4 + 1],
      b = d[i * 4 + 2],
      sat = Math.max(r, gr, b) - Math.min(r, gr, b);
    l[i] = Math.max(0, (r * 3 + gr * 6 + b) / 10 - sat * 0.45);
    hist[l[i]]++;
  }
  // Otsu: the level that best separates paper from table
  let sum = 0;
  hist.forEach((v, i) => (sum += v * i));
  let sB = 0,
    wB = 0,
    best = 0,
    th = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = l.length - wB;
    if (!wF) break;
    sB += i * hist[i];
    const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
    if (v > best) {
      best = v;
      th = i;
    }
  }
  const seen = new Uint8Array(W * H);
  let big: number[] = [];
  for (let s = 0; s < l.length; s++) {
    if (seen[s] || l[s] <= th) continue;
    const q = [s];
    seen[s] = 1;
    for (let h = 0; h < q.length; h++) {
      const i = q[h],
        x = i % W,
        y = (i / W) | 0;
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ])
        if (nx >= 0 && ny >= 0 && nx < W && ny < H) {
          const j = ny * W + nx;
          if (!seen[j] && l[j] > th) {
            seen[j] = 1;
            q.push(j);
          }
        }
    }
    if (q.length > big.length) big = q;
  }
  if (big.length < W * H * 0.15) return whole;
  const pts = big.map((i): P => [i % W, (i / W) | 0]);
  const hull = convex(pts);
  if (hull.length < 4) return whole;
  let area = 0,
    quad: P[] = hull.slice(0, 4);
  const step = Math.max(1, Math.ceil(hull.length / 44)),
    h2 = hull.filter((_, i) => i % step === 0);
  for (let a = 0; a < h2.length; a++)
    for (let b = a + 1; b < h2.length; b++)
      for (let e = b + 1; e < h2.length; e++)
        for (let f = e + 1; f < h2.length; f++) {
          const s =
            Math.abs(
              (h2[a][0] - h2[e][0]) * (h2[b][1] - h2[f][1]) - (h2[b][0] - h2[f][0]) * (h2[a][1] - h2[e][1]),
            ) / 2;
          if (s > area) {
            area = s;
            quad = [h2[a], h2[b], h2[e], h2[f]];
          }
        }
  // a real sheet nearly fills its own four-corner outline
  if (area < W * H * 0.18 || big.length / area < 0.72) return whole;
  const cx = quad.reduce((s, p) => s + p[0], 0) / 4,
    cy = quad.reduce((s, p) => s + p[1], 0) / 4;
  const o = [...quad].sort((p, q) => Math.atan2(p[1] - cy, p[0] - cx) - Math.atan2(q[1] - cy, q[0] - cx));
  const s0 = o.reduce((bi, p, i) => (p[0] + p[1] < o[bi][0] + o[bi][1] ? i : bi), 0);
  return [0, 1, 2, 3].map((i): P => {
    const p = o[(s0 + i) % 4];
    return [Math.min(1, Math.max(0, p[0] / (W - 1))), Math.min(1, Math.max(0, p[1] / (H - 1)))];
  }) as Quad;
}
function convex(p: P[]): P[] {
  const s = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (l: P[]) => {
    const h: P[] = [];
    for (const q of l) {
      while (h.length > 1 && cr(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(s), ...half(s.reverse())];
}

function homography(q: P[], W: number, H: number): number[] {
  const to: P[] = [
      [0, 0],
      [W, 0],
      [W, H],
      [0, H],
    ],
    A: number[][] = [];
  to.forEach(([x, y], i) => {
    const [u, v] = q[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let i = 0; i < 8; i++) {
    let m = i;
    for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]];
    for (let r = 0; r < 8; r++)
      if (r !== i) {
        const f = A[r][i] / A[i][i];
        for (let c = i; c < 9; c++) A[r][c] -= f * A[i][c];
      }
  }
  return [...A.map((r, i) => r[8] / r[i]), 1];
}
export function straighten(
  src: CanvasImageSource & { width: number; height: number },
  quad: Quad,
  look: Look,
  turn: number,
  max = 2480,
): HTMLCanvasElement {
  const sw = src.width,
    sh = src.height,
    q = quad.map(([x, y]): P => [x * sw, y * sh]),
    len = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.max(len(q[0], q[1]), len(q[3], q[2])),
    H = Math.max(len(q[0], q[3]), len(q[1], q[2]));
  const k = Math.min(1, max / Math.max(W, H));
  W = Math.max(8, Math.round(W * k));
  H = Math.max(8, Math.round(H * k));
  const full = quad.every(
    (p, i) => Math.abs(p[0] - whole[i][0]) < 0.002 && Math.abs(p[1] - whole[i][1]) < 0.002,
  );
  const out = canvas(W, H),
    og = out.getContext('2d', { willReadFrequently: true })!;
  if (full) {
    og.imageSmoothingQuality = 'high';
    og.drawImage(src, 0, 0, W, H);
  } else {
    const pre = canvas(sw * Math.min(1, k * 1.4), sh * Math.min(1, k * 1.4)),
      pg = pre.getContext('2d', { willReadFrequently: true })!;
    pg.imageSmoothingQuality = 'high';
    pg.drawImage(src, 0, 0, pre.width, pre.height);
    const s = pg.getImageData(0, 0, pre.width, pre.height),
      pw = pre.width,
      ph = pre.height,
      m = homography(
        quad.map(([x, y]): P => [x * pw, y * ph]),
        W,
        H,
      ),
      o = og.createImageData(W, H),
      D = o.data,
      S = s.data;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const z = m[6] * x + m[7] * y + 1,
          u = Math.min(pw - 1.001, Math.max(0, (m[0] * x + m[1] * y + m[2]) / z)),
          v = Math.min(ph - 1.001, Math.max(0, (m[3] * x + m[4] * y + m[5]) / z)),
          x0 = u | 0,
          y0 = v | 0,
          fx = u - x0,
          fy = v - y0,
          a = (y0 * pw + x0) * 4,
          b = a + pw * 4,
          i = (y * W + x) * 4;
        for (let c = 0; c < 3; c++)
          D[i + c] =
            (S[a + c] * (1 - fx) + S[a + 4 + c] * fx) * (1 - fy) +
            (S[b + c] * (1 - fx) + S[b + 4 + c] * fx) * fy;
        D[i + 3] = 255;
      }
    og.putImageData(o, 0, 0);
  }
  if (look !== 'color') enhance(out, look);
  const t = ((turn % 360) + 360) % 360;
  if (!t) return out;
  const r = canvas(t % 180 ? H : W, t % 180 ? W : H),
    rg = r.getContext('2d')!;
  rg.translate(r.width / 2, r.height / 2);
  rg.rotate((t * Math.PI) / 180);
  rg.drawImage(out, -W / 2, -H / 2);
  return r;
}
/** Even out shadows by dividing by the local paper brightness. */
function enhance(c: HTMLCanvasElement, look: Look) {
  const { width: W, height: H } = c,
    g = c.getContext('2d', { willReadFrequently: true })!,
    im = g.getImageData(0, 0, W, H),
    d = im.data;
  const n = 28,
    w = Math.max(2, Math.ceil(W / n)),
    h = Math.max(2, Math.ceil(H / n)),
    bg = [0, 1, 2].map(() => new Float32Array(w * h));
  for (let gy = 0; gy < h; gy++)
    for (let gx = 0; gx < w; gx++) {
      const v: number[][] = [[], [], []];
      for (let y = gy * n; y < Math.min(H, (gy + 1) * n); y += 3)
        for (let x = gx * n; x < Math.min(W, (gx + 1) * n); x += 3) {
          const i = (y * W + x) * 4;
          v[0].push(d[i]);
          v[1].push(d[i + 1]);
          v[2].push(d[i + 2]);
        }
      for (let k = 0; k < 3; k++) {
        v[k].sort((a, b) => a - b);
        bg[k][gy * w + gx] = v[k][(v[k].length * 0.88) | 0] ?? 255;
      }
    }
  for (let k = 0; k < 3; k++) {
    let a = bg[k];
    for (let pass = 0; pass < 2; pass++) {
      const o = new Float32Array(a.length);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          let m = 0,
            s = 0,
            t = 0;
          for (let dy = -2; dy <= 2; dy++)
            for (let dx = -2; dx <= 2; dx++) {
              const q = a[Math.min(h - 1, Math.max(0, y + dy)) * w + Math.min(w - 1, Math.max(0, x + dx))];
              m = Math.max(m, q);
              s += q;
              t++;
            }
          o[y * w + x] = pass ? s / t : m * 0.7 + (s / t) * 0.3;
        }
      a = o;
    }
    bg[k] = a;
  }
  for (let y = 0; y < H; y++) {
    const fy = Math.min(h - 1.001, Math.max(0, y / n - 0.5)),
      y0 = fy | 0,
      ty = fy - y0,
      y1 = Math.min(h - 1, y0 + 1);
    for (let x = 0; x < W; x++) {
      const fx = Math.min(w - 1.001, Math.max(0, x / n - 0.5)),
        x0 = fx | 0,
        tx = fx - x0,
        x1 = Math.min(w - 1, x0 + 1),
        i = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) {
        const b = bg[k],
          p =
            (b[y0 * w + x0] * (1 - tx) + b[y0 * w + x1] * tx) * (1 - ty) +
            (b[y1 * w + x0] * (1 - tx) + b[y1 * w + x1] * tx) * ty;
        let v = (d[i + k] / Math.max(40, p)) * 255;
        v = (v - 24) * 1.18;
        d[i + k] = v > 244 ? 255 : v;
      }
      if (look !== 'clean') {
        let v = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
        if (look === 'bw') v = v < 176 ? Math.max(0, (v - 120) * 1.2) : 255;
        d[i] = d[i + 1] = d[i + 2] = v;
      }
    }
  }
  g.putImageData(im, 0, 0);
}
