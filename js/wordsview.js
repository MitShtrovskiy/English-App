// Раздел «Слова»: все сохранённые слова, поиск, редактирование.
import { esc, plural } from './text.js';
import { $, icon, setHeader, openSheet, closeSheet, confirmDialog, toast } from './ui.js';
import { allWords, updateWord, removeWord, ignoredList, unignore, wordFromId } from './store.js';
import { isDue, isNew, isLearned, humanInterval, newCard } from './srs.js';
import { speak, playWord } from './tts.js';

let filter = 'learning';
let query = '';

function statusLine(w) {
  if (w.status === 'known') return 'знаю';
  if (isNew(w.srs)) return 'новое';
  if (isDue(w.srs)) return 'пора повторить';
  return (isLearned(w.srs) ? 'выучено · ' : '') + 'через ' + humanInterval(w.srs.due - Date.now());
}

export async function wordsView(root) {
  setHeader('Слова');
  const render = () => {
    const all = allWords();
    const counts = {
      learning: all.filter(w => w.status === 'learning').length,
      learned: all.filter(w => w.status === 'learning' && isLearned(w.srs)).length,
      known: all.filter(w => w.status === 'known').length,
      ignored: ignoredList().length,
    };
    let list = [];
    if (filter === 'learning') list = all.filter(w => w.status === 'learning');
    if (filter === 'learned') list = all.filter(w => w.status === 'learning' && isLearned(w.srs));
    if (filter === 'known') list = all.filter(w => w.status === 'known');
    const q = query.trim().toLowerCase();
    if (q) list = list.filter(w => w.lemma.includes(q) || (w.translation || '').toLowerCase().includes(q));
    list.sort((a, b) => b.created - a.created);
    const ign = filter === 'ignored' ? ignoredList().filter(i => !q || i.lemma.includes(q)) : [];

    root.innerHTML = `
      <div class="seg">
        ${[['learning', 'Учу'], ['learned', 'Выучено'], ['known', 'Знаю'], ['ignored', 'Не учить']].map(([k, l]) => `<button class="${filter === k ? 'on' : ''}" data-f="${k}">${l}<small>${counts[k]}</small></button>`).join('')}
      </div>
      <input class="input" id="wq" type="search" placeholder="Поиск по слову или переводу" value="${esc(query)}" autocomplete="off">
      ${filter === 'ignored'
        ? `<div class="list">${ign.map(i => `<div class="wrow"><div class="grow"><b>${esc(i.lemma)}</b><div class="muted small">${i.scope === 'all' ? 'везде' : 'в сериале ' + esc(i.label || '')}</div></div><button class="btn small ghost" data-un="${esc(i.key)}">Вернуть</button></div>`).join('') || '<p class="muted center pad">Пусто</p>'}</div>`
        : `<div class="list">${list.map(w => `
          <button class="wrow" data-w="${esc(w.id)}">
            <div class="grow">
              <div><b>${esc(w.lemma)}</b> <span class="muted">— ${esc(w.translation || '')}</span></div>
              <div class="muted small">${esc(statusLine(w))}${w.contexts[0] && w.contexts[0].source ? ' · ' + esc(w.contexts[0].source.title || '') : ''}</div>
            </div>
          </button>`).join('') || `<p class="muted center pad">${q ? 'Ничего не найдено' : 'Пока пусто. Слова появятся, когда ты начнёшь сохранять их в аниме и книгах.'}</p>`}</div>`}`;
    const input = $('#wq', root);
    input.addEventListener('input', () => { query = input.value; const pos = input.selectionStart; render(); const i2 = $('#wq', root); i2.focus(); i2.setSelectionRange(pos, pos); });
  };
  render();

  root.addEventListener('click', async e => {
    const f = e.target.closest('[data-f]');
    if (f) { filter = f.dataset.f; render(); return; }
    const un = e.target.closest('[data-un]');
    if (un) { await unignore(un.dataset.un); render(); return; }
    const r = e.target.closest('[data-w]');
    if (r) openDetail(r.dataset.w, render);
  });
}

function openDetail(id, onDone) {
  const w = wordFromId(id);
  if (!w) return;
  const body = openSheet(`
    <div class="ws">
      <div class="ws-head">
        <div class="grow"><div class="ws-word">${esc(w.lemma)}</div><div class="muted small">${esc(statusLine(w))}${w.forms && w.forms.length ? ' · формы: ' + esc(w.forms.join(', ')) : ''}</div></div>
        <button class="icon-btn big" data-a="say">${icon.sound}</button>
      </div>
      <label class="lbl">Перевод</label>
      <input class="input" id="wd-tr" value="${esc(w.translation || '')}">
      <label class="lbl">Заметка</label>
      <textarea class="input" id="wd-note" rows="2" placeholder="Своя подсказка, ассоциация">${esc(w.note || '')}</textarea>
      ${w.contexts.length ? `<div class="lbl">Примеры</div>${w.contexts.map((c, i) => `
        <div class="ctx-item">
          <div>${esc(c.text)}</div>
          <div class="row gap small">
            <span class="muted grow">${esc((c.source && c.source.title) || '')}</span>
            <button class="btn small ghost" data-say="${i}">${icon.sound}</button>
            ${c.source && (c.source.epId || c.source.bookId) ? `<button class="btn small ghost" data-go="${i}">Открыть</button>` : ''}
          </div>
        </div>`).join('')}` : ''}
      <div class="ws-actions">
        <button class="btn primary grow" data-a="save">Сохранить</button>
        ${w.status === 'known' ? '<button class="btn ghost" data-a="learn">Учить</button>' : '<button class="btn ghost" data-a="reset">Сначала</button>'}
        <button class="btn ghost" data-a="del">${icon.trash}</button>
      </div>
    </div>`, { onClose: onDone, tall: true });

  body.addEventListener('click', async e => {
    const s = e.target.closest('[data-say]');
    if (s) { speak(w.contexts[+s.dataset.say].text); return; }
    const g = e.target.closest('[data-go]');
    if (g) {
      const c = w.contexts[+g.dataset.go];
      if (c.source.epId) { sessionStorage.setItem('seekTo', JSON.stringify({ ep: c.source.epId, t: c.source.t })); location.hash = '#watch-' + c.source.epId; }
      else location.hash = '#read-' + c.source.bookId;
      closeSheet();
      return;
    }
    const a = e.target.closest('[data-a]');
    if (!a) return;
    if (a.dataset.a === 'say') playWord(w.lemma);
    if (a.dataset.a === 'save') {
      w.translation = $('#wd-tr', body).value.trim();
      w.note = $('#wd-note', body).value.trim();
      await updateWord(w); toast('Сохранено'); closeSheet();
    }
    if (a.dataset.a === 'learn') { w.status = 'learning'; w.srs = newCard(); await updateWord(w); toast('Слово добавлено в практику'); closeSheet(); }
    if (a.dataset.a === 'reset') {
      if (await confirmDialog('Начать учить это слово заново?')) { w.srs = newCard(); await updateWord(w); toast('Прогресс по слову сброшен'); }
      onDone();
    }
    if (a.dataset.a === 'del') {
      if (await confirmDialog(`Удалить слово «${w.lemma}»?`, { ok: 'Удалить', danger: true })) { await removeWord(w.lemma); toast('Удалено'); }
      onDone();
    }
  });
}
