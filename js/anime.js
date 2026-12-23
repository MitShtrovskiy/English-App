// Раздел «Аниме»: сериалы (плейлисты YouTube или свои файлы), серии и плеер с интерактивными субтитрами.
import { db, uid, getSetting } from './db.js';
import { esc, fmtTime, plural, sentenceAround } from './text.js';
import { $, icon, toast, setHeader, openSheet, closeSheet, confirmDialog, promptDialog, pickFile, readText } from './ui.js';
import { parseSubtitles } from './subs.js';
import { interactiveHTML, refreshMarks, flash } from './interactive.js';
import { openWordSheet } from './wordsheet.js';
import { allWords, ignoredList, unignore, onWordsChange } from './store.js';
import { parseYouTubeLink, thumb, loadYouTubeAPI, playlistInfo, captionsViaProxy, captionsViaGemini } from './youtube.js';

const videoUrls = new Map(); // epId -> blob URL своих файлов (живут до закрытия приложения)

const SUB_RE = /\.(srt|vtt|ass|ssa)$/i;
const VID_RE = /\.(mp4|m4v|mov|webm)$/i;
const baseName = n => n.replace(/\.[^.]+$/, '');
const naturalSort = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const wait = ms => new Promise(r => setTimeout(r, ms));

function newWordsBy(field, id) {
  return allWords().filter(w => w.contexts.some(c => c.source && c.source[field] === id)).length;
}

const SEARCH = q => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
const HELP_YT = open => `
  <details class="card help" ${open ? 'open' : ''}>
    <summary>Где брать аниме на английском</summary>
    <ol>
      <li>В приложении YouTube найди серию или плейлист с английской озвучкой. Полезные запросы:
        <a href="${SEARCH('anime english dub full episode')}">english dub full episode</a>,
        <a href="${SEARCH('Crunchyroll Dubs full episode')}">Crunchyroll Dubs</a>.</li>
      <li>Под видео нажми «Поделиться» → «Копировать ссылку». Для целого сериала лучше копировать ссылку на плейлист.</li>
      <li>Здесь нажми «+» → «Ссылка с YouTube» и вставь её.</li>
    </ol>
    <p class="muted small">Субтитры подтянутся сами через прокси из настроек. Если у видео их нет, приложение сделает их через Gemini.</p>
  </details>`;
const HELP_FILES = `
  <details class="card help">
    <summary>Свои видеофайлы с Mac</summary>
    <ol>
      <li>MKV переупакуй в MP4: <code>ffmpeg -i serija.mkv -c copy serija.mp4</code>.</li>
      <li>Субтитры сделай в MacWhisper (английский, экспорт SRT).</li>
      <li>Отправь MP4 и SRT на iPhone и добавь их в сериал кнопкой «Файлы с телефона».</li>
    </ol>
  </details>`;

// ===== Добавление из YouTube =====
async function newSeries(title, extra = {}) {
  const s = { id: uid(), title, created: Date.now(), lastWatched: 0, ...extra };
  await db.put('series', s);
  return s;
}

async function nextOrder(seriesId) {
  const eps = await db.byIndex('episodes', 'seriesId', seriesId);
  return { order: eps.reduce((m, e) => Math.max(m, e.order || 0), 0), have: new Set(eps.map(e => e.videoId).filter(Boolean)) };
}

async function addYouTubeVideos(seriesId, videos) {
  let { order, have } = await nextOrder(seriesId);
  let added = 0;
  for (const v of videos) {
    if (have.has(v.id)) continue;
    have.add(v.id);
    order++;
    await db.put('episodes', { id: uid(), seriesId, type: 'yt', videoId: v.id, title: v.title || `Серия ${order}`, order, cues: [], position: v.t || 0, duration: 0, watched: false, created: Date.now() });
    added++;
  }
  return added;
}

async function importPlaylist(listId, seriesId = null) {
  toast('Загружаю плейлист…', 15000);
  const info = await playlistInfo(listId);
  let s = seriesId ? await db.get('series', seriesId) : null;
  if (!s) {
    const title = info.title || (await promptDialog('Название сериала', '', { placeholder: 'Например, Naruto (English dub)' })) || 'Плейлист YouTube';
    s = await newSeries(title, { listId });
  } else if (!s.listId) { s.listId = listId; await db.put('series', s); }
  const added = await addYouTubeVideos(s.id, info.videos);
  toast(added ? `Добавлено: ${added} ${plural(added, 'серия', 'серии', 'серий')}` : 'Новых видео нет');
  return s;
}

