// Раздел «Аниме»: сериалы, серии и плеер с интерактивными субтитрами.
import { db, uid } from './db.js';
import { esc, fmtTime, plural, sentenceAround } from './text.js';
import { $, icon, toast, setHeader, openSheet, closeSheet, confirmDialog, promptDialog, pickFile, readText } from './ui.js';
import { parseSubtitles } from './subs.js';
import { interactiveHTML, refreshMarks, flash } from './interactive.js';
import { openWordSheet } from './wordsheet.js';
import { allWords, ignoredList, unignore, onWordsChange } from './store.js';

const videoUrls = new Map(); // epId -> blob URL (живут до закрытия приложения)

const SUB_RE = /\.(srt|vtt|ass|ssa)$/i;
const VID_RE = /\.(mp4|m4v|mov|webm)$/i;
const baseName = n => n.replace(/\.[^.]+$/, '');
const naturalSort = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function newWordsBy(field, id) {
  return allWords().filter(w => w.contexts.some(c => c.source && c.source[field] === id)).length;
}

const HELP = `
  <details class="card help">
    <summary>Как подготовить серию на Mac</summary>
    <ol>
      <li>Если серия в MKV, переупакуй её в MP4: в Терминале <code>ffmpeg -i serija.mkv -c copy serija.mp4</code>. Это несколько секунд, качество не меняется. ffmpeg ставится командой <code>brew install ffmpeg</code>.</li>
      <li>Открой MP4 в MacWhisper, выбери английский язык и экспортируй субтитры в формате SRT.</li>
      <li>Отправь оба файла на iPhone через AirDrop или iCloud Drive, лучше в одну папку.</li>
      <li>Здесь нажми «Добавить серии» и выбери сразу видео и субтитры. Файлы с одинаковым названием свяжутся сами.</li>
    </ol>
    <p class="muted">Подойдут и готовые субтитры SRT, VTT или ASS, если они совпадают с английской озвучкой.</p>
  </details>`;

