// Раздел «Книги»: библиотека, каталог Project Gutenberg, читалка с озвучкой.
import { db, uid, getSetting } from './db.js';
import { esc, sentences, tokenize, plural } from './text.js';
import { $, $$, icon, toast, setHeader, openSheet, closeSheet, confirmDialog, pickFile, readText } from './ui.js';
import { parseEpub, parseTxt } from './bookparse.js';
import { wordClass, onWordsChange, allWords } from './store.js';
import { refreshMarks, flash } from './interactive.js';
import { openWordSheet } from './wordsheet.js';
import { speak, stopSpeaking, ttsAvailable } from './tts.js';
import { setSetting } from './db.js';

async function proxied(url) {
  const proxy = (await getSetting('proxyUrl', '')).replace(/\/+$/, '');
  if (!proxy) throw new Error('NO_PROXY');
  return proxy + '/?url=' + encodeURIComponent(url);
}

function bookProgress(b) {
  const total = b.chapters.length;
  const ch = (b.progress && b.progress.ch) || 0;
  return total ? Math.round(ch / total * 100) : 0;
}

// ===== Библиотека =====
export async function booksList(root) {
  setHeader('Книги', { action: `<button class="icon-btn" data-a="import" aria-label="Импорт файла">${icon.file}</button>` });
  const books = (await db.all('books')).sort((a, b) => (b.lastRead || b.created) - (a.lastRead || a.created));
  const words = allWords();
  root.innerHTML = `
    <div class="row gap">
      <a class="btn primary grow" href="#catalog">${icon.search} Каталог книг</a>
      <button class="btn ghost grow" data-a="import">${icon.file} Свой файл</button>
    </div>
    ${books.length ? `<div class="list">${books.map(b => {
      const n = words.filter(w => w.contexts.some(c => c.source && c.source.bookId === b.id)).length;
      const pct = bookProgress(b);
      return `<div class="book">
        <a class="book-main" href="#read-${esc(b.id)}">
          <div class="cover" style="--h:${hue(b.title)}"><span>${esc(b.title.slice(0, 40))}</span></div>
          <div class="grow">
            <div class="t1">${esc(b.title)}</div>
            <div class="muted">${esc(b.author || 'автор неизвестен')}</div>
            <div class="muted small">Глава ${((b.progress && b.progress.ch) || 0) + 1} из ${b.chapters.length}${n ? ` · <span class="acc">+${n} ${plural(n, 'слово', 'слова', 'слов')}</span>` : ''}</div>
            <div class="bar"><i style="width:${pct}%"></i></div>
          </div>
        </a>
        <button class="icon-btn" data-del="${esc(b.id)}" aria-label="Удалить книгу">${icon.trash}</button>
      </div>`;
    }).join('')}</div>` : `
      <div class="empty">
        <div class="empty-art">${icon.book}</div>
        <h2>Читай с переводом по тапу</h2>
        <p>Найди книгу в каталоге Project Gutenberg — там десятки тысяч бесплатных книг на английском — или открой свой файл EPUB или TXT.</p>
      </div>`}`;

  const onClick = async e => {
    if (e.target.closest('[data-a="import"]')) {
      const f = await pickFile('.epub,.txt,application/epub+zip,text/plain');
      if (!f) return;
      toast('Открываю книгу…', 10000);
      try {
        const book = /\.epub$/i.test(f.name) || f.type === 'application/epub+zip'
          ? await parseEpub(await f.arrayBuffer())
          : parseTxt(await readText(f), f.name);
        const rec = { id: uid(), ...book, source: 'file', created: Date.now(), lastRead: Date.now(), progress: { ch: 0, para: 0 } };
        await db.put('books', rec);
        toast('Книга добавлена');
        location.hash = '#read-' + rec.id;
      } catch (err) { toast(err.message || 'Не удалось открыть файл'); }
    }
    const d = e.target.closest('[data-del]');
    if (d) {
      const b = await db.get('books', d.dataset.del);
      if (await confirmDialog(`Удалить «${b.title}»? Сохранённые слова останутся.`, { ok: 'Удалить', danger: true })) {
        await db.del('books', b.id);
        booksList(root);
      }
    }
  };
  root.onclick = onClick;
  const hdr = e => { if (e.target.closest('#hdr-action [data-a="import"]')) onClick(e); };
  $('#app').addEventListener('click', hdr);
  return () => $('#app').removeEventListener('click', hdr);
}