// Шторка «вставь ссылку»
export function addFromYouTube(targetSeriesId = null, onDone) {
  const body = openSheet(`
    <h3 class="sheet-title">Ссылка с YouTube</h3>
    <p class="small muted">На видео или на плейлист. В приложении YouTube: «Поделиться» → «Копировать ссылку».</p>
    <form class="stack" id="yt-form">
      <input class="input" id="yt-url" type="url" inputmode="url" placeholder="https://youtu.be/…" autocomplete="off" autocapitalize="off">
      <button class="btn primary wide" type="submit">Добавить</button>
    </form>`);
  const input = $('#yt-url', body);
  setTimeout(() => input.focus(), 250);
  $('#yt-form', body).addEventListener('submit', async e => {
    e.preventDefault();
    const link = parseYouTubeLink(input.value);
    if (!link) { toast('Это не похоже на ссылку YouTube'); return; }
    closeSheet();
    await wait(250);
    try {
      if (link.listId) {
        const s = await importPlaylist(link.listId, targetSeriesId);
        if (onDone) onDone(s); else location.hash = '#series-' + s.id;
        return;
      }
      let sid = targetSeriesId || await chooseSeries();
      if (!sid) return;
      await addYouTubeVideos(sid, [{ id: link.videoId, title: '', t: link.t }]);
      toast('Видео добавлено');
      if (onDone) onDone(await db.get('series', sid)); else location.hash = '#series-' + sid;
    } catch (err) { toast(err.message || 'Не получилось добавить'); }
  });
}

// В какой сериал положить отдельное видео
async function chooseSeries() {
  const series = (await db.all('series')).sort((a, b) => (b.lastWatched || b.created) - (a.lastWatched || a.created));
  if (!series.length) {
    const t = await promptDialog('Название сериала для этого видео', '', { placeholder: 'Например, One Piece' });
    return t ? (await newSeries(t)).id : null;
  }
  return new Promise(resolve => {
    const body = openSheet(`
      <h3 class="sheet-title">Куда добавить видео?</h3>
      <div class="stack">
        ${series.map(s => `<button class="btn ghost wide" data-s="${esc(s.id)}">${esc(s.title)}</button>`).join('')}
        <button class="btn primary wide" data-s="new">${icon.plus} Новый сериал</button>
      </div>`, { onClose: () => resolve(null) });
    body.addEventListener('click', async e => {
      const b = e.target.closest('[data-s]');
      if (!b) return;
      const v = b.dataset.s;
      closeSheet();
      if (v !== 'new') { resolve(v); return; }
      await wait(250);
      const t = await promptDialog('Название сериала', '', { placeholder: 'Например, One Piece' });
      resolve(t ? (await newSeries(t)).id : null);
    });
  });
}

function addMenu(seriesId, s, onDone) {
  const body = openSheet(`
    <h3 class="sheet-title">Добавить</h3>
    <div class="stack">
      <button class="btn primary wide" data-m="yt">${icon.anime} Ссылка с YouTube</button>
      ${s && s.listId ? `<button class="btn ghost wide" data-m="refresh">${icon.repeat} Подтянуть новые серии плейлиста</button>` : ''}
      <button class="btn ghost wide" data-m="files">${icon.file} Файлы с телефона</button>
    </div>`);
  body.addEventListener('click', async e => {
    const m = e.target.closest('[data-m]');
    if (!m) return;
    closeSheet();
    await wait(250);
    if (m.dataset.m === 'yt') addFromYouTube(seriesId, onDone);
    if (m.dataset.m === 'refresh') { try { await importPlaylist(s.listId, seriesId); onDone && onDone(); } catch (err) { toast(err.message); } }
    if (m.dataset.m === 'files') {
      let sid = seriesId;
      if (!sid) {
        const t = await promptDialog('Название сериала', '', { placeholder: 'Например, Naruto' });
        if (!t) return;
        sid = (await newSeries(t)).id;
      }
      await addFiles(sid);
      if (onDone && seriesId) onDone(); else location.hash = '#series-' + sid;
    }
  });
}

async function addFiles(seriesId) {
  const files = await pickFile('.srt,.vtt,.ass,.ssa,video/*,.mp4,.m4v,.mov', true);
  if (!files || !files.length) return;
  const subs = files.filter(f => SUB_RE.test(f.name)).sort((a, b) => naturalSort(a.name, b.name));
  const vids = files.filter(f => VID_RE.test(f.name) || f.type.startsWith('video/'));
  if (!subs.length) { toast('Нужен файл субтитров: SRT, VTT или ASS'); return; }
  let { order } = await nextOrder(seriesId);
  let added = 0;
  for (const f of subs) {
    const cues = parseSubtitles(await readText(f), f.name);
    if (!cues.length) { toast('Не удалось прочитать ' + f.name); continue; }
    const vid = vids.find(v => baseName(v.name).toLowerCase() === baseName(f.name).toLowerCase()) || (subs.length === 1 && vids.length === 1 ? vids[0] : null);
    const ep = { id: uid(), seriesId, type: 'file', title: prettyTitle(baseName(f.name)), order: ++order, cues, videoName: vid ? vid.name : '', position: 0, duration: 0, watched: false, created: Date.now() };
    await db.put('episodes', ep);
    if (vid) videoUrls.set(ep.id, URL.createObjectURL(vid));
    added++;
  }
  if (added) toast(`Добавлено: ${added} ${plural(added, 'серия', 'серии', 'серий')}`);
}

