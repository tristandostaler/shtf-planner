import { CSSProperties, ReactNode, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check as CheckIcon, Minus, Plus, X, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { undo } from '../lib/store';
import { parseNum } from '../lib/format';

// ---------- toasts ----------
type Toast = { id: number; text: string; kind?: 'error' | 'ok'; batch?: string };
let toasts: Toast[] = [];
const tl = new Set<() => void>();
const emitT = () => tl.forEach((l) => l());
let tid = 0;
export function toast(text: string, opts: { kind?: 'error' | 'ok'; batch?: string; ms?: number } = {}) {
  const t = { id: ++tid, text, kind: opts.kind, batch: opts.batch };
  toasts = [...toasts.slice(-2), t];
  emitT();
  setTimeout(() => { toasts = toasts.filter((x) => x.id !== t.id); emitT(); }, opts.ms ?? (opts.batch ? 6000 : 3500));
}
export const toastError = (e: any) => toast(e?.message || String(e), { kind: 'error', ms: 5000 });

export function Toasts() {
  const list = useSyncExternalStore((l) => { tl.add(l); return () => tl.delete(l); }, () => toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.kind || ''}`}>
          <span>{t.text}</span>
          {t.batch && (
            <button className="btn sm" onClick={async () => {
              toasts = toasts.filter((x) => x.id !== t.id); emitT();
              try { await undo(t.batch!); toast('Undone'); } catch (e) { toastError(e); }
            }}>Undo</button>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- modal / sheet ----------
// Several modals can be open at once (a confirm on top of a form). Count them, so the page scrolls again only when the last one closes.
let scrollLocks = 0;
// Open dialogs, newest last: Escape closes only the one on top (a photo picker opened from a detail view).
const modalStack: object[] = [];

export function lockScroll() {
  if (scrollLocks++ === 0) document.body.style.overflow = 'hidden';
  return () => { if (--scrollLocks === 0) document.body.style.overflow = ''; };
}

export function Modal({ title, onClose, children, footer, size = '' }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: '' | 'wide' | 'narrow' }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const downOnBackdrop = useRef(false);
  useEffect(() => {
    const me = {};
    modalStack.push(me);
    const k = (e: KeyboardEvent) => e.key === 'Escape' && modalStack[modalStack.length - 1] === me && closeRef.current();
    window.addEventListener('keydown', k);
    const unlock = lockScroll();
    return () => { window.removeEventListener('keydown', k); modalStack.splice(modalStack.indexOf(me), 1); unlock(); };
  }, []);
  return (
    // Close only on a click that starts and ends on the backdrop: a stray press (a native dropdown's option list,
    // a text selection dragged out of the dialog) does not close it.
    <div className="overlay" onMouseDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (downOnBackdrop.current && e.target === e.currentTarget) onClose(); downOnBackdrop.current = false; }}>
      <div className={`modal ${size}`} role="dialog" aria-modal="true">
        <div className="sheet-grip" />
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

let confirmState: { text: string; detail?: string; danger?: boolean; ok: string; resolve: (v: boolean) => void } | null = null;
const cl = new Set<() => void>();
export function confirmDialog(text: string, opts: { detail?: string; danger?: boolean; ok?: string } = {}) {
  return new Promise<boolean>((resolve) => { confirmState = { text, ...opts, ok: opts.ok || 'Confirm', resolve }; cl.forEach((l) => l()); });
}
export function ConfirmHost() {
  const s = useSyncExternalStore((l) => { cl.add(l); return () => cl.delete(l); }, () => confirmState);
  if (!s) return null;
  const done = (v: boolean) => { s.resolve(v); confirmState = null; cl.forEach((l) => l()); };
  return (
    <Modal title={s.text} onClose={() => done(false)} size="narrow" footer={<>
      <button className="btn ghost" onClick={() => done(false)}>Cancel</button>
      <button className={`btn ${s.danger ? 'danger solid' : 'primary'}`} onClick={() => done(true)} autoFocus>{s.ok}</button>
    </>}>
      {s.detail && <p className="muted">{s.detail}</p>}
    </Modal>
  );
}

// ---------- small components ----------
export function Ring({ value, size = 120, stroke = 10, color, children }: { value: number | null; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const [v, setV] = useState(0);
  useEffect(() => { const t = requestAnimationFrame(() => setV(value ?? 0)); return () => cancelAnimationFrame(t); }, [value]);
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color || 'var(--accent)'} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - Math.max(0, Math.min(1, v)))} />
      </svg>
      <div className="ring-label">{children}</div>
    </div>
  );
}

export function Bar({ value, cls = '', thin = false }: { value: number; cls?: string; thin?: boolean }) {
  return <div className={`bar ${cls} ${thin ? 'thin' : ''}`}><i style={{ width: `${Math.max(0, Math.min(1, value || 0)) * 100}%` }} /></div>;
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />;
}

export function Check({ on, onChange, lg, label }: { on: boolean; onChange: (v: boolean) => void; lg?: boolean; label?: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} className={`check ${on ? 'on' : ''} ${lg ? 'lg' : ''}`}
      onClick={(e) => { e.stopPropagation(); onChange(!on); }}>
      <CheckIcon size={lg ? 17 : 15} strokeWidth={3.2} />
    </button>
  );
}

export function Stepper({ value, onChange, step = 1 }: { value: number; onChange: (v: number) => void; step?: number }) {
  const [txt, setTxt] = useState(String(value ?? 0));
  useEffect(() => setTxt(String(value ?? 0)), [value]);
  const commit = (v: number) => { const n = Math.max(0, Math.round(v * 100) / 100); setTxt(String(n)); if (n !== value) onChange(n); };
  return (
    <div className="stepper" onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label="Decrease" onClick={() => commit((value || 0) - step)}><Minus size={14} /></button>
      <input inputMode="decimal" value={txt} onChange={(e) => setTxt(e.target.value)} onBlur={() => { const n = parseNum(txt) ?? 0; if (Number.isNaN(n)) setTxt(String(value ?? 0)); else commit(n); }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label="Quantity" />
      <button type="button" aria-label="Increase" onClick={() => commit((value || 0) + step)}><Plus size={14} /></button>
    </div>
  );
}

export function PrioDot({ p }: { p?: string }) {
  return <span className={`dot prio-${p || 'normal'}`} title={`${p || 'normal'} priority`} />;
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="icon-tile">{icon}</div>
      <h3>{title}</h3>
      {text && <p style={{ maxWidth: 380 }}>{text}</p>}
      {action}
    </div>
  );
}

export function PageHead({ eyebrow, title, sub, actions, back }: { eyebrow?: ReactNode; title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: { to: string; label: string } }) {
  return (
    <div className="page-head">
      <div className="titles">
        {back && <Link className="back" to={back.to}>‹ {back.label}</Link>}
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {actions && <div className="row wrap no-print">{actions}</div>}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="search" style={{ minWidth: 180, flex: '1 1 220px', maxWidth: 360 }}>
      <Search size={16} />
      <input className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
    </div>
  );
}

export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => <button key={o.value} role="tab" aria-selected={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

/** Text that edits in place. */
export function InlineEdit({ value, onSave, className = '', placeholder = '' }: { value: string; onSave: (v: string) => void; className?: string; placeholder?: string }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => setV(value), [value]);
  useEffect(() => { if (edit) ref.current?.select(); }, [edit]);
  if (!edit) return <span className={className} onDoubleClick={() => setEdit(true)} title="Double-click to edit">{value || <span className="muted">{placeholder}</span>}</span>;
  const done = () => { setEdit(false); if (v.trim() && v !== value) onSave(v.trim()); };
  return <input ref={ref} className="input sm" value={v} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done(); if (e.key === 'Escape') { setV(value); setEdit(false); } }} />;
}

export function useMedia(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => { const mq = matchMedia(q); const f = () => setM(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, [q]);
  return m;
}

const MASONRY_ROW = 4;
/**
 * A card grid where each card sits right under the one above it in its column, instead of lining up in rows.
 * Takes the same column classes as `.grid` (c2, c3, auto…), so breakpoints still apply. Each child spans
 * as many small rows as its height needs; heights are re-measured whenever a card or the column width changes.
 */
export function Masonry({ className = '', style, children }: { className?: string; style?: CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const layout = () => {
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      for (const c of Array.from(el.children) as HTMLElement[]) {
        const span = Math.max(1, Math.ceil((c.getBoundingClientRect().height + gap) / MASONRY_ROW));
        if (c.style.gridRowEnd !== `span ${span}`) c.style.gridRowEnd = `span ${span}`;
      }
    };
    const ro = new ResizeObserver(layout);
    const watch = () => { ro.disconnect(); for (const c of Array.from(el.children)) ro.observe(c); layout(); };
    const mo = new MutationObserver(watch);
    mo.observe(el, { childList: true });
    watch();
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);
  return <div ref={ref} className={`grid masonry ${className}`} style={{ ...style, rowGap: 0 }}>{children}</div>;
}
