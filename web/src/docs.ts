// Help › User guide, Automation, Credits … and About: the guides are built into the program
// (GET api/docs/<name>) and shown here, so they open the same in a browser, the desktop window and
// on a phone. A small Markdown renderer: everything is escaped first, then headings, lists, tables,
// code, links, bold and italics are added back. Links to other guides open in place. Raw HTML blocks
// (the picture galleries in the guides) are rebuilt from a short list of safe tags and attributes,
// never passed through as they are; tables of pictures become a grid of cards.

import { findUpdate, showUpdate } from './updates';

export interface DocsBackend {
  json<T>(path: string, init?: RequestInit): Promise<T>;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Pictures from docs/assets small enough to ship inside the app (the tool dialogs, the guide's
 *  cover and the logo). Others, such as the big map screenshots, show their description instead. */
const BUNDLED: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob('../../docs/assets/{dialog-*,geospax-user-guide-cover,geospax-logo}.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
  ).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]),
);

/** The bundled URL of a guide picture (`assets/x.png`, `docs/assets/x.png`), or null. */
export function guideImage(src: string): string | null {
  const m = /^(?:\.\.?\/)*(?:docs\/)?assets\/([\w.-]+)$/.exec(src.trim());
  return m ? BUNDLED[m[1]] ?? null : null;
}

/** A link target in a guide: other guides and headings open in place, the web in a new tab. */
function linkAttrs(href: string): string | null {
  const doc = /^(?:\.\.?\/)*(?:docs\/)?([A-Za-z_]+)\.md(#.*)?$/.exec(href);
  if (doc) return `href="#" data-doc="${doc[1]}"`;
  if (/^https?:\/\//.test(href)) return `href="${esc(href)}" target="_blank" rel="noopener"`;
  if (href.startsWith('#')) return `href="#" data-anchor="${esc(href.slice(1))}"`;
  return null;
}

const unesc = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
/** Text inside an HTML block: escaped, but entities the author wrote (`&nbsp;`, `&amp;`) kept. */
const escText = (s: string) => s.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const HTML_TAGS = new Set(['table', 'thead', 'tbody', 'tr', 'td', 'th', 'p', 'div', 'span', 'b', 'strong', 'i', 'em', 'code', 'sup', 'sub', 'br', 'img', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'picture']);
const VOID = new Set(['br', 'img']);
/** Lines that start a raw HTML block. */
const HTML_START = /^\s*&lt;\/?(table|thead|tbody|tr|td|th|p|div|img|br|picture|source|h[1-6]|a)\b/;

/**
 * Rebuild a raw HTML block from the guides with only safe tags and attributes: no scripts, styles,
 * event handlers or outside pictures. Pictures shipped with the app are shown; others become their
 * description. A table of pictures turns into a responsive grid of cards.
 */
export function renderHtmlBlock(raw: string): string {
  const out: string[] = [];
  const open: string[] = [];
  let cell: string[] | null = null;
  const cards: string[] = [];
  let inTable = 0;
  const emit = (s: string) => (cell ?? out).push(s);
  const attr = (attrs: string, name: string) => {
    const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs);
    return m ? unesc(m[1] ?? m[2] ?? m[3] ?? '') : null;
  };
  for (const tok of raw.match(/<!--[\s\S]*?-->|<\/?[A-Za-z][^>]*>|[^<]+|</g) ?? []) {
    if (tok.startsWith('<!--')) continue;
    const t = /^<(\/?)([A-Za-z][\w-]*)([^>]*)>$/.exec(tok);
    if (!t) {
      emit(escText(tok));
      continue;
    }
    const [, close, nameRaw, attrs] = t;
    const name = nameRaw.toLowerCase();
    if (!HTML_TAGS.has(name)) continue; // anything else (script, style, source …) is dropped
    if (name === 'table') {
      if (!close) inTable++;
      else if (inTable) {
        inTable--;
        if (!inTable) out.push(`<div class="doc-gallery">${cards.splice(0).join('')}</div>`);
      }
      continue;
    }
    if (['thead', 'tbody', 'tr'].includes(name) && inTable) continue;
    if ((name === 'td' || name === 'th') && inTable) {
      if (!close) cell = [];
      else if (cell) {
        const body = cell.join('').replace(/^(\s|<br>)+|(\s|<br>)+$/g, '').replace(/(<img [^>]*>|<span class="doc-alt">[^<]*<\/span>)\s*<br>/g, '$1');
        if (body) cards.push(`<figure class="doc-card">${body}</figure>`);
        cell = null;
      }
      continue;
    }
    if (VOID.has(name)) {
      if (close) continue;
      if (name === 'br') emit('<br>');
      else {
        const src = attr(attrs, 'src') ?? '';
        const alt = attr(attrs, 'alt') ?? '';
        const url = guideImage(src);
        const width = /^\d{1,4}$/.test(attr(attrs, 'width') ?? '') ? ` width="${attr(attrs, 'width')}"` : '';
        if (url) emit(`<img src="${esc(url)}" alt="${esc(alt)}"${width} loading="lazy" />`);
        // outside pictures (status badges) are not fetched; a missing screenshot shows what it shows
        else if (alt && !/^https?:/i.test(src)) emit(`<span class="doc-alt">${esc(alt)}</span>`);
      }
      continue;
    }
    if (close) {
      const at = Math.max(open.lastIndexOf(name), name === 'a' ? open.lastIndexOf('a-') : -1);
      if (at < 0) continue;
      while (open.length > at) {
        const n = open.pop()!;
        if (n !== 'a-') emit(`</${n}>`);
      }
      continue;
    }
    if (name === 'a') {
      const link = linkAttrs(attr(attrs, 'href') ?? '');
      if (link) {
        open.push('a');
        emit(`<a ${link}>`);
      } else open.push('a-'); // a link to a file outside the guides: keep the text only
      continue;
    }
    const centred = /^(p|div|h[1-6])$/.test(name) && (attr(attrs, 'align') ?? '').toLowerCase() === 'center';
    open.push(name);
    emit(`<${name}${centred ? ' class="doc-center"' : ''}>`);
  }
  // close whatever the block left open (unbalanced markup cannot leak past the block)
  while (open.length) {
    const n = open.pop()!;
    if (n !== 'a-') emit(`</${n}>`);
  }
  if (cards.length) out.push(`<div class="doc-gallery">${cards.join('')}</div>`);
  const html = out.join('').trim();
  // a block left with only empty paragraphs (e.g. pictures with no description) shows nothing
  return html.replace(/<a [^>]*>\s*<\/a>/g, '').replace(/<(p|div|h[1-6])( class="doc-center")?>\s*<\/\1>/g, '').trim();
}

/** Inline Markdown on already-escaped text. */
function inline(s: string): string {
  const codes: string[] = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // images: alt text only (the guides are text)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, href) => {
      const link = linkAttrs(unesc(href));
      return link ? `<a ${link}>${text}</a>` : text;
    })
    .replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, '$1<i>$2</i>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[Number(i)]}</code>`);
}