// ===== Список сериалов =====
export async function animeList(root) {
  setHeader('Аниме', { action: `<button class="icon-btn" data-a="add" aria-label="Добавить">${icon.plus}</button>` });
  const series = (await db.all('series')).sort((a, b) => (b.lastWatched || b.created) - (a.lastWatched || a.created));
  const eps = await db.all('episodes');
  const card = s => {
    const list = eps.filter(e => e.seriesId === s.id).sort((a, b) => a.order - b.order);
    const watched = list.filter(e => e.watched).length;
    const words = newWordsBy('seriesId', s.id);
    const pct = list.length ? Math.round(watched / list.length * 100) : 0;
    const yt = list.find(e => e.videoId);
    return `<a class="card series" href="#series-${esc(s.id)}">
      <div class="series-art" style="--h:${hashHue(s.title)}">${yt ? `<img src="${thumb(yt.videoId)}" alt="" loading="lazy">` : `<span>${esc(initials(s.title))}</span>`}</div>
      <div class="grow">
        <div class="t1">${esc(s.title)}</div>
        <div class="muted small">${list.length} ${plural(list.length, 'серия', 'серии', 'серий')} · ${watched} просмотрено · ${words} ${plural(words, 'слово', 'слова', 'слов')}</div>
        <div class="bar"><i style="width:${pct}%"></i></div>
      </div></a>`;
  };
  root.innerHTML = `
    ${series.length ? series.map(card).join('') : `
      <div class="empty">
        <div class="empty-art">${icon.anime}</div>
        <h2>Учи английский по любимому аниме</h2>
        <p>Добавь серию или целый плейлист с YouTube. Каждое слово в субтитрах можно тапнуть: перевод, объяснение, сохранение в практику.</p>
        <button class="btn primary" data-a="add">${icon.plus} Ссылка с YouTube</button>
      </div>`}
    ${HELP_YT(!series.length)}
    ${HELP_FILES}`;
  const onClick = e => {
    const a = e.target.closest('[data-a="add"]');
    if (!a) return;
    if (a.closest('.empty')) addFromYouTube();
    else addMenu(null, null);
  };
  $('#app').addEventListener('click', onClick);
  return () => $('#app').removeEventListener('click', onClick);
}