// ===== Список сериалов =====
export async function animeList(root) {
  setHeader('Аниме', { action: `<button class="icon-btn" data-a="new-series" aria-label="Новый сериал">${icon.plus}</button>` });
  const series = (await db.all('series')).sort((a, b) => (b.lastWatched || b.created) - (a.lastWatched || a.created));
  const eps = await db.all('episodes');
  const card = s => {
    const list = eps.filter(e => e.seriesId === s.id);
    const watched = list.filter(e => e.watched).length;
    const words = newWordsBy('seriesId', s.id);
    const pct = list.length ? Math.round(watched / list.length * 100) : 0;
    return `<a class="card series" href="#series-${esc(s.id)}">
      <div class="series-art" style="--h:${hashHue(s.title)}"><span>${esc(initials(s.title))}</span></div>
      <div class="grow">
        <div class="t1">${esc(s.title)}</div>
        <div class="muted">${list.length} ${plural(list.length, 'серия', 'серии', 'серий')} · ${watched} просмотрено · ${words} ${plural(words, 'слово', 'слова', 'слов')}</div>
        <div class="bar"><i style="width:${pct}%"></i></div>
      </div></a>`;
  };
  root.innerHTML = `
    ${series.length ? series.map(card).join('') : `
      <div class="empty">
        <div class="empty-art">${icon.anime}</div>
        <h2>Учи английский по любимому аниме</h2>
        <p>Добавь сериал, а в нём серии: видео с английской озвучкой и файл субтитров. Каждое слово в субтитрах можно тапнуть.</p>
        <button class="btn primary" data-a="new-series">Добавить сериал</button>
      </div>`}
    ${HELP}`;
  root.addEventListener('click', async e => {
    if (!e.target.closest('[data-a="new-series"]')) return;
    const title = await promptDialog('Название сериала', '', { placeholder: 'Например, Naruto' });
    if (!title) return;
    const s = { id: uid(), title, created: Date.now(), lastWatched: 0 };
    await db.put('series', s);
    location.hash = '#series-' + s.id;
  });
  $('#app').addEventListener('click', hdrHandler);
  return () => $('#app').removeEventListener('click', hdrHandler);
  async function hdrHandler(e) {
    if (!e.target.closest('#hdr-action [data-a="new-series"]')) return;
    const title = await promptDialog('Название сериала', '', { placeholder: 'Например, Naruto' });
    if (!title) return;
    const s = { id: uid(), title, created: Date.now(), lastWatched: 0 };
    await db.put('series', s);
    location.hash = '#series-' + s.id;
  }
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
          return `<div class="ep ${ep.watched ? 'done' : ''}">
            <a class="ep-main" href="#watch-${esc(ep.id)}">
              <div class="ep-num">${ep.watched ? icon.check : esc(String(ep.order))}</div>
              <div class="grow">
                <div class="t1">${esc(ep.title)}</div>
                <div class="muted">${ep.cues.length} ${plural(ep.cues.length, 'реплика', 'реплики', 'реплик')}${ep.duration ? ' · ' + fmtTime(ep.duration) : ''}${words ? ` · <span class="acc">+${words} ${plural(words, 'слово', 'слова', 'слов')}</span>` : ''}</div>
                ${pct ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
              </div>
            </a>
            <button class="icon-btn" data-ep="${esc(ep.id)}" aria-label="Действия с серией">${icon.list}</button>
          </div>`;
        }).join('') || '<p class="muted center pad">Пока нет серий. Нажми «Добавить серии» и выбери видео и субтитры.</p>'}
      </div>
      ${HELP}`;
  };
  await render();

  const addEpisodes = async () => {
    const files = await pickFile('.srt,.vtt,.ass,.ssa,video/*,.mp4,.m4v,.mov', true);
    if (!files || !files.length) return;
    const subs = files.filter(f => SUB_RE.test(f.name)).sort((a, b) => naturalSort(a.name, b.name));
    const vids = files.filter(f => VID_RE.test(f.name) || f.type.startsWith('video/'));
    if (!subs.length) { toast('Нужен файл субтитров: SRT, VTT или ASS'); return; }
    const existing = await db.byIndex('episodes', 'seriesId', id);
    let order = existing.reduce((m, e) => Math.max(m, e.order || 0), 0);
    let added = 0;
    for (const f of subs) {
      const cues = parseSubtitles(await readText(f), f.name);
      if (!cues.length) { toast('Не удалось прочитать ' + f.name); continue; }
      const vid = vids.find(v => baseName(v.name).toLowerCase() === baseName(f.name).toLowerCase()) || (subs.length === 1 && vids.length === 1 ? vids[0] : null);
      const ep = { id: uid(), seriesId: id, title: prettyTitle(baseName(f.name)), order: ++order, cues, videoName: vid ? vid.name : '', position: 0, duration: 0, watched: false, created: Date.now() };
      await db.put('episodes', ep);
      if (vid) videoUrls.set(ep.id, URL.createObjectURL(vid));
      added++;
    }
    if (added) toast(`Добавлено: ${added} ${plural(added, 'серия', 'серии', 'серий')}`);
    render();
  };

  const epMenu = async epId => {
    const ep = await db.get('episodes', epId);
    const body = openSheet(`
      <h3 class="sheet-title">${esc(ep.title)}</h3>
      <div class="stack">
        <button class="btn ghost wide" data-m="rename">Переименовать</button>
        <button class="btn ghost wide" data-m="subs">Заменить субтитры</button>
        <button class="btn ghost wide" data-m="watched">${ep.watched ? 'Отметить непросмотренной' : 'Отметить просмотренной'}</button>
        <button class="btn danger wide" data-m="delete">Удалить серию</button>
      </div>`);
    body.addEventListener('click', async e => {
      const m = e.target.closest('[data-m]');
      if (!m) return;
      closeSheet();
      await new Promise(r => setTimeout(r, 250));
      if (m.dataset.m === 'rename') {
        const t = await promptDialog('Название серии', ep.title);
        if (t) { ep.title = t; await db.put('episodes', ep); }
      } else if (m.dataset.m === 'subs') {
        const f = await pickFile('.srt,.vtt,.ass,.ssa');
        if (f) {
          const cues = parseSubtitles(await readText(f), f.name);
          if (cues.length) { ep.cues = cues; await db.put('episodes', ep); toast('Субтитры заменены'); } else toast('Не удалось прочитать файл');
        }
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
      await new Promise(r => setTimeout(r, 250));
      if (m.dataset.m === 'rename') {
        const t = await promptDialog('Название сериала', s.title);
        if (t) { s.title = t; await db.put('series', s); setHeader(s.title, { back: '#anime', action: $('#hdr-action').innerHTML }); }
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
    if (e.target.closest('[data-a="add"]')) addEpisodes();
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

// ===== Просмотр серии =====
const SPEEDS = [1, 0.85, 0.7, 0.5];

export async function watchView(root, epId) {
  const ep = await db.get('episodes', epId);
  if (!ep) { location.hash = '#anime'; return; }
  const s = await db.get('series', ep.seriesId);
  const scope = ep.seriesId;
  setHeader(ep.title, { back: '#series-' + ep.seriesId });
  s.lastWatched = Date.now();
  db.put('series', s);

  const prefs = JSON.parse(localStorage.getItem('watchPrefs') || '{"auto":false,"hide":false,"speed":1}');
  const cues = ep.cues;

  root.innerHTML = `
    <div class="player">
     <div class="player-top">
      <div class="video-wrap" id="vwrap">
        <video id="vid" playsinline webkit-playsinline preload="metadata"></video>
        <div class="video-empty" id="vempty">
          <p>Выбери видеофайл этой серии${ep.videoName ? `:<br><b>${esc(ep.videoName)}</b>` : ''}</p>
          <button class="btn primary" data-a="pick">Выбрать видео</button>
          <p class="muted small">Субтитры можно читать и без видео.</p>
        </div>
        <div class="video-tap" id="vtap"></div>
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
      <div class="cue-list" id="cue-list">
        ${cues.map((c, i) => `<div class="cue" data-i="${i}"><button class="cue-t" data-seek="${i}">${fmtTime(c.s)}</button><div class="cue-x">${interactiveHTML(c.text, scope)}</div></div>`).join('')}
      </div>
    </div>`;

  const video = $('#vid', root);
  const nowEl = $('#cue-now', root);
  const listEl = $('#cue-list', root);
  const seek = $('#seek', root);
  let cur = -1;            // индекс текущей реплики
  let autoStopAt = null;   // время, где остановиться (конец реплики)
  let raf = 0;
  let saveTimer = 0;
  let revealed = false;
  let hasVideo = false;

  const findCue = t => {
    let lo = 0, hi = cues.length - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (cues[m].s <= t + 0.05) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans;
  };

  const showCue = (i, scroll = true) => {
    if (i === cur) return;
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

  const setPlayIcon = () => { $('#btn-play', root).innerHTML = video.paused ? icon.play : icon.pause; };

  const tick = () => {
    const t = video.currentTime;
    if (autoStopAt !== null && t >= autoStopAt) {
      video.pause();
      autoStopAt = null;
    }
    const i = findCue(t);
    const inCue = i >= 0 && t <= cues[i].e + 0.4;
    if (inCue) showCue(i);
    if (prefs.auto && !video.paused && inCue && autoStopAt === null && t < cues[i].e - 0.15) autoStopAt = cues[i].e;
    $('#t-cur', root).textContent = fmtTime(t);
    if (video.duration) seek.value = Math.round(t / video.duration * 1000);
    if (!video.paused) raf = requestAnimationFrame(tick);
  };

  const savePos = async () => {
    if (!hasVideo) return;
    ep.position = video.currentTime;
    if (video.duration) ep.duration = video.duration;
    if (ep.duration && ep.position > ep.duration * 0.9) ep.watched = true;
    await db.put('episodes', ep);
  };

  const loadVideo = url => {
    video.src = url;
    hasVideo = true;
    $('#vempty', root).hidden = true;
    video.playbackRate = prefs.speed;
  };

  // переход из карточки слова: открыть серию на нужной реплике
  let pendingSeek = null;
  try {
    const st = JSON.parse(sessionStorage.getItem('seekTo') || 'null');
    if (st && st.ep === epId) { pendingSeek = st.t; sessionStorage.removeItem('seekTo'); }
  } catch (e) { /* */ }

  video.addEventListener('loadedmetadata', () => {
    $('#t-dur', root).textContent = fmtTime(video.duration);
    if (pendingSeek !== null) { video.currentTime = pendingSeek; pendingSeek = null; }
    else if (ep.position > 5 && ep.position < video.duration - 5) video.currentTime = Math.max(0, ep.position - 2);
    video.playbackRate = prefs.speed;
    tick();
  });
  video.addEventListener('error', () => {
    hasVideo = false;
    videoUrls.delete(epId);
    $('#vempty', root).hidden = false;
    $('#vempty', root).innerHTML = `<p><b>Этот файл не открывается на iPhone.</b><br>Скорее всего, это MKV или редкий кодек. Переупакуй его в MP4 (подсказка в списке серий).</p><button class="btn primary" data-a="pick">Выбрать другой файл</button>`;
  });
  video.addEventListener('play', () => { setPlayIcon(); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); });
  video.addEventListener('pause', () => { setPlayIcon(); savePos(); });
  video.addEventListener('seeked', tick);

  if (videoUrls.has(epId)) loadVideo(videoUrls.get(epId));
  saveTimer = setInterval(() => { if (!video.paused) savePos(); }, 5000);

  const playCue = i => {
    if (i < 0 || i >= cues.length) return;
    showCue(i);
    if (!hasVideo) return;
    video.currentTime = cues[i].s;
    if (prefs.auto) autoStopAt = cues[i].e;
    video.play().catch(() => {});
  };

  const openWord = el => {
    const box = el.closest('.cue-now, .cue');
    const i = +(box.dataset.i ?? nowEl.dataset.i);
    const cue = cues[i];
    if (!cue) return;
    if (hasVideo && !video.paused) video.pause();
    flash(el);
    const sentence = sentenceAround(cue.text, +el.dataset.o);
    openWordSheet({
      token: el.textContent, sentence, scope, scopeLabel: s.title,
      source: { type: 'anime', seriesId: ep.seriesId, epId: ep.id, t: cue.s, title: `${s.title} · ${ep.title}` },
      onChange: () => { refreshMarks(nowEl, scope); refreshMarks(listEl, scope); },
    });
  };

  const onClick = async e => {
    const w = e.target.closest('.w');
    if (w && root.contains(w)) {
      if (nowEl.classList.contains('hidden-subs') && !revealed && nowEl.contains(w)) { revealed = true; nowEl.classList.add('revealed'); return; }
      openWord(w); return;
    }
    if (e.target.closest('#cue-now') && nowEl.classList.contains('hidden-subs')) { revealed = true; nowEl.classList.add('revealed'); return; }
    const sk = e.target.closest('[data-seek]');
    if (sk) { playCue(+sk.dataset.seek); return; }
    if (e.target.closest('#vtap')) { if (hasVideo) video.paused ? video.play() : video.pause(); return; }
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
      loadVideo(url);
    }
    if (act === 'play') {
      if (!hasVideo) { toast('Сначала выбери видео'); return; }
      if (video.paused) { autoStopAt = null; if (prefs.auto && cur >= 0 && video.currentTime < cues[cur].e - 0.15) autoStopAt = cues[cur].e; video.play().catch(() => {}); }
      else video.pause();
    }
    if (act === 'prev') {
      const t = hasVideo ? video.currentTime : (cur >= 0 ? cues[cur].s : 0);
      const i = findCue(t);
      const target = i >= 0 && t - cues[i].s > 1.2 ? i : Math.max(0, i - 1);
      playCue(target);
    }
    if (act === 'next') playCue(Math.min(cues.length - 1, (cur < 0 ? findCue(hasVideo ? video.currentTime : 0) : cur) + 1));
    if (act === 'repeat') playCue(cur >= 0 ? cur : Math.max(0, findCue(video.currentTime)));
    if (act === 'speed') {
      prefs.speed = SPEEDS[(SPEEDS.indexOf(prefs.speed) + 1) % SPEEDS.length];
      video.playbackRate = prefs.speed;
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
  const savePrefs = () => localStorage.setItem('watchPrefs', JSON.stringify(prefs));
  listEl.classList.toggle('hidden-subs', prefs.hide);

  seek.addEventListener('input', () => { if (hasVideo && video.duration) { video.currentTime = seek.value / 1000 * video.duration; autoStopAt = null; } });

  root.addEventListener('click', onClick);
  const offWords = onWordsChange(() => { refreshMarks(nowEl, scope); });
  // показать реплику с прошлой позиции (или из карточки слова)
  if (pendingSeek !== null) showCue(findCue(pendingSeek), true);
  else if (ep.position) showCue(findCue(ep.position), true);

  return () => {
    savePos();
    clearInterval(saveTimer);
    cancelAnimationFrame(raf);
    video.pause();
    offWords();
  };
}