const slug = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');

export function renderMarkdown(md: string): string {
  const lines = esc(md.replace(/\r/g, '')).split('\n');
  const out: string[] = [];
  let i = 0;
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim()));
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const code: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) code.push(lines[i]);
      out.push(`<pre><code>${code.join('\n')}</code></pre>`);
      i++;
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    if (h) {
      const text = inline(h[2]);
      out.push(`<h${h[1].length} id="${slug(text)}">${text}</h${h[1].length}>`);
      i++;
      continue;
    }
    if (/^\s*\|/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      const head = cells(l);
      const rows: string[][] = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      out.push(`<div class="doc-table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
        .join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      const items: string[] = [];
      while (i < lines.length && (/^\s*([-*]|\d+\.)\s+/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const m = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(lines[i]);
        if (m && !/^\s{4,}/.test(lines[i])) items.push(m[1]);
        else items[items.length - 1] += ' ' + lines[i].trim();
        i++;
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</${tag}>`);
      continue;
    }
    if (/^&gt;\s?/.test(l)) {
      const q: string[] = [];
      for (; i < lines.length && /^&gt;\s?/.test(lines[i]); i++) q.push(lines[i].replace(/^&gt;\s?/, ''));
      out.push(`<blockquote>${inline(q.join(' '))}</blockquote>`);
      continue;
    }
    if (/^\s*(---+|\*\*\*+)\s*$/.test(l)) {
      out.push('<hr>');
      i++;
      continue;
    }
    if (HTML_START.test(l)) {
      const block: string[] = [];
      for (; i < lines.length && lines[i].trim(); i++) block.push(lines[i]);
      const html = renderHtmlBlock(unesc(block.join('\n')));
      if (html) out.push(html);
      continue;
    }
    if (!l.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*\||\s*([-*]|\d+\.)\s+|&gt;)/.test(lines[i])) para.push(lines[i++]);
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    else i++;
  }
  return out.join('\n');
}

