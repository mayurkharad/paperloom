/** Settings as the job runner sees them. The host hands over only what a job needs. */
let now: any = { saveMode: 'folder', saveFolder: '/out' };
export const setSettings = (s: any) => void (now = { saveMode: 'folder', saveFolder: '/out', ...s });
export const settings = () => now;
/** The certificate password arrives already unlocked, for the one job that needs it. */
export const unlock = (s?: string) => s ?? '';
