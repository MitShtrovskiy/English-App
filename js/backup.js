// Резервная копия всего прогресса в один файл и восстановление из него.
import { db, STORES } from './db.js';
import { today } from './text.js';

export async function makeBackup() {
  const data = { app: 'anime-english', version: 1, created: new Date().toISOString(), stores: {} };
  for (const s of STORES) {
    if (s === 'kv') {
      // из kv берём только настройки; кэш словаря и переводов не нужен
      const keys = (await db.keys('kv')).filter(k => String(k).startsWith('set:'));
      data.stores.kv = [];
      for (const k of keys) data.stores.kv.push([k, await db.get('kv', k)]);
    } else data.stores[s] = await db.all(s);
  }
  const json = JSON.stringify(data);
  const name = `anime-english-${today()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  // На iPhone — через меню «Поделиться» → «Сохранить в Файлы»
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      localStorage.setItem('lastBackup', Date.now());
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  localStorage.setItem('lastBackup', Date.now());
  return 'downloaded';
}

export async function restoreBackup(file) {
  const data = JSON.parse(await file.text());
  if (data.app !== 'anime-english' || !data.stores) throw new Error('Это не файл резервной копии приложения');
  for (const s of STORES) {
    if (!data.stores[s]) continue;
    if (s === 'kv') {
      for (const [k, v] of data.stores.kv) await db.put('kv', v, k);
    } else {
      await db.clear(s);
      await db.putMany(s, data.stores[s]);
    }
  }
  return {
    words: (data.stores.words || []).length,
    books: (data.stores.books || []).length,
    episodes: (data.stores.episodes || []).length,
  };
}
