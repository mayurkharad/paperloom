/** The few parts of Node's path module the engine uses, for paths with forward slashes. */
const clean = (p: string) => {
  const out: string[] = [];
  for (const s of p.split('/')) {
    if (s === '..') out.pop();
    else if (s && s !== '.') out.push(s);
  }
  return (p.startsWith('/') ? '/' : '') + out.join('/') || '.';
};
export const sep = '/';
export const join = (...p: string[]) => clean(p.filter(Boolean).join('/'));
export const resolve = (...p: string[]) => {
  let r = '';
  for (const x of p) r = x.startsWith('/') ? x : `${r}/${x}`;
  return clean(r.startsWith('/') ? r : `/${r}`);
};
export const basename = (p: string, ext = '') => {
  const b = p.replace(/\/+$/, '').split('/').pop() ?? '';
  return ext && b.endsWith(ext) ? b.slice(0, -ext.length) : b;
};
export const dirname = (p: string) =>
  p.replace(/\/+$/, '').replace(/\/?[^/]*$/, '') || (p.startsWith('/') ? '/' : '.');
export const extname = (p: string) => /[^/](\.[^./]*)$/.exec(p)?.[1] ?? '';
export default { sep, join, resolve, basename, dirname, extname };
