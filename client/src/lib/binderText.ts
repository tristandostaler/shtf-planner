// Offline copy of the plan as Markdown or plain text, built from the rendered print binder (like the HTML copy in
// snapshot.ts). Tables become Markdown tables or aligned columns, check boxes become [ ] / [x], and the blank rows
// left for writing by hand are dropped. The Field tools calculators need JavaScript, so only the HTML copy has them.

export type TextFormat = 'md' | 'txt';

const BLOCK = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'TABLE', 'SECTION', 'DETAILS', 'BLOCKQUOTE', 'PRE', 'HR']);
const isBlock = (n: Node): n is HTMLElement => n instanceof HTMLElement && (BLOCK.has(n.tagName) || n.style.display === 'block');

// Underscores inside words and the ____ blanks left for writing by hand cannot start emphasis, so they stay as they are.
const mdEsc = (s: string) => s.replace(/([\\`*[\]<])/g, '\\$1').replace(/_+/g, (m, i, all) => (m.length >= 3 || (/\w/.test(all[i - 1] || '') && /\w/.test(all[i + m.length] || '')) ? m : m.replace(/_/g, '\\_')));

class Writer {
  out: string[] = [];
  /** Consecutive one-line blocks (steps, kit items, wallet-card lines), written as one list in Markdown. */
  private lines: string[] = [];
  constructor(private fmt: TextFormat) {}

  /** Inline text of a node: bold kept in Markdown, check boxes as [ ] / [x], block children joined with "; ". */
  inline(n: Node, pre = false): string {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n.textContent || '';
      const s = pre ? t : t.replace(/\s+/g, ' ');
      return this.fmt === 'md' ? mdEsc(s) : s;
    }
    if (!(n instanceof HTMLElement)) return '';
    if (n.classList.contains('box')) return n.classList.contains('on') ? '[x] ' : '[ ] ';
    if (n.tagName === 'BR') return pre ? '\n' : ' ';
    const keepPre = pre || /pre/.test(n.style.whiteSpace);
    const parts: string[] = [];
    let run = '';
    for (const c of n.childNodes) {
      if (isBlock(c)) { if (run.trim()) parts.push(run.trim()); run = ''; const t = this.inline(c, keepPre).trim(); if (t) parts.push(t); }
      else run += this.inline(c, keepPre);
    }
    if (run.trim()) parts.push(keepPre ? run : run.trim());
    const text = parts.join('; ');
    if (this.fmt === 'md' && (n.tagName === 'B' || n.tagName === 'STRONG') && text.trim()) return `**${text.trim()}**`;
    return text;
  }

  private flushLines() {
    if (!this.lines.length) return;
    const task = (l: string) => /^\[[ x]\] /.test(l);
    if (this.fmt === 'md') {
      if (this.lines.length === 1 && !task(this.lines[0])) this.out.push(`${this.lines[0]}\n\n`);
      else this.out.push(this.lines.map((l) => `- ${l}\n`).join('') + '\n');
    } else this.out.push(this.lines.map((l) => `${l}\n`).join('') + '\n');
    this.lines = [];
  }

  private para(text: string) {
    this.flushLines();
    const t = text.trim();
    // Markdown joins single line breaks (notes typed on several lines): keep them as hard breaks.
    if (t) this.out.push(`${this.fmt === 'md' ? t.replace(/\n/g, '  \n') : t}\n\n`);
  }

  private heading(level: number, text: string) {
    this.flushLines();
    const t = text.replace(/\s+/g, ' ').trim();
    if (!t) return;
    if (this.fmt === 'md') this.out.push(`${'#'.repeat(level)} ${t}\n\n`);
    else if (level === 1) this.out.push(`${t.toUpperCase()}\n${'='.repeat(Math.min(t.length, 72))}\n\n`);
    else if (level === 2) this.out.push(`\n${t}\n${'-'.repeat(Math.min(t.length, 72))}\n\n`);
    else this.out.push(`${t}\n\n`);
  }

  private list(el: HTMLElement) {
    this.flushLines();
    const ordered = el.tagName === 'OL';
    const items = [...el.children].filter((c) => c.tagName === 'LI').map((li, i) => `${ordered ? `${i + 1}.` : '-'} ${this.inline(li).trim()}`);
    if (items.length) this.out.push(items.join('\n') + '\n\n');
  }

  private table(el: HTMLTableElement) {
    this.flushLines();
    const cells = (tr: HTMLTableRowElement) => [...tr.cells].map((c) => this.inline(c).replace(/\s*\n\s*/g, ' ').trim());
    const head = el.tHead?.rows[0] ? cells(el.tHead.rows[0]) : null;
    const body = [...el.tBodies].flatMap((b) => [...b.rows]).map(cells).filter((r) => r.some((c) => c));
    if (!head) {
      // A key/value table (PACE plan): one "Key: value" line per row.
      const kv = body.map((r) => (r.length > 1 ? `${this.fmt === 'md' ? `**${r[0]}:**` : `${r[0]}:`} ${r.slice(1).join(' · ')}` : r[0]));
      if (kv.length) this.out.push(kv.map((l) => (this.fmt === 'md' ? `- ${l}` : l)).join('\n') + '\n\n');
      return;
    }
    if (!body.length) return;
    const width = Math.max(head.length, ...body.map((r) => r.length));
    const rows = [head, ...body].map((r) => Array.from({ length: width }, (_, i) => r[i] || ''));
    if (this.fmt === 'md') {
      const line = (r: string[]) => `| ${r.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`;
      this.out.push([line(rows[0]), `|${rows[0].map(() => ' --- ').join('|')}|`, ...rows.slice(1).map(line)].join('\n') + '\n\n');
    } else {
      const w = rows[0].map((_, i) => Math.max(3, ...rows.map((r) => [...r[i]].length)));
      const line = (r: string[]) => r.map((c, i) => c + ' '.repeat(w[i] - [...c].length)).join('  ').trimEnd();
      this.out.push([line(rows[0]), w.map((n) => '-'.repeat(n)).join('  '), ...rows.slice(1).map(line)].join('\n') + '\n\n');
    }
  }

  block(el: HTMLElement) {
    const tag = el.tagName;
    if (/^H[1-6]$/.test(tag)) return this.heading(Number(tag[1]), this.inline(el));
    if (tag === 'UL' || tag === 'OL') return this.list(el);
    if (tag === 'TABLE') return this.table(el as HTMLTableElement);
    if (tag === 'HR') { this.flushLines(); this.out.push(this.fmt === 'md' ? '---\n\n' : `${'-'.repeat(40)}\n\n`); return; }
    if (tag === 'P' || /pre/.test(el.style.whiteSpace)) {
      // A paragraph of display:block spans (the phonetic alphabet) reads better as one line per span.
      const kids = [...el.childNodes].filter((c) => c.nodeType !== Node.TEXT_NODE || c.textContent!.trim());
      if (kids.length > 1 && kids.every(isBlock)) { this.flushLines(); kids.forEach((k) => this.lines.push(this.inline(k).trim())); return this.flushLines(); }
      return this.para(this.inline(el));
    }
    if (![...el.childNodes].some(isBlock)) {
      // A one-line block: queued so neighbours form a list.
      const t = this.inline(el).trim();
      if (t) this.lines.push(t);
      return;
    }
    let run = '';
    for (const c of el.childNodes) {
      if (isBlock(c)) { if (run.trim()) this.para(run); run = ''; this.block(c); }
      else run += this.inline(c);
    }
    if (run.trim()) this.para(run);
    // Separate sections and wallet cards from what follows.
    if (el.classList.contains('binder-section') || el.classList.contains('wallet-card') || el.classList.contains('face')) this.flushLines();
  }

  done() {
    this.flushLines();
    // Markdown keeps two trailing spaces: they are the hard line breaks added in para().
    const out = this.out.join('');
    return (this.fmt === 'md' ? out : out.replace(/[ \t]+\n/g, '\n')).replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }
}

export function buildTextSnapshot(binder: HTMLElement, fmt: TextFormat, { household, savedAt }: { household: string; savedAt: Date }) {
  const root = binder.cloneNode(true) as HTMLElement;
  root.querySelectorAll('img, script, style, button, input, .no-print').forEach((n) => n.remove());
  const when = savedAt.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const w = new Writer(fmt);
  const note = `Offline copy of the ${household} emergency plan, saved ${when}. Things may have changed since; open Ready for the live plan. The Field tools calculators are only in the HTML copy.`;
  w.out.push(fmt === 'md' ? `> ${mdEsc(note)}\n\n` : `${note}\n\n`);
  w.block(root);
  return w.done();
}
