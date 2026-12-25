import { useEffect, useRef, type RefObject } from 'react';

/** Two fingers on `ref` change the size. `fn` gets the change since the last call and the point between them. */
export function usePinch(
  ref: RefObject<HTMLElement | null>,
  fn: (factor: number, x: number, y: number) => void,
) {
  const now = useRef(fn);
  now.current = fn;
  useEffect(() => {
    const el = ref.current!;
    let last = 0;
    const span = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const start = (e: TouchEvent) => void (last = e.touches.length === 2 ? span(e.touches) : 0);
    const move = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !last) return;
      e.preventDefault();
      const s = span(e.touches);
      if (Math.abs(s / last - 1) < 0.015) return;
      now.current(
        s / last,
        (e.touches[0].clientX + e.touches[1].clientX) / 2,
        (e.touches[0].clientY + e.touches[1].clientY) / 2,
      );
      last = s;
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchend', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchend', start);
      el.removeEventListener('touchmove', move);
    };
  }, []);
}
