import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useGestures, useZoom } from '../lib/zoom';
import { lockScroll } from './ui';

/** A picture over the whole screen, to zoom with two fingers, a double tap, Ctrl + wheel or the buttons. */
function PhotoViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null); // the picture's own
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [bad, setBad] = useState(false);
  const { zoom, zoomBy, max } = useZoom(box, sheet);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    // Before a dialog under it hears the key: only the picture closes.
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); close.current(); }
      else if (e.key === '+' || e.key === '=') zoomKey.current(1.5);
      else if (e.key === '-') zoomKey.current(1 / 1.5);
    };
    window.addEventListener('keydown', key, true);
    const unlock = lockScroll();
    const ro = new ResizeObserver(() => { const b = box.current; if (b) setView({ w: b.offsetWidth, h: b.offsetHeight }); });
    ro.observe(box.current!);
    return () => { window.removeEventListener('keydown', key, true); unlock(); ro.disconnect(); before?.focus?.(); };
  }, []);
  const zoomKey = useRef(zoomBy);
  zoomKey.current = zoomBy;
  const fit = size ? Math.min(view.w / size.w, view.h / size.h) : 0;
  return createPortal(
    <div className="photo-viewer" role="dialog" aria-modal="true" aria-label={alt || 'Picture'}>
      <div className="photo-viewer-bar">
        <span className="grow ellipsis small">{alt}</span>
        <button className="icon-btn" onClick={() => zoomBy(1 / 1.5)} disabled={zoom <= 1} aria-label="Zoom out" title="Zoom out"><ZoomOut size={18} /></button>
        <button className="icon-btn" onClick={() => zoomBy(1.5)} disabled={zoom >= max} aria-label="Zoom in" title="Zoom in"><ZoomIn size={18} /></button>
        <a className="icon-btn" href={src} target="_blank" rel="noreferrer" aria-label="Open in a new tab" title="Open in a new tab"><ExternalLink size={17} /></a>
        <button className="icon-btn" onClick={onClose} aria-label="Close" title="Close"><X size={19} /></button>
      </div>
      <div ref={box} className={`photo-viewer-box ${zoom > 1 ? 'zoomed' : ''}`} tabIndex={-1} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        {bad && <div className="small" style={{ margin: 'auto' }}>This picture can’t be shown in this browser.</div>}
        <div ref={sheet} className="photo-viewer-sheet" style={size ? { width: Math.floor(size.w * fit * zoom), height: Math.floor(size.h * fit * zoom) } : { visibility: 'hidden' }}>
          {!bad && <img src={src} alt={alt} draggable={false} onError={() => setBad(true)}
            onLoad={(e) => { const i = e.currentTarget; setSize({ w: i.naturalWidth || 1000, h: i.naturalHeight || 1000 }); }} />}
        </div>
      </div>
    </div>, document.body);
}

/** A picture that opens over the whole screen when it is tapped. It stays a link, for a new tab with Ctrl or the middle button. */
export function PhotoLink({ src, alt, className, children }: { src: string; alt: string; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <>
    <a href={src} target="_blank" rel="noreferrer" className={className} title="Zoom in" onClick={(e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); setOpen(true); }}>{children}</a>
    {open && <PhotoViewer src={src} alt={alt} onClose={() => setOpen(false)} />}
  </>;
}

/** Text whose letters get larger with two fingers, Ctrl + wheel or the buttons. */
export function ZoomText({ title, children }: { title?: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const by = (k: number) => setZoom((z) => Math.min(4, Math.max(1, z * k)));
  useGestures(box, { onPinch: by });
  return <>
    <div className="row" style={{ gap: 6, marginBottom: 6 }}>
      <div className="small strong grow">{title}</div>
      <button className="btn sm" onClick={() => by(1 / 1.25)} disabled={zoom <= 1} aria-label="Smaller text" title="Smaller text"><ZoomOut size={15} /></button>
      <button className="btn sm" onClick={() => by(1.25)} disabled={zoom >= 4} aria-label="Larger text" title="Larger text"><ZoomIn size={15} /></button>
    </div>
    <div ref={box} className="doc-text" style={{ fontSize: 13 * zoom }}>{children}</div>
  </>;
}
