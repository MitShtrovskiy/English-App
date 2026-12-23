// Текст, в котором каждое слово можно тапнуть.
import { tokenize, esc } from './text.js';
import { wordClass } from './store.js';

export function interactiveHTML(text, scope) {
  let pos = 0;
  return tokenize(text).map(t => {
    const o = pos; pos += t.t.length;
    return t.w ? `<span class="w ${wordClass(t.t, scope)}" data-o="${o}">${esc(t.t)}</span>` : esc(t.t);
  }).join('');
}

export function refreshMarks(root, scope) {
  if (!root) return;
  for (const el of root.querySelectorAll('.w')) {
    const c = 'w ' + wordClass(el.textContent, scope);
    if (el.className !== c) el.className = c;
  }
}

// Короткая подсветка нажатого слова
export function flash(el) {
  el.classList.add('tap');
  setTimeout(() => el.classList.remove('tap'), 600);
}
