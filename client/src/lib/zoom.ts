import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';

const DOUBLE = 2.5; // what a double tap zooms to

type Gestures = {
  /** Two fingers, or the wheel with Ctrl (also what a trackpad sends): by how much, and where the middle was and is now. */
  onPinch: (by: number, x: number, y: number, toX: number, toY: number) => void;
  onDouble?: (x: number, y: number) => void;
};

/**
 * Two fingers, double tap and Ctrl + wheel on an element, taken from the browser. The browser's own zoom enlarges the whole
 * page with its buttons, and the Home Assistant app has it off.
 */
export function useGestures(ref: RefObject<HTMLElement | null>, gestures: Gestures, ready: unknown = true) {
  const g = useRef(gestures);
  g.current = gestures;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let two: { d: number; x: number; y: number } | null = null;
    let down: { x: number; y: number; t: number } | null = null;
    let tap: { x: number; y: number; t: number } | null = null;
    let doubled = 0;
    const pair = (t: TouchList) => ({ d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1, x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
    const start = (e: TouchEvent) => {
      if (e.touches.length === 2) { two = pair(e.touches); down = tap = null; e.preventDefault(); return; }
      two = null;
      down = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
    };
    const move = (e: TouchEvent) => {
      if (!two || e.touches.length !== 2) return;
      e.preventDefault();
      const was = two, now = pair(e.touches);
      two = now;
      g.current.onPinch(now.d / was.d, was.x, was.y, now.x, now.y);
    };
    const end = (e: TouchEvent) => {
      if (e.touches.length < 2) two = null;
      const s = down, t = e.changedTouches[0];
      down = null;
      if (!s || !t || e.touches.length || Date.now() - s.t > 300 || Math.hypot(t.clientX - s.x, t.clientY - s.y) > 12) { tap = null; return; }
      if (tap && Date.now() - tap.t < 350 && Math.hypot(t.clientX - tap.x, t.clientY - tap.y) < 40 && g.current.onDouble) {
        tap = null;
        doubled = Date.now();
        e.preventDefault();
        g.current.onDouble(t.clientX, t.clientY);
      } else tap = { x: t.clientX, y: t.clientY, t: Date.now() };
    };
    const cancel = () => { two = down = tap = null; };
    const dbl = (e: MouseEvent) => { if (Date.now() - doubled > 600) g.current.onDouble?.(e.clientX, e.clientY); };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      g.current.onPinch(Math.min(1.25, Math.max(0.8, Math.exp(-e.deltaY / 100))), e.clientX, e.clientY, e.clientX, e.clientY);
    };
    el.addEventListener('touchstart', start, { passive: false });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: false });
    el.addEventListener('touchcancel', cancel);
    el.addEventListener('dblclick', dbl);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', cancel); el.removeEventListener('dblclick', dbl); el.removeEventListener('wheel', wheel);
    };
  }, [ready]);
}

/**
 * Zooming a picture or page. `box` scrolls; `sheet` is what is in it, which the caller draws `zoom` times as large. What is
 * under the fingers stays under them. With a mouse, the zoomed sheet is moved by dragging it.
 */
export function useZoom(box: RefObject<HTMLElement | null>, sheet: RefObject<HTMLElement | null>, { min = 1, max = 8, ready = true as unknown } = {}) {
  const [zoom, setZoom] = useState(1);
  const now = useRef(1);
  // Which point (0..1 of the sheet) the fingers hold. Kept for the whole gesture: near an edge it cannot always be under them.
  const held = useRef<{ fx: number; fy: number; t: number } | null>(null);
  useLayoutEffect(() => { now.current = zoom; }, [zoom]);

  const zoomTo = (to: number, x?: number, y?: number, toX = x, toY = y, hold = false) => {
    const b = box.current, s = sheet.current;
    if (!b || !s) return;
    const view = b.getBoundingClientRect();
    const px = x ?? view.left + view.width / 2, py = y ?? view.top + view.height / 2;
    const r = s.getBoundingClientRect();
    const t = Date.now();
    const { fx, fy } = hold && held.current && t - held.current.t < 250 ? held.current : { fx: (px - r.left) / (r.width || 1), fy: (py - r.top) / (r.height || 1) };
    held.current = hold ? { fx, fy, t } : null;
    const next = Math.min(max, Math.max(min, !hold && Math.abs(to - 1) < 0.02 ? 1 : to));
    now.current = next;
    flushSync(() => setZoom(next));
    const q = s.getBoundingClientRect();
    b.scrollLeft += q.left + fx * q.width - (toX ?? px);
    b.scrollTop += q.top + fy * q.height - (toY ?? py);
  };
  const zoomBy = (by: number) => zoomTo(now.current * by);
  useGestures(box, {
    onPinch: (by, x, y, toX, toY) => zoomTo(now.current * by, x, y, toX, toY, true),
    onDouble: (x, y) => zoomTo(now.current > 1.05 ? 1 : DOUBLE, x, y),
  }, ready);

  useEffect(() => {
    const b = box.current;
    if (!b) return;
    let at: { x: number; y: number; left: number; top: number } | null = null;
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || !sheet.current?.contains(e.target as Node)) return;
      if (b.scrollWidth <= b.clientWidth && b.scrollHeight <= b.clientHeight) return;
      at = { x: e.clientX, y: e.clientY, left: b.scrollLeft, top: b.scrollTop };
    };
    const move = (e: PointerEvent) => { if (at) { b.scrollLeft = at.left - (e.clientX - at.x); b.scrollTop = at.top - (e.clientY - at.y); } };
    const up = () => { at = null; };
    const drag = (e: Event) => e.preventDefault(); // the browser's own dragging of a picture
    b.addEventListener('pointerdown', down);
    b.addEventListener('dragstart', drag);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      b.removeEventListener('pointerdown', down); b.removeEventListener('dragstart', drag);
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    };
  }, [ready]);
  return { zoom, zoomTo, zoomBy, min, max };
}
