import { BASE } from './api';
import { isImage } from './images';

/** Most documents the assistant takes per message (the server enforces the same limit). */
export const MAX_DOCUMENTS = 5;
/** Largest file we try to read, before text extraction. */
const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Text sent per document; the server cuts at the same size. */
const MAX_CHARS = 150_000;

/** file_id: a PDF's file, uploaded so it can be kept as a manual or receipt later. */
export type Doc = { name: string; text: string; shortened?: boolean; file_id?: number; /** Already stored with a sent message that is being edited; its text stays on the server. */ id?: number };

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|xml|html?|ics|vcf|yaml|yml|log|rtf|ini|cfg|conf|tex|srt|gpx|kml)$/i;

export const DOCUMENT_ACCEPT = '.pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.xml,.html,.htm,.ics,.vcf,.yaml,.yml,.log,.rtf,.gpx,.kml,application/pdf,text/*';

export const isDocument = (f: File) =>
  !isImage(f) && (f.type === 'application/pdf' || /\.(pdf|docx)$/i.test(f.name) || f.type.startsWith('text/') || TEXT_EXT.test(f.name) || f.type === 'application/json' || f.type === 'application/xml');

const clean = (s: string) => s.replace(/\u0000/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function stripHtml(html: string) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('script,style,noscript').forEach((n) => n.remove());
  return d.body?.innerText || d.body?.textContent || '';
}

function stripRtf(rtf: string) {
  return rtf.replace(/\\par[d]?/g, '\n').replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\{\\\*[^{}]*\}/g, '').replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '');
}

async function readPdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const pdf = await task.promise;
  let out = '';
  try {
    for (let i = 1; i <= pdf.numPages && out.length < MAX_CHARS; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      let line = '';
      let text = '';
      for (const it of content.items as any[]) {
        if (!('str' in it)) continue;
        line += it.str;
        if (it.hasEOL) { text += `${line}\n`; line = ''; } else if (it.str && !/\s$/.test(it.str)) line += ' ';
      }
      text += line;
      out += `${pdf.numPages > 1 ? `\n--- page ${i} of ${pdf.numPages} ---\n` : ''}${text}\n`;
      page.cleanup();
    }
  } finally { task.destroy(); }
  return out;
}

/** Word documents are zip files: find word/document.xml, inflate it, keep the paragraphs. */
async function readDocx(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error(`${file.name} is not a valid Word document`);
  let p = dv.getUint32(eocd + 16, true);
  const count = dv.getUint16(eocd + 10, true);
  for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name !== 'word/document.xml') continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = buf.subarray(start, start + csize);
    let xml: string;
    if (method === 0) xml = new TextDecoder().decode(raw);
    else if (method === 8) xml = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    else throw new Error(`${file.name} uses an unsupported compression`);
    const text = xml
      .replace(/<w:tab\/>/g, '\t').replace(/<w:(br|cr)\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n').replace(/<\/w:tc>/g, ' | ')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    return text;
  }
  throw new Error(`${file.name} has no readable text`);
}

/** Reads a document in the browser and returns its text, so the server needs no file parsers. */
export async function fileToDoc(file: File): Promise<Doc> {
  if (file.size > MAX_FILE_BYTES) throw new Error(`${file.name} is too large (max ${MAX_FILE_BYTES / 1024 / 1024} MB)`);
  let text: string;
  try {
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) text = (await readPdf(file)).replace(/ {2,}/g, ' '); // items are joined with a space where the PDF has none
    else if (/\.docx$/i.test(file.name)) text = await readDocx(file);
    else {
      text = await file.text();
      if (/\.html?$/i.test(file.name) || file.type === 'text/html') text = stripHtml(text);
      else if (/\.rtf$/i.test(file.name)) text = stripRtf(text);
    }
  } catch (e: any) {
    if (/Failed to fetch dynamically|Importing a module/i.test(e?.message || '')) throw new Error('Could not load the PDF reader. Check your connection and try again.');
    throw e instanceof Error && e.message.includes(file.name) ? e : new Error(`Could not read ${file.name}${e?.message ? `: ${e.message}` : ''}`);
  }
  text = clean(text);
  if (!text) throw new Error(`${file.name} has no text I can read${/\.pdf$/i.test(file.name) ? ' (is it a scan? Send photos of the pages instead)' : ''}`);
  const shortened = text.length > MAX_CHARS;
  return { name: file.name, text: shortened ? text.slice(0, MAX_CHARS) : text, ...(shortened ? { shortened } : {}) };
}

const isPdfFile = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** Uploads a PDF attached in the chat to the server's manual store; returns its file id. */
async function uploadChatPdf(file: File): Promise<number> {
  const res = await fetch(`${BASE}/api/chats/files`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/pdf', 'x-file-name': encodeURIComponent(file.name) }, body: file });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `Upload failed (${res.status})`);
  return data.file_id;
}

/**
 * A file attached in the chat, ready to send: its text, and for a PDF also the file itself, kept on the server so it
 * can become a manual or receipt. A PDF without readable text (a scan) is still attached when its upload worked.
 */
export async function attachDocument(file: File): Promise<Doc> {
  if (!isPdfFile(file)) return fileToDoc(file);
  const [text, up] = await Promise.allSettled([fileToDoc(file), uploadChatPdf(file)]);
  const file_id = up.status === 'fulfilled' ? up.value : undefined;
  if (text.status === 'fulfilled') return { ...text.value, ...(file_id ? { file_id } : {}) };
  if (file_id) return { name: file.name, text: '', file_id };
  throw text.reason;
}

export const formatChars = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k characters` : `${n} characters`);
