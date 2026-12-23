// Ежедневная практика: повторение своих слов разными упражнениями.
import { esc, words as splitWords, norm, plural } from './text.js';
import { $, icon, setHeader, toast } from './ui.js';
import { allWords, updateWord } from './store.js';
import { review, preview, isDue, isNew, isLearned, Rating } from './srs.js';
import { speak, playWord, ttsAvailable, stopSpeaking } from './tts.js';
import { getDay, addToday, goalMinutes, streakInfo, lastDays } from './stats.js';
import { getSetting } from './db.js';

const DAY_NAMES = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

// ===== Главный экран практики =====
export async function practiceView(root) {
  setHeader('Практика');
  const ws = allWords().filter(w => w.status === 'learning');
  const due = ws.filter(w => isDue(w.srs));
  const newPerDay = +(await getSetting('newPerDay', 10));
  const day = await getDay();
  const newLeft = Math.max(0, newPerDay - (day.newCount || 0));
  const fresh = ws.filter(w => isNew(w.srs)).length;
  const newToday = Math.min(newLeft, fresh);
  const goal = await goalMinutes();
  const mins = Math.floor((day.seconds || 0) / 60);
  const pct = Math.min(1, (day.seconds || 0) / (goal * 60));
  const { streak, todayDone } = await streakInfo();
  const week = await lastDays(7);
  const maxSec = Math.max(goal * 60, ...week.map(d => d.seconds || 0));
  const learned = allWords().filter(w => w.status === 'learning' && isLearned(w.srs)).length;
  const known = allWords().filter(w => w.status === 'known').length;
  const lastBackup = +(localStorage.getItem('lastBackup') || 0);
  const needBackup = allWords().length >= 5 && Date.now() - lastBackup > 7 * 864e5;
  const R = 52, C = 2 * Math.PI * R;

  root.innerHTML = `
    ${needBackup ? `<a class="card warn row gap" href="#settings">${icon.file}<div class="grow"><b>Сделай резервную копию</b><div class="small">Прогресс хранится только на телефоне. Копия займёт пару секунд.</div></div></a>` : ''}
    <section class="today card">
      <div class="ring">
        <svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="${R}" class="ring-bg"/><circle cx="60" cy="60" r="${R}" class="ring-fg" style="opacity:${pct > 0.01 ? 1 : 0}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}"/></svg>
        <div class="ring-c"><b>${mins}</b><span>из ${goal} мин</span></div>
      </div>
      <div class="grow">
        <div class="streak ${todayDone ? 'lit' : ''}">${icon.flame}<b>${streak}</b> ${plural(streak, 'день', 'дня', 'дней')} подряд</div>
        <div class="muted">${todayDone ? 'Цель на сегодня выполнена' : 'Время в аниме, книгах и практике идёт в зачёт'}</div>
        <div class="due-line"><b>${due.length}</b> на повторение · <b>${newToday}</b> ${plural(newToday, 'новое', 'новых', 'новых')}</div>
      </div>
    </section>
    <button class="btn primary wide big" data-a="start" ${due.length + newToday ? '' : 'disabled'}>${icon.practice} ${due.length + newToday ? 'Начать практику' : 'Всё повторено'}</button>
    ${!ws.length ? `<p class="muted center pad">Пока нет слов для практики. Тапай незнакомые слова в аниме или книгах и нажимай «Учить».</p>` : ''}
    <section class="card">
      <div class="lbl">Последние 7 дней</div>
      <div class="week">${week.map(d => {
        const [y, m, dd] = d.date.split('-').map(Number);
        const h = Math.round((d.seconds || 0) / maxSec * 100);
        const ok = (d.seconds || 0) >= goal * 60;
        return `<div class="wk"><div class="wk-bar"><i class="${ok ? 'ok' : ''}" style="height:${Math.max(h, d.seconds ? 4 : 0)}%"></i></div><span>${DAY_NAMES[new Date(y, m - 1, dd).getDay()]}</span><small>${Math.round((d.seconds || 0) / 60)}</small></div>`;
      }).join('')}</div>
    </section>
    <section class="stats">
      <div class="stat"><b>${ws.length}</b><span>учу</span></div>
      <div class="stat"><b>${learned}</b><span>выучено</span></div>
      <div class="stat"><b>${known}</b><span>уже знал</span></div>
    </section>`;

  root.addEventListener('click', e => {
    if (e.target.closest('[data-a="start"]')) runSession(root, due, newToday);
  });
}

