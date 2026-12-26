// Reads one PDF in a worker thread (so a large manual never blocks the server) and sends back
// the text of every page and the PDF's own bookmarks with their page numbers.
// The file may come from the internet: pdf.js is built for untrusted PDFs and evaluates no code from them.
import { parentPort, workerData } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const MAX_PAGE_CHARS = 20000;
const MAX_OUTLINE = 400;

const require = createRequire(import.meta.url);
const root = dirname(require.resolve('pdfjs-dist/package.json'));

/** Text of one page, with line breaks where the PDF ends a line. */
function pageText(items) {
  let text = '';
  let line = '';
  for (const it of items) {
    if (!('str' in it)) continue;
    line += it.str;
    if (it.hasEOL) { text += `${line}\n`; line = ''; } else if (it.str && !/\s$/.test(it.str)) line += ' ';
  }
  text += line;
  return text.replace(/\u0000/g, '').replace(/[\u0001-\u0008\u000b-\u001f\u007f\ufffd]+/g, ' ').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_PAGE_CHARS);
}

async function outlineOf(pdf) {
  const out = [];
  const walk = async (items, level) => {
    for (const o of items || []) {
      if (out.length >= MAX_OUTLINE) return;
      let page = null;
      try {
        const dest = typeof o.dest === 'string' ? await pdf.getDestination(o.dest) : o.dest;
        if (Array.isArray(dest) && dest[0]) page = typeof dest[0] === 'number' ? dest[0] + 1 : (await pdf.getPageIndex(dest[0])) + 1;
      } catch {}
      const title = String(o.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (title) out.push({ title, page, level });
      if (level < 4) await walk(o.items, level + 1);
    }
  };
  try { await walk(await pdf.getOutline(), 1); } catch {}
  return out;
}

// pdf.js prints warnings to the console (e.g. that the native canvas is missing: the Home Assistant image leaves it
// out, as only drawing pages needs it). This thread reports through postMessage only, so its console stays quiet.
console.log = console.warn = () => {};

try {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(workerData.data || readFileSync(workerData.path));
  const task = pdfjs.getDocument({
    data,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
    standardFontDataUrl: `${join(root, 'standard_fonts')}/`,
    cMapUrl: `${join(root, 'cmaps')}/`,
    cMapPacked: true,
  });
  const pdf = await task.promise;
  const pages = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    pages.push(pageText((await page.getTextContent()).items));
    page.cleanup();
  }
  let title = '';
  try { title = String((await pdf.getMetadata())?.info?.Title || '').trim().slice(0, 200); } catch {}
  const outline = await outlineOf(pdf);
  await task.destroy();
  parentPort.postMessage({ ok: true, pages, outline, title });
} catch (e) {
  parentPort.postMessage({ ok: false, error: e?.name === 'PasswordException' ? 'The PDF is password-protected' : e?.name === 'InvalidPDFException' ? 'The file is not a valid PDF' : String(e?.message || e) });
}
