// Карточка слова: открывается по тапу на слово в субтитрах или книге.
import { esc, norm, lemma, candidates } from './text.js';
import { openSheet, closeSheet, toast, $ } from './ui.js';
import { dictionary, translate, explain, translateSentenceAI, geminiConfigured } from './lookup.js';
import { findWord, saveWord, removeWord, ignoreWord, getWord, updateWord } from './store.js';
import { playWord, speak } from './tts.js';
import { humanInterval } from './srs.js';

function headwordOptions(token) {
  const n = norm(token);
  const l = lemma(n);
  const opts = [l];
  if (n !== l) opts.push(n);
  // big -> bigger: сравнительная степень
  if (/(er|est)$/.test(n) && l === n) {
    const c = candidates(n).filter(x => x !== n && x.length >= 3 && !/([b-df-hj-np-tv-z])\1$/.test(x));
    const short = c.find(x => n.startsWith(x + x.slice(-1))) || c.find(x => /(er|est)$/.test(n) && (n === x + 'er' || n === x + 'est' || n === x + 'r' || n === x + 'st'));
    if (short) opts.push(short);
  }
  return [...new Set(opts)];
}

function markSentence(sentence, token) {
  const i = sentence.indexOf(token);
  if (i < 0) return esc(sentence);
  return esc(sentence.slice(0, i)) + '<mark>' + esc(token) + '</mark>' + esc(sentence.slice(i + token.length));
}

/**
 * token — слово как в тексте; sentence — контекст; source — откуда (для примера);
 * scope — id сериала для «это имя»; onChange — после сохранения, чтобы обновить подсветку
 */
