// LibreTexts archives (made with Kiwix's mindtouch2zim): the pages are data that a script would draw. This makes ordinary
// pages of them, with the formulas (TeX) as readable text. Ported to the Android app as Textbook.kt: change both.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const unesc = (s) => String(s).replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
  if (e[0] !== '#') return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[e.toLowerCase()];
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});

const SYMBOLS = Object.fromEntries(`alpha α beta β gamma γ delta δ epsilon ε varepsilon ε zeta ζ eta η theta θ vartheta θ iota ι kappa κ lambda λ mu μ nu ν xi ξ pi π rho ρ sigma σ tau τ upsilon υ phi φ varphi φ chi χ psi ψ omega ω
Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Phi Φ Psi Ψ Omega Ω
times × cdot · div ÷ pm ± mp ∓ ast ∗ star ⋆ circ ∘ bullet • leq ≤ le ≤ leqslant ≤ geq ≥ ge ≥ geqslant ≥ lt < gt > ll ≪ gg ≫ neq ≠ ne ≠ approx ≈ sim ~ simeq ≃ cong ≅ equiv ≡ propto ∝
to → rightarrow → longrightarrow → Rightarrow ⇒ implies ⇒ leftarrow ← Leftarrow ⇐ leftrightarrow ↔ Leftrightarrow ⇔ iff ⇔ mapsto ↦ uparrow ↑ downarrow ↓ rightleftharpoons ⇌
sum ∑ prod ∏ int ∫ iint ∬ oint ∮ partial ∂ nabla ∇ infty ∞ in ∈ notin ∉ subset ⊂ subseteq ⊆ supset ⊃ cap ∩ bigcap ⋂ cup ∪ bigcup ⋃ emptyset ∅ setminus ∖ forall ∀ exists ∃ neg ¬ land ∧ wedge ∧ lor ∨ vee ∨ therefore ∴ angle ∠ perp ⊥ parallel ∥ mid | vert | degree ° prime ′
ldots … cdots ⋯ dots … vdots ⋮ ddots ⋱ hbar ℏ ell ℓ langle ⟨ rangle ⟩ lfloor ⌊ rfloor ⌋ lceil ⌈ rceil ⌉ R ℝ N ℕ Z ℤ Q ℚ`.split(/\s+/).reduce((a, x, i) => { if (i % 2) a[a.length - 1].push(x); else a.push([x]); return a; }, []));
const SPACES = new Set(['quad', 'qquad', ',', ';', ':', ' ', 'space', '>']);
const SKIPPED = new Set(['left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'middle', 'displaystyle', 'textstyle', 'scriptstyle', 'limits', 'nolimits', 'nonumber', 'notag', 'hline', 'small', 'large', 'Large', 'rm', 'bf', 'it', 'boldmath', '!', 'mathstrut']);
const PLAIN = new Set(['mathrm', 'mathbf', 'mathbb', 'mathscr', 'mathcal', 'mathfrak', 'mathit', 'mathsf', 'boldsymbol', 'bs', 'pmb', 'operatorname', 'underbrace', 'overbrace', 'boxed', 'cancel', 'PageIndex', 'phantom']);
const TEXT = new Set(['text', 'textbf', 'textit', 'textrm', 'mbox', 'textnormal']);
const MARKS = { bar: '\u0304', overline: '\u0304', hat: '\u0302', widehat: '\u0302', tilde: '\u0303', widetilde: '\u0303', vec: '\u20d7', dot: '\u0307', ddot: '\u0308' };

/** A formula in TeX as HTML text: "\frac{a+1}{2}" is "(a+1)/2", powers and indexes are raised and lowered. */
export function tex(source) {
  const s = unesc(String(source).replace(/<[^>]*>/g, ' '));
  // Definitions for other formulas: nothing to show.
  if (/\\(newcommand|renewcommand|def|require|DeclareMathOperator)\b/.test(s)) return '';
  let i = 0;
  const blank = () => { while (/\s/.test(s[i] || '')) i++; };
  const command = () => { i++; const m = /^[a-zA-Z]+/.exec(s.slice(i, i + 40)); const c = m ? m[0] : s[i] || ''; i += c.length; return c; };
  /** The group that starts here as it is written, without its braces. */
  const raw = () => {
    blank();
    if (s[i] !== '{') return s[i] === '\\' ? `\\${command()}` : s[i++] || '';
    const from = ++i;
    for (let depth = 1; i < s.length; i++) { if (s[i] === '\\') i++; else if (s[i] === '{') depth++; else if (s[i] === '}' && !--depth) break; }
    return s.slice(from, i++);
  };
  const arg = (depth) => { blank(); if (s[i] === '{') { i++; return read(depth + 1); } return i < s.length ? one(depth + 1) : ''; };
  const wrap = (h) => (/^√?[\p{L}\p{N}\p{M}.]*$/u.test(h) || /^\([^()]*\)$/.test(h) ? h : `(${h})`);
  const one = (depth) => {
    if (depth > 60) { i++; return ''; }
    const c = s[i];
    if (c === '{') { i++; return read(depth + 1); }
    if (c === '^' || c === '_') { i++; const a = arg(depth).trim(); const t = c === '^' ? 'sup' : 'sub'; return /^[′∘]$/.test(a) ? a.replace('∘', '°') : `<${t}>${a}</${t}>`; }
    if (c !== '\\') { i++; return c === '-' ? '−' : c === "'" ? '′' : c === '~' || /\s/.test(c) ? ' ' : c === '&' ? ' ' : esc(c); }
    const k = command();
    if (k === '\\' || k === 'newline') { const m = /^\*?\[[^\]]{0,20}\]/.exec(s.slice(i, i + 24)); if (m) i += m[0].length; return '<br>'; }
    if (SPACES.has(k)) return ' ';
    if (SKIPPED.has(k)) { if (/^(left|right)$/.test(k) && s[i] === '.') i++; return ''; }
    if (/^[dtc]?frac$/.test(k)) { const a = arg(depth), b = arg(depth); return ` ${wrap(a.trim())}/${wrap(b.trim())} `; }
    if (/^[dt]?binom$/.test(k)) { const a = arg(depth), b = arg(depth); return `(${a} choose ${b})`; }
    if (k === 'sqrt') { let n = ''; blank(); if (s[i] === '[') { const e = s.indexOf(']', i); if (e > 0) { n = `<sup>${esc(s.slice(i + 1, e))}</sup>`; i = e + 1; } } return `${n}√${wrap(arg(depth).trim())}`; }
    if (TEXT.has(k)) return esc(raw().replace(/\\([%$#&_ ])/g, '$1').replace(/\\\(|\\\)|\$/g, ''));
    if (PLAIN.has(k)) return arg(depth);
    if (k === 'ce') return esc(raw().replace(/[{}]/g, (x, at, all) => (x === '{' && all[at - 1] === '^' ? '\u0001' : x === '}' ? '\u0002' : ''))).replace(/&#62;/g, '>').replace(/<?-+>/g, ' → ').replace(/\^(?:\u0001([^\u0002]*)\u0002|([0-9]*[+-]))/g, '<sup>$1$2</sup>').replace(/([A-Za-z)\]])_?(\d+)/g, '$1<sub>$2</sub>').replace(/[\u0001\u0002]/g, '');
    if (MARKS[k]) { const a = arg(depth).trim(); return /^[\p{L}\p{N}]$/u.test(a) ? a + MARKS[k] : /line|bar/.test(k) ? `<span style="text-decoration:overline">${a}</span>` : a; }
    if (k === 'begin' || k === 'end') { const name = raw(); if (k === 'begin' && /^(array|tabular)$/.test(name)) { blank(); if (s[i] === '{') raw(); } return ' '; }
    if (k === 'label') { raw(); return ''; }
    if (k === 'tag') return ` (${esc(raw())})`;
    if (Object.hasOwn(SYMBOLS, k)) return esc(SYMBOLS[k]);
    // "\sin", "\log", "\%": their own name is what is shown.
    return /^[a-zA-Z]{2,}$/.test(k) ? `${k} ` : esc(k);
  };
  const read = (depth) => { let out = ''; while (i < s.length) { if (s[i] === '}') { i++; if (depth) break; continue; } out += one(depth); } return out; };
  return read(0).replace(/ {2,}/g, ' ').replace(/^(\s|<br>)+|(\s|<br>)+$/g, '');
}

/** A page's own HTML with its formulas as text and without its scripts. */
export const formulas = (html) => html.replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
  .replace(/\\\(([\s\S]{0,8000}?)\\\)|\\\[([\s\S]{0,20000}?)\\\]|\\begin\{((?:align|equation|gather|eqnarray|multline)\*?)\}[\s\S]{0,20000}?\\end\{\3\}/g, (m, inline, block) => { const t = tex(inline ?? block ?? m); return !t ? '' : inline != null ? `<span class="tex">${t}</span>` : `<span class="tex-block">${t}</span>`; });

const show = (p) => formulas(esc(p.title));
const STYLE = '<style>.tex-block{display:block;text-align:center;margin:.8em 0;overflow-x:auto}table{border-collapse:collapse;display:block;overflow-x:auto}td,th{border:1px solid #ccc;padding:.25rem .5rem}.up,.turn{font-size:.9em;color:#555}.turn{border-top:1px solid #ccc;padding-top:.8rem;margin-top:2rem}.mt-sortable-listings-container{list-style:none;padding:0}.mt-sortable-listing-image img{max-width:6rem;max-height:6rem;vertical-align:middle;margin:.2rem .6rem .2rem 0}</style>';

/** The list of pages of an archive (content/shared.json): every page knows its place from its path, "Shelf/Book/01:_Chapter". */
export class Textbook {
  constructor(json) {
    const o = JSON.parse(json);
    this.site = /^https:\/\//.test(o.libraryOnlineUrl) ? o.libraryOnlineUrl.replace(/\/+$/, '') : null;
    this.pages = o.pages.filter((p) => /^\d+$/.test(p.id) && typeof p.path === 'string').map((p) => ({ id: String(p.id), title: unesc(p.title || p.path), path: p.path }));
    this.byId = new Map(this.pages.map((p, i) => [p.id, i]));
    this.byPath = new Map(this.pages.map((p) => [p.path, p]));
    this.root = this.byPath.get(o.rootPagePath || '') || this.pages[0];
    this.under = new Map();
    for (const p of this.pages) { const u = this.above(p); if (u) this.under.set(u.id, [...(this.under.get(u.id) || []), p]); }
    if (!this.root) throw new Error('no pages');
  }

  above(p) { if (!p.path) return null; const i = p.path.lastIndexOf('/'); return this.byPath.get(i < 0 ? '' : p.path.slice(0, i)) || null; }

  /**
   * A page as HTML. `body` is its stored text, or null; `up` leads from the page to the top of the archive ("../");
   * `has(id)` tells whether the archive holds a page.
   */
  page(p, body, up, has) {
    const link = (x, text = show(x)) => `<a href="${up}index/page_${x.id}">${text}</a>`;
    const linked = new Set();
    const html = formulas(body || '')
      .replace(/<a\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi, (m, attrs) => {
        const h = /\shref\s*=\s*"#\/([^"]*)"/i.exec(attrs);
        if (!h) return m;
        const [, path, anchor] = /^([^?#]*)(?:\?[^#]*?anchor=([^&#]*)|\?[^#]*)?/.exec(unesc(h[1]));
        let to = path;
        try { to = decodeURIComponent(path); } catch {}
        const x = this.byPath.get(to.replace(/\/$/, '').replace(/ /g, '_'));
        if (x) linked.add(x.id);
        const href = x && has(x.id) ? `${up}index/page_${x.id}${anchor ? `#${esc(anchor)}` : ''}` : this.site ? `${this.site}/${esc(path)}` : '#';
        return `<a${attrs.replace(h[0], ` href="${href}"`).replace(/\starget\s*=\s*"[^"]*"/i, '')}>`;
      })
      .replace(/(\ssrc\s*=\s*")content\/(data:)?/gi, (m, a, data) => a + (data || `${up}content/`));
    const above = [];
    for (let x = this.above(p); x && above.length < 20; x = this.above(x)) above.unshift(x);
    const inside = (this.under.get(p.id) || []).filter((x) => !linked.has(x.id) && has(x.id));
    const at = this.byId.get(p.id);
    const near = (step) => { for (let k = at + step, n = 0; this.pages[k] && n < 20; k += step, n++) if (has(this.pages[k].id)) return this.pages[k]; return null; };
    const before = near(-1), after = near(1);
    return `<html><head><meta charset="utf-8"><title>${show(p).replace(/<[^>]*>/g, '')}</title>${STYLE}</head><body>${above.length ? `<p class="up">${above.map((x) => (has(x.id) ? link(x) : show(x))).join(' › ')}</p>` : ''}<h1>${show(p)}</h1>${html}`
      + `${inside.length ? `<ul>${inside.map((x) => `<li>${link(x)}</li>`).join('')}</ul>` : !html.trim() ? '<p>This page is empty in this archive.</p>' : ''}`
      + `<p class="turn">${before ? `← ${link(before)}<br>` : ''}${after ? `${link(after)} →` : ''}</p></body></html>`;
  }
}
