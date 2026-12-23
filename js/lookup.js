// Словарь, перевод и объяснения от ИИ. Все ответы кэшируются на телефоне.
import { db, getSetting, setSetting } from './db.js';

async function cached(key, fn) {
  const hit = await db.get('kv', key);
  if (hit !== undefined) return hit;
  const val = await fn();
  if (val !== null && val !== undefined) await db.put('kv', val, key);
  return val;
}

// Англо-английский словарь: транскрипция, аудио, значения
export async function dictionary(word) {
  return cached('dict:' + word, async () => {
    const r = await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(word));
    if (r.status === 404) return { missing: true };
    if (!r.ok) throw new Error('Словарь недоступен');
    const data = await r.json();
    const out = { phonetic: '', audio: '', meanings: [] };
    for (const e of data) {
      if (!out.phonetic) out.phonetic = e.phonetic || (e.phonetics || []).map(p => p.text).find(Boolean) || '';
      if (!out.audio) {
        const ph = (e.phonetics || []).filter(p => p.audio);
        out.audio = (ph.find(p => /-us\.mp3$/.test(p.audio)) || ph[0] || {}).audio || '';
      }
      for (const m of e.meanings || []) {
        out.meanings.push({
          pos: m.partOfSpeech,
          defs: (m.definitions || []).slice(0, 2).map(d => ({ def: d.definition, ex: d.example || '' })),
        });
      }
    }
    out.meanings = out.meanings.slice(0, 4);
    return out;
  });
}

// Перевод на русский через MyMemory (бесплатно, дневной лимит)
export async function translate(text) {
  const q = text.trim();
  if (!q) return { main: '', alts: [] };
  return cached('tr:' + q.toLowerCase(), async () => {
    const email = await getSetting('mymemoryEmail', '');
    const url = 'https://api.mymemory.translated.net/get?langpair=en|ru&q=' + encodeURIComponent(q) + (email ? '&de=' + encodeURIComponent(email) : '');
    let r;
    try { r = await fetch(url); } catch (e) { throw new Error('Нет связи с сервисом перевода'); }
    if (!r.ok) throw new Error('Перевод недоступен');
    const data = await r.json();
    const main = (data.responseData && data.responseData.translatedText) || '';
    if (data.responseStatus && data.responseStatus !== 200 && data.responseStatus !== '200') {
      throw new Error(/LIMIT|QUOTA/i.test(main) ? 'Закончился дневной лимит перевода' : 'Перевод недоступен');
    }
    if (/MYMEMORY WARNING/i.test(main)) throw new Error('Закончился дневной лимит перевода');
    const alts = [];
    const seen = new Set();
    const clean = s => s.replace(/\s+/g, ' ').trim();
    for (const t of [main, ...(data.matches || []).filter(m => (+m.quality || 0) >= 50).map(m => m.translation)]) {
      const c = clean(t || '');
      if (!c || c.length > 60 || seen.has(c.toLowerCase()) || /[a-z]{3,}/i.test(c) && !/[а-яё]/i.test(c)) continue;
      seen.add(c.toLowerCase());
      alts.push(c);
    }
    return { main: clean(main), alts: alts.slice(0, 4) };
  });
}

// ===== Gemini =====
const API = 'https://generativelanguage.googleapis.com/v1beta';

export async function geminiConfigured() { return !!(await getSetting('geminiKey', '')); }

// Выбирает подходящую модель из доступных по ключу
export async function pickGeminiModel(key) {
  const r = await fetch(`${API}/models?pageSize=200&key=${encodeURIComponent(key)}`);
  if (!r.ok) {
    let msg = 'Ключ не подошёл';
    try { const e = await r.json(); if (e.error && e.error.message) msg += ': ' + e.error.message; } catch (e) { /* */ }
    throw new Error(msg);
  }
  const data = await r.json();
  const names = (data.models || [])
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace(/^models\//, ''));
  if (names.includes('gemini-flash-latest')) return 'gemini-flash-latest';
  const flash = names.filter(n => /^gemini-[\d.]+-flash(-lite)?(-\d+)?$/.test(n));
  const score = n => {
    const v = parseFloat((n.match(/gemini-([\d.]+)/) || [])[1] || 0);
    return v * 10 + (n.includes('lite') ? 0 : 1);
  };
  flash.sort((a, b) => score(b) - score(a));
  if (flash[0]) return flash[0];
  const any = names.find(n => /flash/.test(n) && !/(image|tts|audio|live|embedding|thinking)/.test(n));
  if (any) return any;
  throw new Error('Не нашёл подходящую модель Gemini для этого ключа');
}

async function geminiModelAndKey() {
  const key = await getSetting('geminiKey', '');
  if (!key) throw new Error('NO_KEY');
  let model = await getSetting('geminiModel', '');
  if (!model) { model = await pickGeminiModel(key); await setSetting('geminiModel', model); }
  return { key, model };
}

async function geminiError(r) {
  if (r.status === 429) return new Error('Лимит бесплатных запросов Gemini на сейчас исчерпан, попробуй позже');
  if (r.status === 404) { await setSetting('geminiModel', ''); return new Error('Модель Gemini сменилась, попробуй ещё раз'); }
  let msg = 'Gemini не ответил';
  try { const e = await r.json(); if (e.error && e.error.message) msg += ': ' + e.error.message; } catch (e) { /* */ }
  return new Error(msg);
}

// Запрос к Gemini с потоковым ответом: соединение не простаивает, даже если модель думает минуты
export async function geminiRaw(body) {
  const { key, model } = await geminiModelAndKey();
  let r;
  try {
    r = await fetch(`${API}/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (e) { throw new Error('Нет связи с Gemini'); }
  if (!r.ok) throw await geminiError(r);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '', text = '', finish = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      let d;
      try { d = JSON.parse(line.slice(5)); } catch (e) { continue; }
      if (d.error) throw new Error(d.error.message || 'Ошибка Gemini');
      const c = d.candidates && d.candidates[0];
      if (c && c.content && c.content.parts) text += c.content.parts.filter(p => !p.thought).map(p => p.text || '').join('');
      if (c && c.finishReason) finish = c.finishReason;
    }
  }
  if (!text.trim()) throw new Error(finish === 'SAFETY' ? 'Gemini отказался обрабатывать это видео' : 'Gemini вернул пустой ответ');
  return text.trim();
}

export async function gemini(prompt) {
  return geminiRaw({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3 } });
}

export async function explain(word, sentence) {
  return cached('ai:' + word.toLowerCase() + '|' + sentence, () => gemini(
`Ты помогаешь русскоязычному человеку учить английский (уровень примерно B1) по аниме и книгам.
Объясни слово или выражение «${word}» в этом предложении:
"${sentence}"

Ответь по-русски, кратко (до 90 слов), простым текстом без markdown, ровно в таком виде:
Перевод: <перевод именно в этом контексте>
Смысл: <1–2 предложения, что здесь значит и почему так сказано>
Фраза целиком: <если слово часть фразового глагола, идиомы или устойчивого выражения — эта фраза и её перевод; иначе пропусти строку>
Пример: <ещё один простой пример на английском> — <перевод>`));
}

export async function translateSentenceAI(sentence) {
  return cached('ais:' + sentence, () => gemini(
`Переведи на русский естественно и коротко, учитывая разговорный стиль. Только перевод, без пояснений:
${sentence}`));
}
