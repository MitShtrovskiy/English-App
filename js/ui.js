// Общие элементы интерфейса: шторка снизу, уведомления, диалоги, иконки.
import { esc } from './text.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const P = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
export const icon = {
  play: `<svg viewBox="0 0 24 24" ${P}><path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" ${P}><rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/></svg>`,
  prev: `<svg viewBox="0 0 24 24" ${P}><path d="M18 6l-8 6 8 6V6z"/><path d="M6 6v12"/></svg>`,
  next: `<svg viewBox="0 0 24 24" ${P}><path d="M6 6l8 6-8 6V6z"/><path d="M18 6v12"/></svg>`,
  repeat: `<svg viewBox="0 0 24 24" ${P}><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>`,
  sound: `<svg viewBox="0 0 24 24" ${P}><path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" ${P}><path d="M12 5v14M5 12h14"/></svg>`,
  back: `<svg viewBox="0 0 24 24" ${P}><path d="M15 18l-6-6 6-6"/></svg>`,
  gear: `<svg viewBox="0 0 24 24" ${P}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`,
  anime: `<svg viewBox="0 0 24 24" ${P}><rect x="2.5" y="4.5" width="19" height="13" rx="2.5"/><path d="M6.5 14h7M6.5 11h11"/><path d="M8 21h8"/></svg>`,
  book: `<svg viewBox="0 0 24 24" ${P}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/></svg>`,
  practice: `<svg viewBox="0 0 24 24" ${P}><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>`,
  words: `<svg viewBox="0 0 24 24" ${P}><rect x="3" y="4" width="13" height="16" rx="2"/><path d="M8 4V2.5M19 7v13a2 2 0 0 1-2 2H8"/><path d="M7 9h5M7 13h5"/></svg>`,
  list: `<svg viewBox="0 0 24 24" ${P}><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>`,
  eye: `<svg viewBox="0 0 24 24" ${P}><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`,
  eyeOff: `<svg viewBox="0 0 24 24" ${P}><path d="M17.9 17.9A10.8 10.8 0 0 1 12 19C5 19 1 12 1 12a19.7 19.7 0 0 1 5.1-5.9M9.9 4.2A10 10 0 0 1 12 4c7 0 11 7 11 7a19.9 19.9 0 0 1-2.2 3.2M1 1l22 22"/><path d="M14.1 14.1A3 3 0 0 1 9.9 9.9"/></svg>`,
  stopAt: `<svg viewBox="0 0 24 24" ${P}><path d="M5 12h9"/><path d="M18 6v12"/><path d="M11 8l4 4-4 4"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" ${P}><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>`,
  search: `<svg viewBox="0 0 24 24" ${P}><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>`,
  file: `<svg viewBox="0 0 24 24" ${P}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>`,
  spark: `<svg viewBox="0 0 24 24" ${P}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>`,
  check: `<svg viewBox="0 0 24 24" ${P}><path d="M20 6L9 17l-5-5"/></svg>`,
  x: `<svg viewBox="0 0 24 24" ${P}><path d="M18 6L6 18M6 6l12 12"/></svg>`,
  flame: `<svg viewBox="0 0 24 24" ${P}><path d="M12 22c4 0 7-2.7 7-7 0-4-3-6.5-4.5-9.5C13.5 8 12 9 11 9c0-2.5-1-5-3-7 0 4-4 6.5-4 12 0 4.3 3.6 8 8 8z"/></svg>`,
};

// ===== Уведомления =====
let toastTimer = null;
export function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

// ===== Шторка снизу =====
let sheetClose = null;
export function openSheet(html, { onClose, tall = false } = {}) {
  const wrap = $('#sheet');
  const body = $('#sheet-body');
  body.innerHTML = html;
  wrap.classList.toggle('tall', tall);
  wrap.hidden = false;
  requestAnimationFrame(() => wrap.classList.add('open'));
  body.scrollTop = 0;
  sheetClose = onClose || null;
  return body;
}
export function closeSheet() {
  const wrap = $('#sheet');
  if (wrap.hidden) return;
  wrap.classList.remove('open');
  setTimeout(() => { wrap.hidden = true; $('#sheet-body').innerHTML = ''; }, 220);
  const fn = sheetClose; sheetClose = null;
  if (fn) fn();
}
export function sheetIsOpen() { return !$('#sheet').hidden; }

// ===== Диалоги (alert/confirm/prompt в приложении с экрана «Домой» ведут себя плохо) =====
export function confirmDialog(text, { ok = 'Да', cancel = 'Отмена', danger = false } = {}) {
  return new Promise(resolve => {
    const body = openSheet(`
      <p class="dlg-text">${esc(text)}</p>
      <div class="row gap">
        <button class="btn ghost grow" data-a="no">${esc(cancel)}</button>
        <button class="btn ${danger ? 'danger' : 'primary'} grow" data-a="yes">${esc(ok)}</button>
      </div>`, { onClose: () => resolve(false) });
    body.addEventListener('click', e => {
      const a = e.target.closest('[data-a]');
      if (!a) return;
      sheetClose = null;
      closeSheet();
      resolve(a.dataset.a === 'yes');
    });
  });
}

export function promptDialog(label, value = '', { ok = 'Готово', placeholder = '' } = {}) {
  return new Promise(resolve => {
    const body = openSheet(`
      <form class="stack" id="dlg-form">
        <label class="lbl">${esc(label)}</label>
        <input class="input" id="dlg-input" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off">
        <div class="row gap">
          <button type="button" class="btn ghost grow" data-a="no">Отмена</button>
          <button type="submit" class="btn primary grow">${esc(ok)}</button>
        </div>
      </form>`, { onClose: () => resolve(null) });
    const input = $('#dlg-input', body);
    setTimeout(() => input.focus(), 250);
    body.addEventListener('click', e => {
      if (e.target.closest('[data-a="no"]')) { sheetClose = null; closeSheet(); resolve(null); }
    });
    $('#dlg-form', body).addEventListener('submit', e => {
      e.preventDefault();
      sheetClose = null;
      closeSheet();
      resolve(input.value.trim());
    });
  });
}

// Выбор файла
export function pickFile(accept, multiple = false) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      const files = [...input.files];
      input.remove();
      resolve(multiple ? files : files[0] || null);
    });
    input.click();
  });
}

export function readText(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

export function setHeader(title, { back = null, action = '' } = {}) {
  $('#hdr-title').textContent = title;
  const b = $('#hdr-back');
  b.hidden = !back;
  b.dataset.href = back || '';
  $('#hdr-action').innerHTML = action;
}