function initials(t) { return t.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase(); }
function hashHue(t) { let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

// ===== Сериал: список серий =====
export async function seriesView(root, id) {
  const s = await db.get('series', id);
  if (!s) { location.hash = '#anime'; return; }
  setHeader(s.title, { back: '#anime', action: `<button class="icon-btn" data-a="series-menu" aria-label="Настройки сериала">${icon.list}</button>` });

  const render = async () => {
    const eps = (await db.byIndex('episodes', 'seriesId', id)).sort((a, b) => a.order - b.order || naturalSort(a.title, b.title));
    root.innerHTML = `
      <button class="btn primary wide" data-a="add">${icon.plus} Добавить серии</button>
      <div class="list">
        ${eps.map(ep => {
          const pct = ep.duration ? Math.min(100, Math.round(ep.position / ep.duration * 100)) : 0;
          const words = newWordsBy('epId', ep.id);
          const meta = [
            ep.cues.length ? `${ep.cues.length} ${plural(ep.cues.length, 'реплика', 'реплики', 'реплик')}` : (ep.videoId ? 'субтитры загрузятся при открытии' : ''),
            ep.duration ? fmtTime(ep.duration) : '',
          ].filter(Boolean).join(' · ');
          return `<div class="ep ${ep.watched ? 'done' : ''}">
            <a class="ep-main" href="#watch-${esc(ep.id)}">
              ${ep.videoId
                ? `<div class="ep-thumb"><img src="${thumb(ep.videoId)}" alt="" loading="lazy">${ep.watched ? `<span>${icon.check}</span>` : ''}</div>`
                : `<div class="ep-num">${ep.watched ? icon.check : esc(String(ep.order))}</div>`}
              <div class="grow">
                <div class="t1 clamp2">${esc(ep.title)}</div>
                <div class="muted small">${meta}${words ? ` · <span class="acc">+${words} ${plural(words, 'слово', 'слова', 'слов')}</span>` : ''}</div>
                ${pct ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
              </div>
            </a>
            <button class="icon-btn" data-ep="${esc(ep.id)}" aria-label="Действия с серией">${icon.list}</button>
          </div>`;
        }).join('') || '<p class="muted center pad">Пока нет серий. Нажми «Добавить серии» и вставь ссылку с YouTube.</p>'}
      </div>`;
  };
  await render();

  const epMenu = async epId => {
    const ep = await db.get('episodes', epId);
    const body = openSheet(`
      <h3 class="sheet-title">${esc(ep.title)}</h3>
      <div class="stack">
        <button class="btn ghost wide" data-m="rename">Переименовать</button>
        <button class="btn ghost wide" data-m="subs">${ep.cues.length ? 'Заменить субтитры файлом' : 'Загрузить субтитры файлом'}</button>
        ${ep.videoId && ep.cues.length ? '<button class="btn ghost wide" data-m="resubs">Загрузить субтитры заново</button>' : ''}
        <button class="btn ghost wide" data-m="watched">${ep.watched ? 'Отметить непросмотренной' : 'Отметить просмотренной'}</button>
        ${ep.videoId ? `<a class="btn ghost wide" href="https://www.youtube.com/watch?v=${esc(ep.videoId)}" target="_blank" rel="noopener">Открыть в YouTube</a>` : ''}
        <button class="btn danger wide" data-m="delete">Удалить серию</button>
      </div>`);
    body.addEventListener('click', async e => {
      const m = e.target.closest('[data-m]');
      if (!m) return;
      closeSheet();
      await wait(250);
      if (m.dataset.m === 'rename') {
        const t = await promptDialog('Название серии', ep.title);
        if (t) { ep.title = t; await db.put('episodes', ep); }
      } else if (m.dataset.m === 'subs') {
        const f = await pickFile('.srt,.vtt,.ass,.ssa');
        if (f) {
          const cues = parseSubtitles(await readText(f), f.name);
          if (cues.length) { ep.cues = cues; ep.capKind = 'file'; await db.put('episodes', ep); toast('Субтитры загружены'); } else toast('Не удалось прочитать файл');
        }
      } else if (m.dataset.m === 'resubs') {
        ep.cues = []; await db.put('episodes', ep); location.hash = '#watch-' + ep.id; return;
      } else if (m.dataset.m === 'watched') {
        ep.watched = !ep.watched; await db.put('episodes', ep);
      } else if (m.dataset.m === 'delete') {
        if (await confirmDialog(`Удалить «${ep.title}»? Сохранённые слова останутся.`, { ok: 'Удалить', danger: true })) await db.del('episodes', ep.id);
      }
      render();
    });
  };

  const seriesMenu = () => {
    const names = ignoredList(id);
    const body = openSheet(`
      <h3 class="sheet-title">${esc(s.title)}</h3>
      <div class="lbl">Имена и японские слова — не подсвечиваются в этом сериале</div>
      <div class="chips wrap pad-y">${names.length ? names.map(n => `<button class="chip" data-un="${esc(n.key)}">${esc(n.lemma)} ${icon.x}</button>`).join('') : '<span class="muted">Пока пусто. В карточке слова нажми «Имя».</span>'}</div>
      <div class="stack">
        <button class="btn ghost wide" data-m="rename">Переименовать сериал</button>
        <button class="btn danger wide" data-m="delete">Удалить сериал</button>
      </div>`);
    body.addEventListener('click', async e => {
      const un = e.target.closest('[data-un]');
      if (un) { await unignore(un.dataset.un); un.remove(); return; }
      const m = e.target.closest('[data-m]');
      if (!m) return;
      closeSheet();
      await wait(250);
      if (m.dataset.m === 'rename') {
        const t = await promptDialog('Название сериала', s.title);
        if (t) { s.title = t; await db.put('series', s); $('#hdr-title').textContent = t; }
      } else if (m.dataset.m === 'delete') {
        if (await confirmDialog(`Удалить сериал «${s.title}» со всеми сериями? Сохранённые слова останутся.`, { ok: 'Удалить', danger: true })) {
          for (const ep of await db.byIndex('episodes', 'seriesId', id)) await db.del('episodes', ep.id);
          await db.del('series', id);
          location.hash = '#anime';
        }
      }
    });
  };

  const onClick = e => {
    if (e.target.closest('[data-a="add"]') && root.contains(e.target)) addMenu(id, s, () => render());
    const b = e.target.closest('[data-ep]');
    if (b) epMenu(b.dataset.ep);
    if (e.target.closest('#hdr-action [data-a="series-menu"]')) seriesMenu();
  };
  $('#app').addEventListener('click', onClick);
  return () => $('#app').removeEventListener('click', onClick);
}

function prettyTitle(name) {
  return name.replace(/[._]+/g, ' ').replace(/\s*\[[^\]]*\]\s*/g, ' ').replace(/\s{2,}/g, ' ').trim() || name;
}

// ===== Плееры: свой файл и YouTube с одинаковым интерфейсом =====
function filePlayer(video) {
  return {
    kind: 'file',
    get time() { return video.currentTime || 0; },
    get duration() { return video.duration || 0; },
    get paused() { return video.paused; },
    play() { return video.play().catch(() => {}); },
    pause() { video.pause(); },
    seek(t) { video.currentTime = t; },
    setRate(r) { video.playbackRate = r; },
    speeds: [1, 0.85, 0.7, 0.5],
    title() { return ''; },
    destroy() { video.pause(); },
  };
}

async function ytPlayer(el, videoId, startAt, onError) {
  const YT = await loadYouTubeAPI();
  let state = -1;
  let everPlayed = false;
  let p;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('YouTube не ответил')), 25000);
    p = new YT.Player(el, {
      videoId, width: '100%', height: '100%',
      playerVars: { playsinline: 1, rel: 0, modestbranding: 1, iv_load_policy: 3, cc_load_policy: 0, fs: 0, start: Math.floor(startAt || 0) },
      events: {
        onReady: () => { clearTimeout(timer); resolve(); },
        onStateChange: e => { state = e.data; if (e.data === 1) everPlayed = true; },
        onError: e => { clearTimeout(timer); onError && onError(e.data); resolve(); },
      },
    });
  });
  return {
    kind: 'yt',
    get time() { try { return p.getCurrentTime() || 0; } catch (e) { return 0; } },
    get duration() { try { return p.getDuration() || 0; } catch (e) { return 0; } },
    get paused() { return state !== 1 && state !== 3; },
    get state() { return state; },
    get everPlayed() { return everPlayed; },
    play() { p.playVideo(); },
    pause() { p.pauseVideo(); },
    seek(t) { p.seekTo(t, true); },
    setRate(r) { try { p.setPlaybackRate(r); } catch (e) { /* */ } },
    speeds: [1, 0.75, 0.5],
    title() { try { return p.getVideoData().title || ''; } catch (e) { return ''; } },
    destroy() { try { p.destroy(); } catch (e) { /* */ } },
  };
}