export function openWordSheet({ token, sentence, source, scope = null, scopeLabel = '', onChange, onClose }) {
  const existing = findWord(token);
  const opts = headwordOptions(token);
  let head = existing ? existing.lemma : opts[0];
  if (existing && !opts.includes(head)) opts.unshift(head);
  let dict = null;
  let chosenTr = existing ? existing.translation : '';
  let alts = [];

  const body = openSheet(`
    <div class="ws">
      <div class="ws-head">
        <div class="grow">
          <div class="ws-word" id="ws-word"></div>
          <div class="ws-ph" id="ws-ph"></div>
        </div>
        <button class="icon-btn big" data-a="say" aria-label="Произнести">${iconSound()}</button>
      </div>
      <div class="chips" id="ws-forms"></div>
      <div class="ws-tr" id="ws-tr"><span class="skeleton">перевожу…</span></div>
      <div class="chips" id="ws-alts"></div>
      ${sentence ? `<div class="ws-ctx"><span>${markSentence(sentence, token)}</span><button class="icon-btn" data-a="say-ctx" aria-label="Прочитать предложение">${iconSound()}</button></div>
      <div class="row gap wrap">
        <button class="btn small ghost" data-a="trs">Перевести предложение</button>
        <button class="btn small accent-ghost" data-a="ai">${iconSpark()} Объяснить</button>
      </div>` : ''}
      <div id="ws-trs"></div>
      <div id="ws-ai"></div>
      <details class="ws-defs" id="ws-defs" hidden><summary>Значения на английском</summary><div id="ws-defs-body"></div></details>
      <div class="ws-actions" id="ws-actions"></div>
    </div>`, { onClose });

  const renderForms = () => {
    $('#ws-word', body).textContent = head;
    $('#ws-forms', body).innerHTML = opts.length > 1
      ? opts.map(o => `<button class="chip ${o === head ? 'on' : ''}" data-form="${esc(o)}">${esc(o)}</button>`).join('') + '<span class="chip-note">базовая форма</span>'
      : '';
  };

  const renderAlts = () => {
    $('#ws-alts', body).innerHTML = alts.length > 1
      ? alts.map(a => `<button class="chip ${a === chosenTr ? 'on' : ''}" data-tr="${esc(a)}">${esc(a)}</button>`).join('')
      : '';
  };

  const renderActions = () => {
    const w = getWord(head);
    const el = $('#ws-actions', body);
    if (!w) {
      el.innerHTML = `
        <button class="btn primary grow" data-a="learn">Учить</button>
        <button class="btn ghost" data-a="known">Знаю</button>
        <button class="btn ghost" data-a="ignore">${scope ? 'Имя' : 'Не учить'}</button>`;
    } else if (w.status === 'known') {
      el.innerHTML = `<div class="ws-status">Отмечено как известное</div>
        <button class="btn primary grow" data-a="learn">Учить</button>
        <button class="btn ghost" data-a="remove">Убрать</button>`;
    } else {
      const when = w.srs.state === 0 ? 'новое, в ближайшей практике' : 'повтор через ' + humanInterval(Math.max(0, w.srs.due - Date.now()));
      const hasCtx = sentence && w.contexts.some(c => c.text === sentence);
      el.innerHTML = `<div class="ws-status">Учу · ${esc(when)}</div>
        ${sentence && !hasCtx ? '<button class="btn primary grow" data-a="learn">Добавить пример</button>' : ''}
        <button class="btn ghost" data-a="known">Знаю</button>
        <button class="btn ghost" data-a="remove">Убрать</button>`;
    }
  };

  const loadHead = async () => {
    renderForms();
    renderActions();
    $('#ws-ph', body).textContent = '';
    $('#ws-tr', body).innerHTML = '<span class="skeleton">перевожу…</span>';
    const myHead = head;
    translate(head).then(tr => {
      if (myHead !== head) return;
      alts = tr.alts.length ? tr.alts : (tr.main ? [tr.main] : []);
      const w = getWord(head);
      if (w && w.translation) { chosenTr = w.translation; if (!alts.includes(chosenTr)) alts.unshift(chosenTr); }
      else chosenTr = alts[0] || '';
      $('#ws-tr', body).textContent = chosenTr || 'перевод не найден';
      renderAlts();
    }).catch(e => { if (myHead === head) $('#ws-tr', body).textContent = e.message; });
    dictionary(head).then(d => {
      if (myHead !== head) return;
      dict = d;
      if (d.missing) {
        $('#ws-defs', body).hidden = true;
        // если базовая форма не нашлась в словаре, пробуем исходную
        const other = opts.find(o => o !== head);
        if (other && !existing && opts.indexOf(head) === 0) { head = other; loadHead(); }
        return;
      }
      $('#ws-ph', body).textContent = d.phonetic || '';
      $('#ws-defs', body).hidden = !d.meanings.length;
      $('#ws-defs-body', body).innerHTML = d.meanings.map(m => `
        <div class="def"><i>${esc(m.pos)}</i>${m.defs.map(x => `<div>${esc(x.def)}${x.ex ? `<div class="muted">${esc(x.ex)}</div>` : ''}</div>`).join('')}</div>`).join('');
    }).catch(() => {});
  };

  const save = async status => {
    const ctx = sentence ? { text: sentence, form: token, source: source || null, at: Date.now() } : null;
    await saveWord({ lemma: head, form: token, translation: chosenTr, context: ctx, status });
    renderActions();
    onChange && onChange();
  };

  body.addEventListener('click', async e => {
    const f = e.target.closest('[data-form]');
    if (f) { head = f.dataset.form; loadHead(); return; }
    const t = e.target.closest('[data-tr]');
    if (t) {
      chosenTr = t.dataset.tr;
      $('#ws-tr', body).textContent = chosenTr;
      renderAlts();
      const w = getWord(head);
      if (w) { w.translation = chosenTr; await updateWord(w); }
      return;
    }
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.dataset.a;
    if (act === 'say') playWord(head, dict && dict.audio);
    if (act === 'say-ctx') speak(sentence);
    if (act === 'learn') { await save('learning'); toast('Слово добавлено в практику'); }
    if (act === 'known') { await save('known'); toast('Отмечено как известное'); closeSheet(); }
    if (act === 'remove') { await removeWord(head); renderActions(); onChange && onChange(); toast('Слово убрано'); }
    if (act === 'ignore') {
      await ignoreWord(norm(token), scope || 'all', scopeLabel);
      if (lemma(token) !== norm(token)) await ignoreWord(lemma(token), scope || 'all', scopeLabel);
      onChange && onChange();
      toast(scope ? 'Не будет подсвечиваться в этом сериале' : 'Больше не будет подсвечиваться');
      closeSheet();
    }
    if (act === 'trs') {
      const box = $('#ws-trs', body);
      box.innerHTML = '<div class="ws-box"><span class="skeleton">перевожу предложение…</span></div>';
      try {
        const tr = await translate(sentence);
        box.innerHTML = `<div class="ws-box">${esc(tr.main)}</div>`;
      } catch (err) {
        if (await geminiConfigured()) {
          try { box.innerHTML = `<div class="ws-box">${esc(await translateSentenceAI(sentence))}</div>`; return; } catch (e2) { /* */ }
        }
        box.innerHTML = `<div class="ws-box err">${esc(err.message)}</div>`;
      }
    }
    if (act === 'ai') {
      const box = $('#ws-ai', body);
      box.innerHTML = '<div class="ws-box ai"><span class="skeleton">думаю…</span></div>';
      try {
        const text = await explain(head === norm(token) ? token : `${token} (${head})`, sentence);
        box.innerHTML = `<div class="ws-box ai">${formatAI(text)}</div>`;
      } catch (err) {
        box.innerHTML = err.message === 'NO_KEY'
          ? `<div class="ws-box err">Для объяснений нужен бесплатный ключ Gemini. <a href="#settings" data-close>Открыть настройки</a></div>`
          : `<div class="ws-box err">${esc(err.message)}</div>`;
      }
    }
    if (e.target.closest('[data-close]')) closeSheet();
  });

  loadHead();
}

function formatAI(text) {
  return text.split('\n').filter(l => l.trim()).map(l => {
    const m = l.match(/^([А-ЯЁA-Z][^:]{1,20}):\s*(.*)$/);
    return m ? `<div><b>${esc(m[1])}:</b> ${esc(m[2])}</div>` : `<div>${esc(l)}</div>`;
  }).join('');
}

function iconSound() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
}
function iconSpark() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>';
}
