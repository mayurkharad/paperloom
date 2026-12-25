/** Addresses the Android side answers. Paths travel as base64url so any file name is safe in them. */
export const code = (s: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const fileAt = (p: string) => `/~file/${code(p)}/x`;
export const statAt = (p: string) => `/~stat/${code(p)}/x`;
export const listAt = (p: string) => `/~list/${code(p)}/x`;
/** A folder, to which a file name can be added. */
export const dirAt = (p: string) => `/~dir/${code(p)}`;
export const netAt = (u: string) => `/~net/${code(u)}/x`;