// ===== Просмотр серии =====
export async function watchView(root, epId) {
  const ep = await db.get('episodes', epId);
  if (!ep) { location.hash = '#anime'; return; }
  const s = await db.get('series', ep.seriesId);
  const scope = ep.seriesId;
  const isYT = !!ep.videoId;
  setHeader(ep.title, { back: '#series-' + ep.seriesId });
  s.lastWatched = Date.now();
  db.put('series', s);

  const prefs = JSON.parse(localStorage.getItem('watchPrefs') || '{"auto":false,"hide":false,"speed":1}');
  let cues = ep.cues || [];
  let player = null;
  let destroyed = false;

  // переход из карточки слова: открыть серию на нужной реплике
  let pendingSeek = null;
  try {
    const st = JSON.parse(sessionStorage.getItem('seekTo') || 'null');
    if (st && st.ep === epId) { pendingSeek = st.t; sessionStorage.removeItem('seekTo'); }
  } catch (e) { /* */ }

  root.innerHTML = `
    <div class="player">
     <div class="player-top">
      <div class="video-wrap" id="vwrap">
        ${isYT ? '<div id="ytp"></div>' : `
        <video id="vid" playsinline webkit-playsinline preload="metadata"></video>
        <div class="video-empty" id="vempty">
          <p>Выбери видеофайл этой серии${ep.videoName ? `:<br><b>${esc(ep.videoName)}</b>` : ''}</p>
          <button class="btn primary" data-a="pick">Выбрать видео</button>
          <p class="muted small">Субтитры можно читать и без видео.</p>
        </div>
        <div class="video-tap" id="vtap"></div>`}
      </div>
      <div class="ctrl">
        <button class="icon-btn" data-a="prev" aria-label="Предыдущая реплика">${icon.prev}</button>
        <button class="icon-btn" data-a="repeat" aria-label="Повторить реплику">${icon.repeat}</button>
        <button class="icon-btn big primary-ic" data-a="play" id="btn-play" aria-label="Пуск">${icon.play}</button>
        <button class="icon-btn" data-a="next" aria-label="Следующая реплика">${icon.next}</button>
        <button class="pill" data-a="speed" id="btn-speed">${prefs.speed}×</button>
        <button class="icon-btn toggle ${prefs.auto ? 'on' : ''}" data-a="auto" id="btn-auto" aria-label="Пауза после каждой реплики">${icon.stopAt}</button>
        <button class="icon-btn toggle ${prefs.hide ? 'on' : ''}" data-a="hide" id="btn-hide" aria-label="Скрыть субтитры">${prefs.hide ? icon.eyeOff : icon.eye}</button>
      </div>
      <div class="seek"><span id="t-cur">0:00</span><input type="range" id="seek" min="0" max="1000" value="0" aria-label="Перемотка"><span id="t-dur">${ep.duration ? fmtTime(ep.duration) : '—'}</span></div>
      <div class="cue-now ${prefs.hide ? 'hidden-subs' : ''}" id="cue-now"><span class="muted">Нажми ▶ или выбери реплику ниже</span></div>
     </div>
      <div class="cue-list ${prefs.hide ? 'hidden-subs' : ''}" id="cue-list"></div>
    </div>`;

  const nowEl = $('#cue-now', root);
  const listEl = $('#cue-list', root);
  const seek = $('#seek', root);
  let cur = -1;
  let autoStopAt = null;
  let revealed = false;
  let lastPaused = true;
  let autoCue = -1;      // реплика, на конце которой встанет пауза
  let frozenAt = null;   // время автопаузы

  const renderList = () => {
    listEl.innerHTML = cues.map((c, i) => `<div class="cue" data-i="${i}"><button class="cue-t" data-seek="${i}">${fmtTime(c.s)}</button><div class="cue-x">${interactiveHTML(c.text, scope)}</div></div>`).join('');
  };
  renderList();

  const findCue = t => {
    let lo = 0, hi = cues.length - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (cues[m].s <= t + 0.01) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans;
  };

  const showCue = (i, scroll = true) => {
    if (i === cur || !cues.length) return;
    cur = i;
    revealed = false;
    nowEl.classList.remove('revealed');
    if (i < 0) { nowEl.innerHTML = '<span class="muted">…</span>'; return; }
    nowEl.innerHTML = interactiveHTML(cues[i].text, scope);
    nowEl.dataset.i = i;
    listEl.querySelectorAll('.cue.on').forEach(el => el.classList.remove('on'));
    const row = listEl.querySelector(`.cue[data-i="${i}"]`);
    if (row) { row.classList.add('on'); if (scroll) row.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  };

  const tick = () => {
    if (!player) return;
    const t = player.time;
    const paused = player.paused;
    if (paused !== lastPaused) {
      lastPaused = paused;
      $('#btn-play', root).innerHTML = paused ? icon.play : icon.pause;
      if (paused) savePos();
    }
    if (autoStopAt !== null && t >= autoStopAt) {
      // пауза в конце реплики: оставляем на экране именно её
      player.pause();
      autoStopAt = null;
      if (autoCue >= 0) showCue(autoCue, false);
      frozenAt = t;
    }
    // на паузе реплику не переключаем, пока время не сдвинули перемоткой
    if (paused && frozenAt !== null && Math.abs(t - frozenAt) < 0.3) { /* держим реплику */ }
    else if (cues.length) {
      frozenAt = null;
      const i = findCue(t);
      const inCue = i >= 0 && t <= cues[i].e + 0.4;
      if (inCue) showCue(i);
      if (prefs.auto && !paused && inCue && autoStopAt === null && t < cues[i].e - 0.15) { autoStopAt = cues[i].e; autoCue = i; }
    }
    $('#t-cur', root).textContent = fmtTime(t);
    const d = player.duration;
    if (d) { seek.value = Math.round(t / d * 1000); $('#t-dur', root).textContent = fmtTime(d); }
  };
  const tickTimer = setInterval(tick, 100);

  const savePos = async () => {
    if (!player || destroyed) return;
    const d = player.duration;
    if (!d) return;
    ep.position = player.time;
    ep.duration = d;
    if (ep.position > d * 0.9) ep.watched = true;
    await db.put('episodes', ep);
  };
  const saveTimer = setInterval(() => { if (player && !player.paused) savePos(); }, 5000);

  const setCues = async (newCues, kind) => {
    cues = newCues;
    ep.cues = newCues;
    ep.capKind = kind;
    await db.put('episodes', ep);
    cur = -1;
    renderList();
    nowEl.innerHTML = '<span class="muted">Нажми ▶ или выбери реплику ниже</span>';
    if (player) showCue(findCue(player.time), true);
  };

  // ===== Субтитры для YouTube =====
  const captionOptions = async reason => {
    const hasKey = !!(await getSetting('geminiKey', ''));
    nowEl.innerHTML = `
      <div class="cap-help">
        <b>Субтитры не загрузились</b>
        <div class="small muted">${esc(reason)}</div>
        <div class="row gap wrap">
          ${hasKey ? `<button class="btn small primary" data-a="cap-gemini">${icon.spark} Сделать через Gemini</button>` : '<a class="btn small primary" href="#settings">Добавить ключ Gemini</a>'}
          <button class="btn small ghost" data-a="cap-retry">Ещё раз</button>
          <button class="btn small ghost" data-a="cap-file">Файл SRT</button>
        </div>
        ${hasKey ? '' : '<div class="small muted">С ключом Gemini приложение само сделает субтитры для любого видео.</div>'}
      </div>`;
  };
  const loadCaptions = async () => {
    nowEl.innerHTML = '<span class="skeleton">Загружаю субтитры…</span>';
    try {
      const d = await captionsViaProxy(ep.videoId);
      if (destroyed) return;
      await setCues(d.cues, d.kind);
      if (d.title && /^Серия \d+$/.test(ep.title)) { ep.title = d.title; db.put('episodes', ep); $('#hdr-title').textContent = d.title; }
      if (d.kind === 'asr') toast('Это автоматические субтитры YouTube — в них бывают ошибки');
    } catch (err) {
      if (destroyed) return;
      // нет прокси — сразу пробуем Gemini, если есть ключ
      if (err.message === 'NO_PROXY' && await getSetting('geminiKey', '')) return makeWithGemini();
      captionOptions(err.message === 'NO_PROXY' ? 'Прокси не настроен (вкладка «Ещё»).' : err.message);
    }
  };
  const makeWithGemini = async () => {
    nowEl.innerHTML = `<div class="cap-help"><span class="skeleton">Gemini слушает видео и пишет субтитры.</span><div class="small muted">Обычно 1–3 минуты. Видео можно уже смотреть.</div></div>`;
    try {
      const d = await captionsViaGemini(ep.videoId);
      if (destroyed) return;
      await setCues(d.cues, 'gemini');
      toast(`Готово: ${d.cues.length} реплик`);
    } catch (err) {
      if (destroyed) return;
      captionOptions(err.message === 'NO_KEY' ? 'Нужен ключ Gemini.' : err.message);
    }
  };

  // ===== Запуск плеера =====
  if (isYT) {
    const startAt = pendingSeek ?? (ep.position > 5 ? ep.position - 2 : 0);
    ytPlayer($('#ytp', root), ep.videoId, startAt, code => {
      const embedOff = code === 101 || code === 150 || code === 153;
      $('#vwrap', root).insertAdjacentHTML('beforeend', `<div class="video-empty"><p><b>${embedOff ? 'Владелец запретил показывать это видео в других приложениях.' : 'YouTube не смог открыть видео.'}</b></p>
        <a class="btn primary" href="https://www.youtube.com/watch?v=${esc(ep.videoId)}" target="_blank" rel="noopener">Открыть в YouTube</a>
        <p class="muted small">Субтитры здесь всё равно можно читать и сохранять слова.</p></div>`);
    }).then(p => {
      if (destroyed) { p.destroy(); return; }
      player = p;
      player.setRate(prefs.speed = player.speeds.includes(prefs.speed) ? prefs.speed : 1);
      $('#btn-speed', root).textContent = prefs.speed + '×';
      const t = player.title();
      if (t && (/^Серия \d+$/.test(ep.title) || !ep.title)) { ep.title = t; db.put('episodes', ep); $('#hdr-title').textContent = t; }
    }).catch(err => toast(err.message));
    if (!cues.length) loadCaptions();
  } else {
    const video = $('#vid', root);
    const loadVideo = url => {
      video.src = url;
      $('#vempty', root).hidden = true;
      player = filePlayer(video);
      player.setRate(prefs.speed);
    };
    video.addEventListener('loadedmetadata', () => {
      if (pendingSeek !== null) { video.currentTime = pendingSeek; pendingSeek = null; }
      else if (ep.position > 5 && ep.position < video.duration - 5) video.currentTime = Math.max(0, ep.position - 2);
      video.playbackRate = prefs.speed;
    });
    video.addEventListener('error', () => {
      player = null;
      videoUrls.delete(epId);
      const box = $('#vempty', root);
      box.hidden = false;
      box.innerHTML = `<p><b>Этот файл не открывается на iPhone.</b><br>Скорее всего, это MKV или редкий кодек. Переупакуй его в MP4.</p><button class="btn primary" data-a="pick">Выбрать другой файл</button>`;
    });
    if (videoUrls.has(epId)) loadVideo(videoUrls.get(epId));
    root._loadVideo = loadVideo;
  }

  const playCue = i => {
    if (i < 0 || i >= cues.length) return;
    showCue(i);
    if (!player) return;
    player.seek(cues[i].s);
    autoStopAt = prefs.auto ? cues[i].e : null;
    autoCue = i;
    frozenAt = null;
    player.play();
  };

  const openWord = el => {
    const box = el.closest('.cue-now, .cue');
    const i = +(box.dataset.i ?? nowEl.dataset.i);
    const cue = cues[i];
    if (!cue) return;
    if (player && !player.paused) player.pause();
    flash(el);
    const sentence = sentenceAround(cue.text, +el.dataset.o);
    openWordSheet({
      token: el.textContent, sentence, scope, scopeLabel: s.title,
      source: { type: 'anime', seriesId: ep.seriesId, epId: ep.id, t: cue.s, title: `${s.title} · ${ep.title}` },
      onChange: () => { refreshMarks(nowEl, scope); refreshMarks(listEl, scope); },
    });
  };

  const savePrefs = () => localStorage.setItem('watchPrefs', JSON.stringify(prefs));
  let firstPlayCheck = 0;

  const onClick = async e => {
    const w = e.target.closest('.w');
    if (w && root.contains(w)) {
      if (nowEl.classList.contains('hidden-subs') && !revealed && nowEl.contains(w)) { revealed = true; nowEl.classList.add('revealed'); return; }
      openWord(w); return;
    }
    if (e.target.closest('#cue-now') && nowEl.classList.contains('hidden-subs') && !e.target.closest('button,a')) { revealed = true; nowEl.classList.add('revealed'); return; }
    const sk = e.target.closest('[data-seek]');
    if (sk) { playCue(+sk.dataset.seek); return; }
    if (e.target.closest('#vtap')) { if (player) player.paused ? player.play() : player.pause(); return; }
    const a = e.target.closest('[data-a]');
    if (!a || !root.contains(a)) return;
    const act = a.dataset.a;
    if (act === 'pick') {
      const f = await pickFile('video/*,.mp4,.m4v,.mov');
      if (!f) return;
      if (ep.videoName && f.name !== ep.videoName) toast('Файл называется иначе, чем в прошлый раз — проверь, та ли это серия');
      ep.videoName = f.name; db.put('episodes', ep);
      const url = URL.createObjectURL(f);
      videoUrls.set(epId, url);
      root._loadVideo(url);
    }
    if (act === 'cap-gemini') makeWithGemini();
    if (act === 'cap-retry') loadCaptions();
    if (act === 'cap-file') {
      const f = await pickFile('.srt,.vtt,.ass,.ssa');
      if (!f) return;
      const c = parseSubtitles(await readText(f), f.name);
      if (c.length) { await setCues(c, 'file'); toast('Субтитры загружены'); } else toast('Не удалось прочитать файл');
    }
    if (act === 'play') {
      if (!player) { toast(isYT ? 'Видео ещё загружается' : 'Сначала выбери видео'); return; }
      if (player.paused) {
        autoStopAt = null;
        frozenAt = null;
        if (prefs.auto && cur >= 0 && player.time < cues[cur].e - 0.15) { autoStopAt = cues[cur].e; autoCue = cur; }
        player.play();
        // iOS иногда требует первый запуск касанием по самому видео
        if (isYT) { clearTimeout(firstPlayCheck); firstPlayCheck = setTimeout(() => { if (player && !player.everPlayed && player.state !== 3) toast('Первый раз нажми ▶ на самом видео'); }, 1800); }
      } else player.pause();
    }
    if (act === 'prev') {
      const t = player ? player.time : (cur >= 0 ? cues[cur].s : 0);
      const i = findCue(t);
      playCue(i >= 0 && t - cues[i].s > 1.2 ? i : Math.max(0, i - 1));
    }
    if (act === 'next') playCue(Math.min(cues.length - 1, (cur < 0 ? findCue(player ? player.time : 0) : cur) + 1));
    if (act === 'repeat') playCue(cur >= 0 ? cur : Math.max(0, findCue(player ? player.time : 0)));
    if (act === 'speed') {
      const speeds = player ? player.speeds : [1, 0.75, 0.5];
      prefs.speed = speeds[(speeds.indexOf(prefs.speed) + 1) % speeds.length];
      if (player) player.setRate(prefs.speed);
      a.textContent = prefs.speed + '×';
      savePrefs();
    }
    if (act === 'auto') {
      prefs.auto = !prefs.auto; a.classList.toggle('on', prefs.auto); savePrefs();
      if (!prefs.auto) autoStopAt = null;
      toast(prefs.auto ? 'Пауза после каждой реплики' : 'Без пауз');
    }
    if (act === 'hide') {
      prefs.hide = !prefs.hide; a.classList.toggle('on', prefs.hide); a.innerHTML = prefs.hide ? icon.eyeOff : icon.eye; savePrefs();
      nowEl.classList.toggle('hidden-subs', prefs.hide); listEl.classList.toggle('hidden-subs', prefs.hide);
      toast(prefs.hide ? 'Режим «на слух»: тапни, чтобы увидеть реплику' : 'Субтитры видны');
    }
  };

  seek.addEventListener('input', () => { if (player && player.duration) { player.seek(seek.value / 1000 * player.duration); autoStopAt = null; } });
  root.addEventListener('click', onClick);
  const offWords = onWordsChange(() => { refreshMarks(nowEl, scope); });

  if (cues.length) {
    if (pendingSeek !== null) showCue(findCue(pendingSeek), true);
    else if (ep.position) showCue(findCue(ep.position), true);
  }

  return () => {
    savePos();
    destroyed = true;
    clearInterval(tickTimer);
    clearInterval(saveTimer);
    clearTimeout(firstPlayCheck);
    if (player) player.destroy();
    offWords();
  };
}
