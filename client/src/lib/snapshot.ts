import { api, BASE } from './api';
import calculatorsSrc from '../../../shared/calculators.mjs?raw';
import toolsSrc from './offline-tools.js?raw';

// Offline copy of the plan: one self-contained HTML file (no server needed) built from the rendered print binder,
// to keep on each phone for when the Ready server is down. The binder part is static; the Field tools section
// runs one inline script (the shared calculators plus lib/offline-tools.js), allowed by a per-file nonce. The CSP
// blocks every connection, so the file cannot send anything anywhere.

/** The shared calculators as a classic script that defines `C` (the ES module's exports). */
function calculatorsScript() {
  const names = [...calculatorsSrc.matchAll(/^export\s+(?:const|function)\s+(\w+)/gm)].map((m) => m[1]);
  return `const C = (() => {\n${calculatorsSrc.replace(/^export\s+/gm, '')}\nreturn { ${names.join(', ')} };\n})();`;
}

/** Plan data the offline Field tools use (units, home, needs, meeting points, vehicles...). */
export type SnapshotToolsData = Record<string, unknown>;

/** JSON that is safe inside a <script> element. */
const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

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
.ft-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 12px; }
.ft-chip { font: inherit; font-size: 13px; background: #fff; border: 1px solid #d5d2c8; border-radius: 999px; padding: 5px 11px; color: #15181c; cursor: pointer; }
.ft-chip.on { background: #15181c; color: #fff; border-color: #15181c; }
.ft-card { border: 1px solid #e2dfd6; border-radius: 10px; padding: 12px; margin: 0 0 12px; }
.ft-card > h3:first-child { margin-top: 0; }
.ft-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; margin: 0 0 10px; }
.ft-field { display: flex; flex-direction: column; gap: 3px; margin: 0 0 8px; } .ft-field label { font-size: 13px; font-weight: 600; }
.ft-field input, .ft-field select { font: inherit; font-size: 16px; padding: 7px 9px; border: 1px solid #c9c6bc; border-radius: 8px; background: #fff; color: #15181c; width: 100%; min-width: 0; }
.ft-field input[type=range] { padding: 0; border: 0; }
.ft-in { display: flex; gap: 6px; align-items: center; } .ft-in span { white-space: nowrap; }
.ft-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 10px; }
.ft-row input[type=date] { font: inherit; font-size: 16px; padding: 6px 8px; border: 1px solid #c9c6bc; border-radius: 8px; }
.ft-check { display: flex; gap: 8px; align-items: center; margin: 0 0 10px; font-size: 14px; }
.ft-btn { font: inherit; font-size: 13px; background: #fff; border: 1px solid #c9c6bc; border-radius: 8px; padding: 6px 10px; cursor: pointer; color: #15181c; }
.ft-out { background: #f4f3ef; border-radius: 8px; padding: 8px 10px; } .ft-big { font-size: 22px; font-weight: 700; }
.ft-live ol, .ft-live ul, .ft-card > ul { padding-left: 1.3em; margin: .4em 0 .7em; }
.ft-num { text-align: right; white-space: nowrap; } .ft-good { color: #1d7a3a; font-weight: 700; } .ft-bad { color: #b00; font-weight: 700; }
@media (max-width: 600px) { main { padding: 8px; } .binder-section { padding: 12px; } table { font-size: 12px; } }
@media print { header.snap, nav.toc, #field-tools { display: none; } body { background: #fff; } .binder-section { border: 0; break-before: page; } }
`;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildSnapshot(binder: HTMLElement, { household, savedAt, tools }: { household: string; savedAt: Date; tools: SnapshotToolsData }) {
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
  toc.push('<a href="#field-tools">Field tools</a>');
  const when = savedAt.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const nonce = [...crypto.getRandomValues(new Uint8Array(18))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const toolsSection = `<div class="binder-section" id="field-tools"><h2>Field tools</h2>
<p class="small muted">Calculators that work in this file with no internet: water treatment, units, power and wire sizing, rationing, antenna building, coordinates, sun and moon, heat and cold, rainwater and vehicle range. The reference cards are under Quick reference.</p>
<div id="ft"><p class="small">The calculators need JavaScript. Open this file in a regular browser (Safari, Chrome, Firefox) rather than a file preview.</p></div></div>
<script type="application/json" id="ft-data">${scriptJson(tools)}</script>
<script nonce="${nonce}">${calculatorsScript()}\n${toolsSrc}</script>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; form-action 'none'; base-uri 'none'">
<title>${esc(household)} — Emergency plan (${esc(when)})</title><style>${CSS}</style></head>
<body><header class="snap"><b>${esc(household)} — Emergency plan</b><small>Offline copy saved ${esc(when)}. Things may have changed since; open Ready for the live plan.</small></header>
<main><nav class="toc">${toc.join('')}</nav>${root.innerHTML}${toolsSection}</main></body></html>`;
}

export const SNAPSHOT_KEY = 'ready.snapshotAt';

/**
 * Shares the file (phones: save to Files, AirDrop, messages) or downloads it. The download goes through a
 * short-lived server link rather than a blob: link, because the Home Assistant phone app (an Android WebView)
 * silently drops blob: downloads; a normal link is handed to Android's download manager like the JSON backup.
 */
export async function deliverSnapshot(content: string, filename: string, format: 'html' | 'md' | 'txt' = 'html') {
  const file = new File([content], filename, { type: format === 'html' ? 'text/html' : format === 'md' ? 'text/markdown' : 'text/plain' });
  const nav: any = navigator;
  if (nav.canShare?.({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try { await nav.share({ files: [file], title: filename }); return 'shared'; } catch (e: any) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  const { ticket } = await api<{ ticket: string }>('/snapshot', { body: { html: content, name: filename, format } });
  const a = document.createElement('a');
  a.href = `${BASE}/api/snapshot/${ticket}`;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return 'downloaded';
}
