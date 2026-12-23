// Состояние слов в памяти: сохранённые, известные, игнорируемые.
import { db, uid } from './db.js';
import { norm, candidates, lemma } from './text.js';
import { newCard } from './srs.js';

const byLemma = new Map();     // lemma -> запись слова
const ignored = new Map();     // `${scope}|${lemma}` -> запись
const listeners = new Set();

export async function loadStore() {
  byLemma.clear(); ignored.clear();
  for (const w of await db.all('words')) byLemma.set(w.lemma, w);
  for (const i of await db.all('ignore')) ignored.set(i.key, i);
}

export function onWordsChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { for (const fn of listeners) fn(); }

export function allWords() { return [...byLemma.values()]; }
export function getWord(l) { return byLemma.get(l) || null; }

// Найти сохранённое слово для словоформы из текста
export function findWord(token) {
  const n = norm(token);
  const direct = byLemma.get(n) || byLemma.get(lemma(n));
  if (direct) return direct;
  for (const c of candidates(n)) { const w = byLemma.get(c); if (w) return w; }
  return null;
}

export function isIgnored(token, scope) {
  const n = norm(token);
  const ls = [n, lemma(n)];
  for (const l of ls) {
    if (ignored.has('all|' + l)) return true;
    if (scope && ignored.has(scope + '|' + l)) return true;
  }
  return false;
}

// Класс для подсветки слова в тексте
export function wordClass(token, scope) {
  if (isIgnored(token, scope)) return 'ig';
  const w = findWord(token);
  if (!w) return '';
  return w.status === 'known' ? 'kn' : 'lr';
}

export async function saveWord({ lemma: l, form, translation, context, status = 'learning' }) {
  let w = byLemma.get(l);
  const now = Date.now();
  if (!w) {
    w = { id: uid(), lemma: l, forms: [], translation: translation || '', note: '', contexts: [], status, srs: newCard(), created: now, updated: now };
  }
  w.status = status;
  if (status === 'learning' && !w.srs) w.srs = newCard();
  if (translation && !w.translation) w.translation = translation;
  if (form && !w.forms.includes(form.toLowerCase())) w.forms.push(form.toLowerCase());
  if (context && context.text && !w.contexts.some(c => c.text === context.text)) {
    w.contexts.unshift(context);
    w.contexts = w.contexts.slice(0, 6);
  }
  w.updated = now;
  byLemma.set(l, w);
  await db.put('words', w);
  emit();
  return w;
}

export async function updateWord(w) {
  w.updated = Date.now();
  byLemma.set(w.lemma, w);
  await db.put('words', w);
  emit();
}

export async function removeWord(l) {
  const w = byLemma.get(l);
  if (!w) return;
  byLemma.delete(l);
  await db.del('words', w.id);
  emit();
}

export async function ignoreWord(l, scope = 'all', label = '') {
  const key = scope + '|' + l;
  const rec = { key, lemma: l, scope, label, created: Date.now() };
  ignored.set(key, rec);
  await db.put('ignore', rec);
  emit();
}

export async function unignore(key) {
  ignored.delete(key);
  await db.del('ignore', key);
  emit();
}

export function ignoredList(scope) {
  return [...ignored.values()].filter(i => !scope || i.scope === scope);
}

export function wordFromId(id) { return allWords().find(w => w.id === id) || null; }
