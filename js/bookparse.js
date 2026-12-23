// Разбор книг: EPUB (через JSZip) и обычный текст.

let jszipLoading = null;
function loadJSZip() {
  if (window.JSZip) return Promise.resolve(window.JSZip);
  if (!jszipLoading) {
    jszipLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/jszip.min.js';
      s.onload = () => resolve(window.JSZip);
      s.onerror = () => reject(new Error('Не загрузилась библиотека для EPUB'));
      document.head.appendChild(s);
    });
  }
  return jszipLoading;
}

const clean = s => s.replace(/\u00a0/g, ' ').replace(/[ \t\r\n]+/g, ' ').trim();

function resolvePath(base, href) {
  const parts = (base ? base.split('/') : []).concat(decodeURIComponent(href.split('#')[0]).split('/'));
  const out = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); }
  return out.join('/');
}

function blocksFromDoc(doc) {
  const body = doc.body || doc.documentElement;
  const paras = [];
  let title = '';
  const BLOCK = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,dt,dd';
  const els = body.querySelectorAll(BLOCK);
  if (!els.length) {
    for (const line of (body.textContent || '').split(/\n\s*\n/)) { const c = clean(line); if (c) paras.push(c); }
    return { title, paras };
  }
  for (const el of els) {
    if (el.parentElement && el.parentElement.closest(BLOCK)) continue; // вложенные блоки уже учтены
    // убираем сноски-ссылки и номера страниц
    el.querySelectorAll('sup, .pagenum, [epub\\:type="pagebreak"]').forEach(x => x.remove());
    const t = clean(el.textContent || '');
    if (!t) continue;
    if (/^h[1-3]$/i.test(el.tagName) && !title && !paras.length) { title = t; continue; }
    paras.push(t);
  }
  return { title, paras };
}

export async function parseEpub(arrayBuffer) {
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(arrayBuffer);
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const containerFile = zip.file('META-INF/container.xml');
  if (!containerFile) throw new Error('Это не похоже на EPUB');
  const container = xml(await containerFile.async('string'));
  const opfPath = container.querySelector('rootfile').getAttribute('full-path');
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';
  const opf = xml(await zip.file(opfPath).async('string'));
  const meta = (tag) => {
    const el = opf.getElementsByTagNameNS('*', tag)[0];
    return el ? clean(el.textContent) : '';
  };
  const title = meta('title') || 'Без названия';
  const author = meta('creator');
  const manifest = new Map();
  for (const it of opf.getElementsByTagNameNS('*', 'item')) manifest.set(it.getAttribute('id'), { href: it.getAttribute('href'), type: it.getAttribute('media-type') });
  const chapters = [];
  for (const ref of opf.getElementsByTagNameNS('*', 'itemref')) {
    const item = manifest.get(ref.getAttribute('idref'));
    if (!item || !/html|xml/.test(item.type || 'html')) continue;
    const f = zip.file(resolvePath(opfDir, item.href));
    if (!f) continue;
    const src = await f.async('string');
    let doc = new DOMParser().parseFromString(src, 'application/xhtml+xml');
    if (doc.querySelector('parsererror')) doc = new DOMParser().parseFromString(src, 'text/html');
    const { title: ct, paras } = blocksFromDoc(doc);
    const textLen = paras.reduce((n, p) => n + p.length, 0);
    if (textLen < 40) continue;
    // служебные страницы Project Gutenberg
    if (/project gutenberg/i.test(paras.slice(0, 3).join(' ')) && /license|terms of use/i.test(paras.join(' ').slice(0, 3000))) continue;
    chapters.push({ title: ct || `Часть ${chapters.length + 1}`, paras: splitLong(paras) });
  }
  if (!chapters.length) throw new Error('В книге не нашлось текста');
  return { title, author, chapters: splitHuge(chapters) };
}

// Обычный текст (в том числе .txt с Project Gutenberg)
export function parseTxt(text, fileName = '') {
  text = text.replace(/\r/g, '');
  let title = '', author = '';
  const tm = text.match(/^Title:\s*(.+)$/m); if (tm) title = tm[1].trim();
  const am = text.match(/^Author:\s*(.+)$/m); if (am) author = am[1].trim();
  const start = text.search(/\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG[^\n]*\n/i);
  if (start >= 0) text = text.slice(text.indexOf('\n', start) + 1);
  const end = text.search(/\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG/i);
  if (end >= 0) text = text.slice(0, end);
  const paras = text.split(/\n\s*\n/).map(p => clean(p)).filter(Boolean);
  const HEAD = /^(chapter|book|part|section|letter|act)\s+([0-9]+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|[a-z-]+teen|twenty[a-z-]*|thirty[a-z-]*)\b/i;
  const chapters = [];
  let curr = { title: 'Начало', paras: [] };
  for (const p of paras) {
    if (p.length < 80 && HEAD.test(p)) {
      if (curr.paras.length) chapters.push(curr);
      curr = { title: p, paras: [] };
    } else curr.paras.push(p);
  }
  if (curr.paras.length) chapters.push(curr);
  return { title: title || fileName.replace(/\.[^.]+$/, '') || 'Без названия', author, chapters: splitHuge(chapters.map(c => ({ ...c, paras: splitLong(c.paras) }))) };
}

// Слишком длинные абзацы режем по предложениям, чтобы удобно читать с телефона
function splitLong(paras) {
  const out = [];
  for (const p of paras) {
    if (p.length < 1500) { out.push(p); continue; }
    const parts = p.split(/(?<=[.!?])\s+/);
    let buf = '';
    for (const s of parts) { if ((buf + ' ' + s).length > 900 && buf) { out.push(buf); buf = s; } else buf = buf ? buf + ' ' + s : s; }
    if (buf) out.push(buf);
  }
  return out;
}

// Огромные главы делим на части по ~120 абзацев
function splitHuge(chapters) {
  const out = [];
  for (const c of chapters) {
    if (c.paras.length <= 160) { out.push(c); continue; }
    for (let i = 0, n = 1; i < c.paras.length; i += 120, n++) out.push({ title: `${c.title} (${n})`, paras: c.paras.slice(i, i + 120) });
  }
  return out;
}
