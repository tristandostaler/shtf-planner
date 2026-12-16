import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Maximize2, Minimize2, Loader2 } from 'lucide-react';

/**
 * A PDF shown one page at a time with pdf.js, so it works the same everywhere, including phones and the
 * Home Assistant app, whose browsers cannot show PDFs inline. `page` is controlled by the parent, so a table of
 * contents, a search hit or the assistant can jump to a page.
 */
export function PdfViewer({ url, page, onPage, onPages }: { url: string; page: number; onPage: (p: number) => void; onPages?: (n: number) => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const doc = useRef<any>(null);
  const loadingTask = useRef<any>(null);
  const task = useRef<any>(null);
  const [pages, setPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  // 'page': the whole page fits, no scrolling; 'width': the page fills the width (small print), scrolling down.
  const [fit, setFit] = useState<'page' | 'width'>('page');
  const [width, setWidth] = useState(0);
  const [maxH, setMaxH] = useState(0);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(true);
  const [typed, setTyped] = useState(String(page));
  // Which way the last page turn went, for a short slide-in once the new page is drawn.
  const turn = useRef<'next' | 'prev' | null>(null);
  const touch = useRef<{ x: number; y: number; t: number; left: number } | null>(null);
  useEffect(() => setTyped(String(page)), [page]);

  useEffect(() => {
    let dead = false;
    setErr(''); setPages(0); setBusy(true);
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjs.GlobalWorkerOptions.workerSrc = worker;
        const loading = pdfjs.getDocument({ url, withCredentials: true });
        loadingTask.current = loading;
        const d = await loading.promise;
        if (dead) { loading.destroy(); return; }
        doc.current = d;
        setPages(d.numPages);
        onPages?.(d.numPages);
      } catch (e: any) {
        if (!dead) { setErr(/Failed to fetch dynamically|Importing a module/i.test(e?.message || '') ? 'Could not load the PDF reader. Check your connection and try again.' : e?.message || 'Could not open the PDF'); setBusy(false); }
      }
    })();
    return () => { dead = true; task.current?.cancel?.(); loadingTask.current?.destroy?.(); loadingTask.current = null; doc.current = null; };
  }, [url]);

  useEffect(() => {
    if (!wrap.current) return;
    const el = wrap.current;
    // The page box is capped by its CSS max-height (a share of the window): read it to fit a whole page inside.
    const measure = () => { setWidth(Math.floor(el.clientWidth)); setMaxH(Math.floor(parseFloat(getComputedStyle(el).maxHeight)) || Math.floor(window.innerHeight * 0.8)); };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    measure();
    return () => { ro.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  useEffect(() => {
    const d = doc.current;
    if (!d || !canvas.current || !width || !pages) return;
    const n = Math.min(Math.max(1, page), pages);
    let dead = false;
    (async () => {
      setBusy(true);
      try {
        task.current?.cancel?.();
        const p = await d.getPage(n);
        if (dead) return;
        const base = p.getViewport({ scale: 1 });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const fitWidth = (width - 2) / base.width;
        let scale = (fit === 'page' && maxH ? Math.min(fitWidth, (maxH - 4) / base.height) : fitWidth) * zoom;
        if (base.width * scale * dpr > 6000) scale = 6000 / dpr / base.width;
        const v = p.getViewport({ scale });
        const hi = p.getViewport({ scale: scale * dpr });
        const c = canvas.current!;
        c.width = Math.floor(hi.width); c.height = Math.floor(hi.height);
        c.style.width = `${Math.floor(v.width)}px`; c.style.height = `${Math.floor(v.height)}px`;
        task.current = p.render({ canvasContext: c.getContext('2d')!, viewport: hi, canvas: c });
        await task.current.promise;
        if (!dead) {
          wrap.current?.scrollTo({ top: 0, left: 0 });
          c.classList.remove('turn-next', 'turn-prev');
          if (turn.current) { void c.offsetWidth; c.classList.add(`turn-${turn.current}`); }
          turn.current = null;
        }
      } catch (e: any) {
        if (e?.name !== 'RenderingCancelledException' && !dead) setErr(e?.message || 'Could not show this page');
      }
      if (!dead) setBusy(false);
    })();
    return () => { dead = true; };
  }, [page, pages, width, maxH, zoom, fit]);

  const go = (n: number) => { if (pages) onPage(Math.min(Math.max(1, n), pages)); };
  const step = (d: 1 | -1) => {
    const n = page + d;
    if (!pages || n < 1 || n > pages) return;
    turn.current = d > 0 ? 'next' : 'prev';
    onPage(n);
  };

  // Keyboard: left and right arrows turn pages anywhere on the page, unless the user is typing or a dialog is open;
  // Page Up and Page Down too while the page itself has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="dialog"]')) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const inPage = !!t && !!wrap.current?.contains(t);
      const next = e.key === 'ArrowRight' || (inPage && e.key === 'PageDown');
      const prev = e.key === 'ArrowLeft' || (inPage && e.key === 'PageUp');
      if (!next && !prev) return;
      e.preventDefault();
      step(next ? 1 : -1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [page, pages]);

  // Touch: a quick sideways swipe on the page turns it (left for the next page, right for the previous one). When the
  // page is wider than its box (zoomed in), the swipe first scrolls it; it turns the page only from the matching edge.
  const onTouchStart = (e: React.TouchEvent) => {
    touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), left: wrap.current?.scrollLeft || 0 } : null;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current;
    touch.current = null;
    const el = wrap.current;
    if (!s || !el || e.changedTouches.length !== 1 || e.touches.length) return;
    if ((window.visualViewport?.scale || 1) > 1.05) return; // pinch-zoomed in: the user is panning, not turning
    const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - s.t > 800) return;
    const maxLeft = el.scrollWidth - el.clientWidth;
    if (dx < 0 && maxLeft > 2 && s.left < maxLeft - 2) return;
    if (dx > 0 && maxLeft > 2 && s.left > 2) return;
    step(dx < 0 ? 1 : -1);
  };
  return (
    <div className="col pdf-viewer" style={{ gap: 8 }}>
      <div className="row wrap pdf-toolbar" style={{ gap: 6 }}>
        <button className="btn sm" onClick={() => step(-1)} disabled={page <= 1} aria-label="Previous page" title="Previous page (←)"><ChevronLeft size={15} /></button>
        <form onSubmit={(e) => { e.preventDefault(); go(Number(typed) || 1); }} className="row" style={{ gap: 4 }}>
          <input className="input" style={{ width: 64, height: 32, textAlign: 'center' }} inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))} onBlur={() => go(Number(typed) || page)} aria-label="Page number" />
          <span className="small muted">/ {pages || '…'}</span>
        </form>
        <button className="btn sm" onClick={() => step(1)} disabled={!pages || page >= pages} aria-label="Next page" title="Next page (→)"><ChevronRight size={15} /></button>
        <span className="spacer" />
        {busy && <Loader2 size={15} className="spin muted" />}
        <button className="btn sm" onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))} aria-label="Zoom out"><ZoomOut size={15} /></button>
        <button className="btn sm" onClick={() => { setZoom(1); setFit(fit === 'page' && zoom === 1 ? 'width' : 'page'); }}
          aria-label={fit === 'page' && zoom === 1 ? 'Fit width' : 'Fit page'} title={fit === 'page' && zoom === 1 ? 'Fit width (for small print)' : 'Fit the whole page'}>
          {fit === 'page' && zoom === 1 ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
        </button>
        <button className="btn sm" onClick={() => setZoom((z) => Math.min(5, z * 1.25))} aria-label="Zoom in"><ZoomIn size={15} /></button>
      </div>
      {err && <div className="small" style={{ color: 'var(--red)' }}>{err}</div>}
      <div ref={wrap} className={`pdf-page ${fit === 'width' || zoom > 1 ? 'fit-width' : ''}`} tabIndex={0} aria-label={`PDF page ${page} of ${pages}`}
        onTouchStart={onTouchStart} onTouchMove={(e) => { if (e.touches.length > 1) touch.current = null; }} onTouchEnd={onTouchEnd} onTouchCancel={() => { touch.current = null; }}>
        <canvas ref={canvas} onAnimationEnd={(e) => e.currentTarget.classList.remove('turn-next', 'turn-prev')} />
      </div>
    </div>
  );
}