export class DocsViewer {
  private modal: HTMLElement;
  private body: HTMLElement;
  private title: HTMLElement;
  private history: string[] = [];

  constructor(private backend: DocsBackend) {
    this.modal = document.createElement('div');
    this.modal.className = 'modal docs-modal';
    this.modal.hidden = true;
    this.modal.innerHTML = `<div class="sheet docs-sheet" role="dialog" aria-modal="true" aria-label="Help">
      <header><button type="button" class="docs-back" aria-label="Back" hidden>←</button><b class="docs-title">Help</b>
      <button type="button" data-close aria-label="Close">✕</button></header>
      <div class="body docs-body"></div></div>`;
    document.body.append(this.modal);
    this.body = this.modal.querySelector('.docs-body')!;
    this.title = this.modal.querySelector('.docs-title')!;
    const back = this.modal.querySelector<HTMLButtonElement>('.docs-back')!;
    this.modal.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === this.modal || t.closest('[data-close]')) return this.close();
      if (t === back) {
        this.history.pop();
        const prev = this.history.pop();
        if (prev) void this.open(prev);
        return;
      }
      const a = t.closest('a') as HTMLAnchorElement | null;
      if (a?.dataset.doc) {
        e.preventDefault();
        void this.open(a.dataset.doc);
      } else if (a?.dataset.anchor) {
        e.preventDefault();
        this.body.querySelector(`#${CSS.escape(a.dataset.anchor)}`)?.scrollIntoView({ block: 'start' });
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.modal.hidden) this.close();
    });
  }

  close() {
    this.modal.hidden = true;
    this.history = [];
  }

  private show(title: string, html: string) {
    this.modal.classList.remove('docs-framed');
    this.title.textContent = title;
    this.body.innerHTML = html;
    this.body.scrollTop = 0;
    this.modal.querySelector<HTMLButtonElement>('.docs-back')!.hidden = this.history.length < 2;
    this.modal.hidden = false;
  }

  /** Open a guide by name or link (`USER_GUIDE`, `docs/AUTOMATION.md#2-recipes`): on the help page
   *  (help.html) in a browser tab or, on the desktop, its own window; in this viewer if that fails. */
  async open(name: string) {
    const key = name.replace(/^.*\//, '').replace(/\.md(#.*)?$/, '');
    const anchor = /#(.+)$/.exec(name)?.[1];
    this.openFramed(key + (anchor ? `/${anchor}` : ''));
  }

  /** The full help page (search, contents, guides) inside the app, in a large in-app panel: no
   *  pop-up browser tab or extra window. Links between guides stay in the panel. */
  openFramed(route: string) {
    this.history = [];
    this.title.textContent = 'GeoSpaX Help';
    this.modal.classList.add('docs-framed');
    let f = this.body.querySelector<HTMLIFrameElement>('iframe.help-frame');
    if (!f) {
      this.body.innerHTML = '';
      f = Object.assign(document.createElement('iframe'), { className: 'help-frame', title: 'GeoSpaX Help' });
      this.body.append(f);
    }
    const url = `help.html#${route}`;
    if (f.getAttribute('src')?.split('#')[0] === 'help.html' && f.contentWindow) f.contentWindow.location.hash = route;
    else f.src = url;
    this.modal.querySelector<HTMLButtonElement>('.docs-back')!.hidden = true;
    this.modal.hidden = false;
  }

  /** The guide inside the app (the fallback when no help page can open). */
  async openHere(key: string) {
    this.history.push(key);
    this.show('Help', '<p class="muted">Loading…</p>');
    try {
      const d = await this.backend.json<{ title: string; markdown: string }>(`api/docs/${encodeURIComponent(key)}`);
      this.show(d.title, `<article class="doc">${renderMarkdown(d.markdown)}</article>`);
    } catch (err) {
      this.show('Help', `<p>This guide could not be opened: ${esc(String((err as Error).message ?? err))}</p>`);
    }
  }

  /** Help › About GeoSpaX: logo, version, a check for updates (GitHub releases) and links. */
  async about(edition: string) {
    let version = '';
    try {
      version = (await this.backend.json<{ version: string }>('api/health')).version;
    } catch {
      /* offline: show the rest */
    }
    this.history = ['about'];
    const repo = 'https://github.com/jmozez/geospax';
    const link = (href: string, label: string, sub: string) =>
      `<a class="about-link" href="${href}" target="_blank" rel="noopener"><b>${esc(label)}</b><small>${esc(sub)}</small><span aria-hidden="true">↗</span></a>`;
    const doc = (key: string, label: string, sub: string) =>
      `<a class="about-link" href="#" data-doc="${key}"><b>${esc(label)}</b><small>${esc(sub)}</small><span aria-hidden="true">›</span></a>`;
    this.show(
      'About GeoSpaX',
      `<div class="about">
        <img src="geospax-logo.png" alt="GeoSpaX logo" class="about-logo">
        <h2>GeoSpaX</h2>
        <p>Spatial analysis and automatic mapping: data in, a finished map and report out. Desktop, web and phone, from one engine (Rust, GDAL).</p>
        <div class="about-card">
          <div class="about-row"><span>Version</span><code>${esc(version || 'unknown')}</code></div>
          <div class="about-row"><span>Edition</span><code>${esc(edition || 'web')}</code></div>
          <div class="about-row"><button type="button" class="about-check">Check for updates</button><span class="about-update" aria-live="polite"></span></div>
        </div>
        <h3 class="about-h">General</h3>
        <div class="about-card links">
          ${link('https://geospax.in4metrix.dev', 'Official website', 'geospax.in4metrix.dev')}
          ${link('https://geospax.in4metrix.dev/#download', 'Downloads', 'Windows, Linux, Android and the web app')}
          ${link(repo, 'Source code', 'github.com/jmozez/geospax')}
          ${link(`${repo}/issues`, 'Report a problem', 'Bugs and ideas on GitHub')}
          ${doc('USER_GUIDE', 'User guide', 'How to use every part of the program')}
          ${doc('CHANGELOG', "What's new", 'Changes in each version')}
          ${doc('THIRD_PARTY_NOTICES', 'Credits and licences', 'Open-source parts and data sources')}
        </div>
        <p class="about-foot">© <a href="https://www.in4metrix.dev" target="_blank" rel="noopener">in4metrix</a> · MIT licence</p>
      </div>`,
    );
    const btn = document.querySelector<HTMLButtonElement>('.about-check');
    const out = document.querySelector<HTMLElement>('.about-update');
    btn?.addEventListener('click', async () => {
      if (!out) return;
      btn.disabled = true;
      out.className = 'about-update';
      out.textContent = 'Checking…';
      try {
        const u = await findUpdate(version);
        if (u) {
          out.className = 'about-update new';
          showUpdate(out, u);
        } else {
          out.className = 'about-update ok';
          out.textContent = `You have the latest version (${version})`;
        }
      } catch (e) {
        out.className = 'about-update err';
        out.innerHTML = `Could not check (${esc(String((e as Error).message ?? e))}) · <a href="${repo}/releases" target="_blank" rel="noopener">Open the downloads page</a>`;
      } finally {
        btn.disabled = false;
      }
    });
  }
}

/** Is version a newer than b? (1.2.10 > 1.2.9; a pre-release such as 3.0.0-rc1 is older than 3.0.0) */
export function newer(a: string, b: string): boolean {
  const parse = (v: string) => { const [core, pre] = v.replace(/^v/, '').split('-'); return { n: core.split('.').map((x) => parseInt(x, 10) || 0), pre }; };
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if ((x.n[i] ?? 0) !== (y.n[i] ?? 0)) return (x.n[i] ?? 0) > (y.n[i] ?? 0);
  return !x.pre && !!y.pre;
}
