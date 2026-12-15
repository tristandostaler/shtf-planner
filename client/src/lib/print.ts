import { BASE } from './api';
import { toast, toastError } from '../components/ui';
import { todayStr } from './format';

// Printing. Browsers print with window.print() and the @media print styles. The Home Assistant Android app is an
// Android WebView, where window.print() silently does nothing, so there Ready draws the page into a PDF itself
// (html2canvas-pro + jsPDF, loaded only when needed) and hands it to Android's download manager through a
// short-lived server link (blob: downloads are dropped by that WebView, see deliverSnapshot in snapshot.ts).

/** True in an Android WebView (the Home Assistant app), where window.print() does nothing. */
export const printUnavailable = () => {
  const ua = navigator.userAgent;
  return /Android/i.test(ua) && /; wv\)|Home ?Assistant/i.test(ua);
};

/** Width of the PDF's content in CSS pixels: roughly what a printed page holds at 100%. */
const RENDER_W = 720;
const MARGIN_MM = 12;
/** Elements whose bottom edge is a good place to end a page. */
const BREAKS = 'tr, li, p, h1, h2, h3, h4, .card, .wallet-card, .item-row, .row, label, .md > *';

let busy = false;

/** A file name for a printed page: "Go-bag (Dad)" -> "go-bag-dad-2026-12-15.pdf". */
export const pdfName = (title: string) => `${title.toLowerCase().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'ready'}-${todayStr()}.pdf`;

/** Prints `el`'s page, or in the Home Assistant Android app saves it as a PDF named `filename`. */
export async function printOrSave(el: HTMLElement | null | undefined, filename: string) {
  if (!printUnavailable()) { window.print(); return; }
  const target = el || document.querySelector<HTMLElement>('.main .page');
  if (!target || busy) return;
  busy = true;
  toast('Making the PDF…');
  try {
    const pdf = await renderPdf(target);
    await download(pdf, filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
    toast(`Saved the PDF. Open it from Downloads to print it.`);
  } catch (e) { toastError(e); } finally { busy = false; }
}

async function renderPdf(el: HTMLElement) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);
  const letter = /-(US|CA)$/i.test(navigator.language);
  const doc = new jsPDF({ unit: 'mm', format: letter ? 'letter' : 'a4', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const mmPerPx = (pageW - 2 * MARGIN_MM) / RENDER_W;
  const pagePx = (pageH - 2 * MARGIN_MM) / mmPerPx;

  // Lay out a light, print-styled copy off screen at page width.
  const host = document.createElement('div');
  host.className = 'pdf-render';
  host.style.cssText = `position:absolute;left:-${RENDER_W * 3}px;top:0;width:${RENDER_W}px;`;
  const clone = el.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.no-print').forEach((n) => n.remove());
  host.appendChild(clone);
  document.body.appendChild(host);
  try {
    await document.fonts?.ready;
    const sections = [...clone.querySelectorAll<HTMLElement>('.binder-section')];
    const blocks = sections.length ? sections : [clone];
    let first = true;
    for (const block of blocks) {
      const box = block.getBoundingClientRect();
      const top = box.top;
      const height = Math.ceil(box.height);
      if (!height) continue;
      const breaks = [...block.querySelectorAll<HTMLElement>(BREAKS)].map((n) => n.getBoundingClientRect().bottom - top).filter((y) => y > 0 && y < height).sort((a, b) => a - b);
      // Stay under the canvas size limits of phone browsers on very long sections.
      const scale = Math.min(2, 30000 / height);
      const canvas = await html2canvas(block, { scale, backgroundColor: '#ffffff', logging: false, useCORS: false, windowWidth: RENDER_W });
      const drawn = canvas.height / scale;
      let start = 0;
      while (start < drawn - 1) {
        let end = Math.min(drawn, start + pagePx);
        if (end < drawn) {
          const fit = breaks.filter((y) => y > start + pagePx * 0.4 && y <= end);
          if (fit.length) end = fit[fit.length - 1];
        }
        const slice = document.createElement('canvas');
        slice.width = canvas.width;
        slice.height = Math.max(1, Math.round((end - start) * scale));
        const g = slice.getContext('2d')!;
        g.fillStyle = '#fff'; // JPEG has no transparency: unpainted pixels would turn black
        g.fillRect(0, 0, slice.width, slice.height);
        g.drawImage(canvas, 0, Math.round(start * scale), canvas.width, slice.height, 0, 0, slice.width, slice.height);
        if (!first) doc.addPage();
        first = false;
        doc.addImage(slice.toDataURL('image/jpeg', 0.8), 'JPEG', MARGIN_MM, MARGIN_MM, pageW - 2 * MARGIN_MM, (end - start) * mmPerPx, undefined, 'FAST');
        start = end;
      }
    }
    return doc.output('blob');
  } finally { host.remove(); }
}

async function download(pdf: Blob, filename: string) {
  const res = await fetch(`${BASE}/api/snapshot/pdf`, { method: 'POST', headers: { 'content-type': 'application/pdf', 'x-filename': encodeURIComponent(filename) }, body: pdf, credentials: 'same-origin' });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ticket) throw new Error(data?.error || `Could not save the PDF (${res.status})`);
  const a = document.createElement('a');
  a.href = `${BASE}/api/snapshot/${data.ticket}`;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
