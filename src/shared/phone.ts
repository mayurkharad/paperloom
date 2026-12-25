/** Set by vite.mobile.config.ts, so the same screens can speak of a phone and be used with fingers. */
declare const __PHONE__: boolean | undefined;
export const PHONE: boolean = typeof __PHONE__ !== 'undefined' && !!__PHONE__;
export const DEVICE = PHONE ? 'phone' : 'computer';
export const TAP = PHONE ? 'Tap' : 'Click';
/** A hint written for a mouse and keyboard, reworded for fingers when needed. */
export const hint = (s: string) =>
  PHONE
    ? s
        .replace(/ Hold Shift[^.]*\./, '')
        .replace(/ Press Esc[^.]*\./, '')
        .replace(/ Tab moves[^.]*\./, '')
        .replace(/\bClick\b/g, 'Tap')
        .replace(/\bclick\b/g, 'tap')
    : s;
