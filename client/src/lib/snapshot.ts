import { api, BASE } from './api';

// Offline copy of the plan: one self-contained HTML file (no scripts, no server needed) built from the
// rendered print binder, to keep on each phone for when the Ready server is down.

const CSS = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #15181c; background: #f4f3ef; }
main { max-width: 900px; margin: 0 auto; padding: 16px; }
header.snap { background: #15181c; color: #fff; padding: 14px 16px; position: sticky; top: 0; z-index: 2; }
header.snap b { font-size: 16px; } header.snap small { display: block; opacity: .75; }
nav.toc { display: flex; flex-wrap: wrap; gap: 6px; margin: 12px 0 4px; }
nav.toc a { background: #fff; border: 1px solid #d5d2c8; border-radius: 999px; padding: 4px 10px; color: #15181c; text-decoration: none; font-size: 13px; }
.binder-section { background: #fff; border: 1px solid #e2dfd6; border-radius: 12px; padding: 16px; margin: 14px 0; scroll-margin-top: 70px; overflow-x: auto; }
h1 { font-size: 24px; margin: 0 0 4px; } h2 { font-size: 19px; border-bottom: 2px solid #15181c; padding-bottom: 6px; margin: 0 0 12px; } h3 { margin: 14px 0 6px; font-size: 16px; }
p { margin: 0 0 .6em; } .small { font-size: 13.5px; } .tiny { font-size: 12px; } .muted { color: #5d6168; } .mt-8 { margin-top: 8px; } .strong { font-weight: 700; }
table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 12px; }
th, td { border: 1px solid #c9c6bc; padding: 5px 7px; text-align: left; vertical-align: top; } th { background: #f0eee8; }
.box { display: inline-block; width: 12px; height: 12px; border: 1.5px solid #15181c; border-radius: 2px; vertical-align: -2px; margin-right: 6px; } .box.on { background: #15181c; }
.md ul, .md ol { margin: .3em 0 .7em; padding-left: 1.3em; } .md li { margin: 2px 0; }
.row { display: flex; gap: 12px; } .grow { flex: 1; }
.wallet-grid { display: flex; flex-wrap: wrap; gap: 6mm; }
.wallet-card { display: flex; border: 1px dashed #15181c; background: #fff; color: #111; break-inside: avoid; overflow-x: auto; }
.wallet-card .face { width: 85.6mm; min-width: 85.6mm; height: 54mm; padding: 2.5mm 3mm; font-size: 6.6pt; line-height: 1.28; overflow: hidden; }
.wallet-card .face + .face { border-left: 1px dotted #999; }
.wallet-card .wc-title { font-weight: 800; font-size: 6.4pt; letter-spacing: .04em; color: #b00; margin-bottom: 1mm; }
.wallet-card .wc-name { font-weight: 800; font-size: 10pt; } .wallet-card .wc-sub { font-weight: 700; margin-top: 1mm; text-transform: uppercase; font-size: 5.8pt; color: #444; }
.wallet-card .wc-foot { margin-top: 1mm; font-style: italic; color: #444; }
@media (max-width: 600px) { main { padding: 8px; } .binder-section { padding: 12px; } table { font-size: 12px; } }
@media print { header.snap, nav.toc { display: none; } body { background: #fff; } .binder-section { border: 0; break-before: page; } }
`;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildSnapshot(binder: HTMLElement, { household, savedAt }: { household: string; savedAt: Date }) {
  const root = binder.cloneNode(true) as HTMLElement;
  root.querySelectorAll('img, script, button, input, .no-print').forEach((n) => n.remove());
  // Strip handlers/inline state that only make sense in the app; keep inline styles for layout.
  root.querySelectorAll('*').forEach((n) => { for (const a of [...n.attributes]) if (/^on/i.test(a.name) || a.name === 'href') n.removeAttribute(a.name); });
  const toc: string[] = [];
  root.querySelectorAll('.binder-section').forEach((sec, i) => {
    const h = sec.querySelector('h2');
    if (!h) return;
    sec.id = `s${i}`;
    toc.push(`<a href="#s${i}">${esc(h.textContent || '')}</a>`);
  });
  const when = savedAt.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${esc(household)} — Emergency plan (${esc(when)})</title><style>${CSS}</style></head>
<body><header class="snap"><b>${esc(household)} — Emergency plan</b><small>Offline copy saved ${esc(when)}. Things may have changed since; open Ready for the live plan.</small></header>
<main><nav class="toc">${toc.join('')}</nav>${root.innerHTML}</main></body></html>`;
}

export const SNAPSHOT_KEY = 'ready.snapshotAt';

/**
 * Shares the file (phones: save to Files, AirDrop, messages) or downloads it. The download goes through a
 * short-lived server link rather than a blob: link, because the Home Assistant phone app (an Android WebView)
 * silently drops blob: downloads; a normal link is handed to Android's download manager like the JSON backup.
 */
export async function deliverSnapshot(html: string, filename: string) {
  const file = new File([html], filename, { type: 'text/html' });
  const nav: any = navigator;
  if (nav.canShare?.({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try { await nav.share({ files: [file], title: filename }); return 'shared'; } catch (e: any) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  const { ticket } = await api<{ ticket: string }>('/snapshot', { body: { html, name: filename } });
  const a = document.createElement('a');
  a.href = `${BASE}/api/snapshot/${ticket}`;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return 'downloaded';
}