function hue(t) { let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

// ===== Каталог Project Gutenberg =====
let lastSearch = '';
export async function catalogView(root) {
  setHeader('Каталог книг', { back: '#books' });
  const proxy = await getSetting('proxyUrl', '');
  if (!proxy) {
    root.innerHTML = `<div class="card">
      <h3>Нужна одна настройка</h3>
      <p>Каталог Project Gutenberg открывается через маленькую бесплатную серверную функцию на Cloudflare. Её нужно один раз создать и вставить адрес в настройки — инструкция там же.</p>
      <a class="btn primary" href="#settings">Открыть настройки</a>
      <p class="muted small">А пока можно скачать книгу в EPUB с gutenberg.org в Safari и открыть её кнопкой «Свой файл».</p>
    </div>`;
    return;
  }
  root.innerHTML = `
    <form class="search" id="cat-form">
      <input class="input" id="cat-q" type="search" placeholder="Название или автор, по-английски" value="${esc(lastSearch)}" autocomplete="off">
      <button class="btn primary" type="submit">${icon.search}</button>
    </form>
    <div class="row gap wrap pad-y" id="cat-topics">
      ${['Adventure', 'Fantasy', 'Science fiction', 'Detective', 'Children', 'Short stories', 'Horror', 'Humor'].map(t => `<button class="chip" data-topic="${t}">${t}</button>`).join('')}
    </div>
    <div id="cat-res"><p class="muted center pad">Загружаю популярные книги…</p></div>`;

  const res = $('#cat-res', root);
  const load = async (params, label) => {
    res.innerHTML = `<p class="muted center pad">${esc(label)}</p>`;
    try {
      const r = await fetch(await proxied('https://gutendex.com/books/?languages=en&' + params));
      if (!r.ok) throw new Error('Каталог не ответил (' + r.status + ')');
      const data = await r.json();
      const items = (data.results || []).filter(b => pickFormat(b.formats));
      res.innerHTML = items.length ? `<div class="list">${items.map(b => `
        <div class="cat-item">
          <div class="grow">
            <div class="t1">${esc(b.title)}</div>
            <div class="muted">${esc((b.authors || []).map(a => a.name.split(',').reverse().join(' ').trim()).join(', ') || 'автор неизвестен')}</div>
            <div class="muted small">${(b.download_count || 0).toLocaleString('ru')} скачиваний</div>
          </div>
          <button class="btn small primary" data-add="${b.id}">Добавить</button>
        </div>`).join('')}</div>` : '<p class="muted center pad">Ничего не нашлось. Попробуй другое название по-английски.</p>';
      res._items = items;
    } catch (err) {
      res.innerHTML = `<div class="card err">${esc(err.message === 'NO_PROXY' ? 'Нет адреса прокси в настройках' : err.message)}<br><span class="muted small">Проверь адрес прокси в настройках.</span></div>`;
    }
  };

  $('#cat-form', root).addEventListener('submit', e => {
    e.preventDefault();
    const q = $('#cat-q', root).value.trim();
    lastSearch = q;
    load(q ? 'search=' + encodeURIComponent(q) : '', 'Ищу…');
  });
  root.addEventListener('click', async e => {
    const t = e.target.closest('[data-topic]');
    if (t) { load('topic=' + encodeURIComponent(t.dataset.topic.toLowerCase()), 'Ищу…'); return; }
    const a = e.target.closest('[data-add]');
    if (!a) return;
    const b = (res._items || []).find(x => String(x.id) === a.dataset.add);
    if (!b) return;
    a.disabled = true; a.textContent = 'Загружаю…';
    try {
      const fmt = pickFormat(b.formats);
      const r = await fetch(await proxied(fmt.url));
      if (!r.ok) throw new Error('Не удалось скачать книгу');
      const book = fmt.epub ? await parseEpub(await r.arrayBuffer()) : parseTxt(await r.text());
      const authors = (b.authors || []).map(x => x.name.split(',').reverse().join(' ').trim()).join(', ');
      const rec = { id: uid(), ...book, title: b.title || book.title, author: authors || book.author, source: 'gutenberg:' + b.id, created: Date.now(), lastRead: Date.now(), progress: { ch: 0, para: 0 } };
      await db.put('books', rec);
      toast('Книга добавлена');
      location.hash = '#read-' + rec.id;
    } catch (err) {
      a.disabled = false; a.textContent = 'Добавить';
      toast(err.message || 'Ошибка загрузки');
    }
  });
  load(lastSearch ? 'search=' + encodeURIComponent(lastSearch) : '', 'Загружаю популярные книги…');
}

function pickFormat(formats = {}) {
  const keys = Object.keys(formats);
  const epub = keys.find(k => k.startsWith('application/epub+zip'));
  if (epub) return { url: formats[epub], epub: true };
  const txt = keys.find(k => k.startsWith('text/plain') && !/\.zip$/.test(formats[k]));
  if (txt) return { url: formats[txt], epub: false };
  return null;
}

// ===== Читалка =====
const RATES = [0.8, 0.9, 1, 1.1, 1.25];

export async function readerView(root, id) {
  const book = await db.get('books', id);
  if (!book) { location.hash = '#books'; return; }
  setHeader(book.title, { back: '#books', action: `<button class="icon-btn" data-a="toc" aria-label="Оглавление">${icon.list}</button>` });
  book.lastRead = Date.now();
  book.progress = book.progress || { ch: 0, para: 0 };
  let ch = Math.min(book.progress.ch || 0, book.chapters.length - 1);
  let rate = await getSetting('ttsRate', 1);
  let fontSize = +(localStorage.getItem('readerSize') || 19);
  let reading = false;
  let readIdx = 0;
  let sents = [];
  let saveT = 0;

  root.innerHTML = `
    <div class="reader" id="reader" style="--fs:${fontSize}px">
      <div class="rd-title" id="rd-title"></div>
      <article class="rd-text" id="rd-text"></article>
      <div class="rd-nav row gap">
        <button class="btn ghost grow" data-a="prev-ch">← Назад</button>
        <button class="btn ghost grow" data-a="next-ch">Дальше →</button>
      </div>
    </div>
    <div class="rd-bar">
      <button class="pill" data-a="rate" id="rd-rate">${rate}×</button>
      <button class="icon-btn big primary-ic" data-a="tts" id="rd-tts" aria-label="Читать вслух">${icon.play}</button>
      <div class="rd-prog muted small" id="rd-prog"></div>
    </div>`;
  const text = $('#rd-text', root);

  const renderChapter = (scrollToPara = 0) => {
    const c = book.chapters[ch];
    $('#rd-title', root).textContent = c.title;
    let si = 0;
    text.innerHTML = c.paras.map((p, pi) => `<p data-p="${pi}">${sentences(p).map(s => `<span class="s" data-s="${si++}">${tokenize(s).map(t => t.w ? `<span class="w ${wordClass(t.t)}">${esc(t.t)}</span>` : esc(t.t)).join('')}</span>`).join(' ')}</p>`).join('');
    sents = $$('.s', text);
    $('#rd-prog', root).textContent = `Глава ${ch + 1} из ${book.chapters.length}`;
    const target = text.querySelector(`p[data-p="${scrollToPara}"]`);
    if (scrollToPara && target) target.scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
    saveProgress();
  };

  const firstVisiblePara = () => {
    const top = 70;
    for (const p of text.children) { if (p.getBoundingClientRect().bottom > top) return +p.dataset.p; }
    return 0;
  };
  const saveProgress = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => { book.progress = { ch, para: firstVisiblePara() }; db.put('books', book); }, 400);
  };

  const goChapter = d => {
    const n = ch + d;
    if (n < 0 || n >= book.chapters.length) { toast(d > 0 ? 'Это последняя глава' : 'Это первая глава'); return false; }
    ch = n;
    renderChapter(0);
    return true;
  };

  const stopReading = () => {
    reading = false;
    stopSpeaking();
    sents.forEach(s => s.classList.remove('reading'));
    $('#rd-tts', root).innerHTML = icon.play;
  };
  const readLoop = async () => {
    while (reading) {
      if (readIdx >= sents.length) {
        if (!goChapter(1)) { stopReading(); return; }
        readIdx = 0;
        await new Promise(r => setTimeout(r, 400));
        continue;
      }
      const el = sents[readIdx];
      sents.forEach(s => s.classList.remove('reading'));
      el.classList.add('reading');
      const r = el.getBoundingClientRect();
      if (r.top < 80 || r.bottom > innerHeight - 140) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const ok = await speak(el.textContent, { rate });
      if (!reading) return;
      if (!ok) { stopReading(); return; }
      readIdx++;
    }
  };
  const startReading = () => {
    if (!ttsAvailable()) { toast('Озвучка недоступна на этом устройстве'); return; }
    const p = firstVisiblePara();
    const first = text.querySelector(`p[data-p="${p}"] .s`);
    readIdx = first ? sents.indexOf(first) : 0;
    reading = true;
    $('#rd-tts', root).innerHTML = icon.pause;
    readLoop();
  };

  const openToc = () => {
    const body = openSheet(`
      <h3 class="sheet-title">Оглавление</h3>
      <div class="row gap pad-y"><span class="muted grow">Размер текста</span>
        <button class="btn small ghost" data-fs="-1">A−</button><button class="btn small ghost" data-fs="1">A+</button></div>
      <div class="toc">${book.chapters.map((c, i) => `<button class="toc-i ${i === ch ? 'on' : ''}" data-ch="${i}">${esc(c.title)}</button>`).join('')}</div>`, { tall: true });
    const on = body.querySelector('.toc-i.on');
    if (on) on.scrollIntoView({ block: 'center' });
    body.addEventListener('click', e => {
      const fs = e.target.closest('[data-fs]');
      if (fs) {
        fontSize = Math.min(28, Math.max(14, fontSize + +fs.dataset.fs * 1.5));
        localStorage.setItem('readerSize', fontSize);
        $('#reader', root).style.setProperty('--fs', fontSize + 'px');
        return;
      }
      const c = e.target.closest('[data-ch]');
      if (c) { stopReading(); ch = +c.dataset.ch; closeSheet(); renderChapter(0); }
    });
  };

  const onClick = async e => {
    if (e.target.closest('#hdr-action [data-a="toc"]')) { openToc(); return; }
    if (!root.contains(e.target)) return;
    const w = e.target.closest('.w');
    if (w) {
      const wasReading = reading;
      if (wasReading) stopReading();
      flash(w);
      const sEl = w.closest('.s');
      openWordSheet({
        token: w.textContent,
        sentence: sEl ? sEl.textContent.trim() : '',
        source: { type: 'book', bookId: book.id, ch, title: `${book.title}, ${book.chapters[ch].title}` },
        onChange: () => refreshMarks(text),
      });
      return;
    }
    const a = e.target.closest('[data-a]');
    if (!a) return;
    if (a.dataset.a === 'tts') reading ? stopReading() : startReading();
    if (a.dataset.a === 'rate') {
      rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length] || 1;
      a.textContent = rate + '×';
      setSetting('ttsRate', rate);
    }
    if (a.dataset.a === 'prev-ch') { stopReading(); goChapter(-1); }
    if (a.dataset.a === 'next-ch') { stopReading(); goChapter(1); }
  };
  $('#app').addEventListener('click', onClick);
  const onScroll = () => saveProgress();
  window.addEventListener('scroll', onScroll, { passive: true });
  const offWords = onWordsChange(() => refreshMarks(text));

  renderChapter(book.progress.para || 0);

  return () => {
    stopReading();
    clearTimeout(saveT);
    book.progress = { ch, para: firstVisiblePara() };
    db.put('books', book);
    $('#app').removeEventListener('click', onClick);
    window.removeEventListener('scroll', onScroll);
    offWords();
  };
}