// ===== Сессия =====
async function runSession(root, due, newCount) {
  const fresh = allWords().filter(w => w.status === 'learning' && isNew(w.srs)).sort((a, b) => a.created - b.created).slice(0, newCount);
  const reviews = [...due].sort((a, b) => a.srs.due - b.srs.due).slice(0, 80);
  // новые слова вперемешку с повторениями: одно новое через каждые 3 повтора
  const queue = [];
  let ni = 0;
  reviews.forEach((w, i) => { queue.push(w); if (i % 3 === 2 && ni < fresh.length) queue.push(fresh[ni++]); });
  while (ni < fresh.length) queue.push(fresh[ni++]);
  const total = queue.length;
  let doneCount = 0, correct = 0;
  const seen = new Set();

  setHeader('Практика', { back: '#practice' });
  document.body.classList.add('deep');

  const pool = allWords().filter(w => w.translation);

  const next = () => {
    stopSpeaking();
    if (!queue.length) return finish();
    const w = queue.shift();
    showExercise(w);
  };

  const finish = async () => {
    const day = await getDay();
    const goal = await goalMinutes();
    root.innerHTML = `
      <div class="done-screen">
        <div class="done-art">${icon.check}</div>
        <h2>Готово!</h2>
        <p>${seen.size} ${plural(seen.size, 'слово', 'слова', 'слов')} · ${correct} ${plural(correct, 'верный ответ', 'верных ответа', 'верных ответов')}</p>
        <p class="muted">Сегодня ${Math.floor((day.seconds || 0) / 60)} из ${goal} минут</p>
        <a class="btn primary wide" href="#practice">К практике</a>
        <a class="btn ghost wide" href="#anime">Смотреть аниме</a>
      </div>`;
  };

  const grade = async (w, rating) => {
    const wasNew = isNew(w.srs);
    w.srs = review(w.srs, rating);
    await updateWord(w);
    await addToday({ reviews: 1, newCount: wasNew && !seen.has(w.id) ? 1 : 0 });
    seen.add(w.id);
    doneCount++;
    if (rating >= Rating.Good) correct++;
    // короткий интервал — показать ещё раз в этой же сессии
    if (w.srs.due - Date.now() < 20 * 60000) queue.splice(Math.min(queue.length, 3), 0, w);
  };

  const ctxOf = w => w.contexts.find(c => c.text && c.form && new RegExp(`\\b${escRe(c.form)}\\b`, 'i').test(c.text)) || null;

  const pickType = w => {
    if (isNew(w.srs)) return 'intro';
    const ctx = ctxOf(w);
    const types = ['flash', 'flash'];
    if (pool.length >= 4 && w.translation) types.push('choose', 'choose');
    if (ctx && ttsAvailable()) types.push('listen', 'listen');
    if (ctx) { const n = splitWords(ctx.text).length; if (n >= 4 && n <= 12) types.push('build', 'build'); }
    if (ctx && pool.length >= 4) types.push('fill');
    return types[Math.floor(Math.random() * types.length)];
  };

  const frame = (inner, label) => {
    root.innerHTML = `
      <div class="ex">
        <div class="ex-top"><div class="bar grow"><i style="width:${Math.round(doneCount / Math.max(total, doneCount + queue.length + 1) * 100)}%"></i></div><span class="muted small">${label}</span></div>
        ${inner}
      </div>`;
  };

  const marked = (text, form) => esc(text).replace(new RegExp(`\\b(${escRe(esc(form))})\\b`, 'i'), '<mark>$1</mark>');
  const blanked = (text, form) => esc(text).replace(new RegExp(`\\b${escRe(esc(form))}\\b`, 'i'), '<span class="blank">_____</span>');
  const src = c => c && c.source && c.source.title ? `<div class="ex-src">${esc(c.source.title)}</div>` : '';

  // Блок результата с кнопкой «Дальше»
  const result = (w, ok, extra = '') => {
    const c = ctxOf(w) || w.contexts[0];
    return `<div class="ex-res ${ok ? 'ok' : 'bad'}">
      <div class="ex-res-h">${ok ? icon.check + ' Верно' : icon.x + ' Не совсем'}</div>
      ${extra}
      <div class="ex-word-sm"><b>${esc(w.lemma)}</b> — ${esc(w.translation || '')}</div>
      ${c ? `<div class="ex-ctx">${marked(c.text, c.form || w.lemma)}</div>` : ''}
      <button class="btn primary wide" data-a="next">Дальше</button>
    </div>`;
  };

  const showExercise = w => {
    const type = pickType(w);
    const c = ctxOf(w) || w.contexts[0] || null;
    const form = (c && c.form) || w.lemma;

    if (type === 'intro') {
      frame(`
        <div class="ex-card">
          <div class="ex-kind">Новое слово</div>
          <div class="ex-word">${esc(w.lemma)} <button class="icon-btn" data-a="say">${icon.sound}</button></div>
          <div class="ex-tr">${esc(w.translation || '—')}</div>
          ${c ? `<div class="ex-ctx">${marked(c.text, form)}</div>${src(c)}` : ''}
        </div>
        <div class="row gap">
          <button class="btn ghost grow" data-r="${Rating.Easy}">Уже знаю</button>
          <button class="btn primary grow" data-r="${Rating.Good}">Запомнил</button>
        </div>`, 'новое');
      playWord(w.lemma);
    }

    if (type === 'flash') {
      const pv = preview(w.srs);
      frame(`
        <div class="ex-card">
          <div class="ex-kind">Вспомни перевод</div>
          <div class="ex-word">${esc(w.lemma)} <button class="icon-btn" data-a="say">${icon.sound}</button></div>
          ${c ? `<div class="ex-ctx">${marked(c.text, form)}</div>${src(c)}` : ''}
          <div class="ex-back" id="back" hidden><div class="ex-tr">${esc(w.translation || '—')}</div></div>
        </div>
        <button class="btn primary wide" data-a="show" id="show">Показать перевод</button>
        <div class="grades" id="grades" hidden>
          <button class="g g1" data-r="${Rating.Again}">Не помню<small>${pv[Rating.Again]}</small></button>
          <button class="g g2" data-r="${Rating.Hard}">С трудом<small>${pv[Rating.Hard]}</small></button>
          <button class="g g3" data-r="${Rating.Good}">Помню<small>${pv[Rating.Good]}</small></button>
          <button class="g g4" data-r="${Rating.Easy}">Легко<small>${pv[Rating.Easy]}</small></button>
        </div>`, 'карточка');
    }

    if (type === 'choose') {
      const opts = shuffle([w.translation, ...shuffle(pool.filter(x => x.id !== w.id && x.translation && x.translation !== w.translation)).slice(0, 3).map(x => x.translation)]);
      frame(`
        <div class="ex-card">
          <div class="ex-kind">Как переводится?</div>
          <div class="ex-word">${esc(w.lemma)} <button class="icon-btn" data-a="say">${icon.sound}</button></div>
          ${c ? `<div class="ex-ctx">${marked(c.text, form)}</div>` : ''}
        </div>
        <div class="opts">${opts.map(o => `<button class="opt" data-opt="${esc(o)}">${esc(o)}</button>`).join('')}</div>
        <div id="res"></div>`, 'выбор');
      root.dataset.answer = w.translation;
    }

    if (type === 'fill') {
      const others = shuffle(pool.filter(x => x.id !== w.id && x.lemma !== norm(form))).slice(0, 3).map(x => (x.contexts.find(cc => cc.form)?.form || x.lemma).toLowerCase());
      const opts = shuffle([form.toLowerCase(), ...others]);
      frame(`
        <div class="ex-card">
          <div class="ex-kind">Вставь подходящее слово</div>
          <div class="ex-ctx big">${blanked(c.text, form)}</div>
          <div class="muted">подсказка: ${esc(w.translation || '')}</div>
        </div>
        <div class="opts">${opts.map(o => `<button class="opt" data-opt="${esc(o)}">${esc(o)}</button>`).join('')}</div>
        <div id="res"></div>`, 'пропуск');
      root.dataset.answer = form.toLowerCase();
    }

    if (type === 'listen') {
      frame(`
        <div class="ex-card">
          <div class="ex-kind">Послушай и впиши пропущенное слово</div>
          <div class="ex-ctx big">${blanked(c.text, form)}</div>
          <button class="btn ghost" data-a="say-ctx">${icon.sound} Ещё раз</button>
          <button class="btn ghost small" data-a="slow">медленнее</button>
        </div>
        <form id="lform" class="row gap">
          <input class="input grow" id="lin" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="слово">
          <button class="btn primary" type="submit">Проверить</button>
        </form>
        <div id="res"></div>`, 'на слух');
      setTimeout(() => speak(c.text), 300);
      $('#lform', root).addEventListener('submit', async e => {
        e.preventDefault();
        const val = norm($('#lin', root).value.trim());
        if (!val) return;
        const ok = [norm(form), w.lemma, ...(w.forms || [])].includes(val);
        $('#lform', root).hidden = true;
        $('#res', root).innerHTML = result(w, ok, ok ? '' : `<div>Правильно: <b>${esc(form)}</b></div>`);
        await grade(w, ok ? Rating.Good : Rating.Again);
      });
      setTimeout(() => { const i = $('#lin', root); if (i) i.focus(); }, 350);
    }

    if (type === 'build') {
      const target = splitWords(c.text);
      const chips = shuffle(target.map((t, i) => ({ t, i })));
      frame(`
        <div class="ex-card">
          <div class="ex-kind">Собери фразу со словом «${esc(w.lemma)}»</div>
          <div class="muted">${esc(w.translation || '')}</div>
          <div class="build-ans" id="ans"></div>
        </div>
        <div class="build-pool" id="pool">${chips.map((ch, k) => `<button class="chip big" data-b="${k}">${esc(ch.t)}</button>`).join('')}</div>
        <button class="btn primary wide" data-a="check-build" id="cb" disabled>Проверить</button>
        <div id="res"></div>`, 'порядок слов');
      const answer = [];
      root._build = { chips, answer, target, w };
    }

    root._w = w;
    root._c = c;
  };

  root.onclick = async e => {
    const w = root._w;
    const c = root._c;
    const a = e.target.closest('[data-a]');
    const act = a && a.dataset.a;
    if (act === 'next') { next(); return; }
    if (act === 'say') { playWord(w.lemma); return; }
    if (act === 'say-ctx' && c) { speak(c.text); return; }
    if (act === 'slow' && c) { speak(c.text, { rate: 0.7 }); return; }
    if (act === 'show') {
      $('#back', root).hidden = false; $('#grades', root).hidden = false; a.hidden = true;
      return;
    }
    const r = e.target.closest('[data-r]');
    if (r) { await grade(w, +r.dataset.r); next(); return; }
    const o = e.target.closest('[data-opt]');
    if (o && !root.querySelector('.opt.locked')) {
      const ok = o.dataset.opt.toLowerCase() === (root.dataset.answer || '').toLowerCase();
      root.querySelectorAll('.opt').forEach(b => {
        b.classList.add('locked');
        if (b.dataset.opt.toLowerCase() === root.dataset.answer.toLowerCase()) b.classList.add('right');
      });
      if (!ok) o.classList.add('wrong');
      $('#res', root).innerHTML = result(w, ok);
      await grade(w, ok ? Rating.Good : Rating.Again);
      if (c) speak(c.text);
      return;
    }
    const b = e.target.closest('[data-b]');
    if (b && root._build) {
      const st = root._build;
      const k = +b.dataset.b;
      if (b.closest('#pool')) { st.answer.push(k); b.classList.add('used'); b.disabled = true; }
      else { st.answer.splice(st.answer.indexOf(k), 1); const pb = root.querySelector(`#pool [data-b="${k}"]`); pb.classList.remove('used'); pb.disabled = false; }
      $('#ans', root).innerHTML = st.answer.map(i => `<button class="chip big on" data-b="${i}">${esc(st.chips[i].t)}</button>`).join('');
      $('#cb', root).disabled = st.answer.length !== st.chips.length;
      return;
    }
    if (act === 'check-build' && root._build) {
      const st = root._build;
      const got = st.answer.map(i => st.chips[i].t.toLowerCase()).join(' ');
      const ok = got === st.target.map(t => t.toLowerCase()).join(' ');
      a.hidden = true;
      $('#pool', root).hidden = true;
      $('#res', root).innerHTML = result(w, ok, ok ? '' : `<div>Правильно: <b>${esc(c.text)}</b></div>`);
      root._build = null;
      await grade(w, ok ? Rating.Good : Rating.Again);
      speak(c.text);
    }
  };

  if (!queue.length) { toast('Нечего повторять'); return; }
  next();
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
