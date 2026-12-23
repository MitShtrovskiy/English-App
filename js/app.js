// Точка входа: навигация между разделами и запуск.
import { requestPersistence } from './db.js';
import { $, $$, closeSheet, sheetIsOpen } from './ui.js';
import { loadStore } from './store.js';
import { stopSpeaking } from './tts.js';
import { startActivityTracking } from './stats.js';
import { animeList, seriesView, watchView } from './anime.js';
import { booksList, catalogView, readerView } from './books.js';
import { practiceView } from './practice.js';
import { wordsView } from './wordsview.js';
import { settingsView } from './settings.js';

const ROUTES = [
  [/^#anime$/, 'anime', r => animeList(r)],
  [/^#series-(.+)$/, 'anime', (r, id) => seriesView(r, id)],
  [/^#watch-(.+)$/, 'anime', (r, id) => watchView(r, id), true],
  [/^#books$/, 'books', r => booksList(r)],
  [/^#catalog$/, 'books', r => catalogView(r)],
  [/^#read-(.+)$/, 'books', (r, id) => readerView(r, id), true],
  [/^#practice$/, 'practice', r => practiceView(r)],
  [/^#words$/, 'words', r => wordsView(r)],
  [/^#settings$/, 'settings', r => settingsView(r)],
];

let cleanup = null;
let routing = 0;

async function route() {
  const my = ++routing;
  if (cleanup) { try { await cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  if (sheetIsOpen()) closeSheet();
  stopSpeaking();
  const hash = location.hash || '#anime';
  let match = null;
  for (const [re, tab, fn, deep] of ROUTES) {
    const m = hash.match(re);
    if (m) { match = { tab, fn, deep, arg: m[1] }; break; }
  }
  if (!match) { location.replace('#anime'); return; }

  document.body.classList.toggle('deep', !!match.deep);
  $$('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === match.tab));
  // каждый раз новый контейнер, чтобы обработчики прошлого раздела не копились
  const old = $('#view');
  const view = document.createElement('main');
  view.id = 'view';
  view.className = 'view';
  old.replaceWith(view);
  window.scrollTo(0, 0);
  try {
    const c = await match.fn(view, match.arg);
    if (my !== routing) { if (typeof c === 'function') c(); return; }
    cleanup = typeof c === 'function' ? c : null;
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="card err">Что-то пошло не так: ${String(err.message || err).replace(/</g, '&lt;')}</div>`;
  }
}

async function start() {
  $('#hdr-back').addEventListener('click', e => {
    const href = e.currentTarget.dataset.href;
    if (!href) return;
    if (location.hash === href) route(); else location.hash = href;
  });
  $('#sheet-backdrop').addEventListener('click', closeSheet);
  $('#sheet-grip').addEventListener('click', closeSheet);
  // свайп вниз по шторке закрывает её
  let y0 = null;
  $('#sheet-panel').addEventListener('touchstart', e => { y0 = $('#sheet-body').scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  $('#sheet-panel').addEventListener('touchend', e => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 90) closeSheet(); y0 = null; }, { passive: true });
  // ссылки внутри шторки закрывают её
  $('#sheet').addEventListener('click', e => { if (e.target.closest('a[href^="#"]')) closeSheet(); });

  try { await loadStore(); } catch (e) { console.error(e); }
  window.addEventListener('hashchange', route);
  await route();
  startActivityTracking();
  if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) requestPersistence();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e));
  }
}

start();
