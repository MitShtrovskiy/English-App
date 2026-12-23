// Локальная база приложения (IndexedDB). Всё хранится только на телефоне.
const DB_NAME = 'anime-english';
const DB_VERSION = 1;

export const STORES = ['kv', 'words', 'books', 'series', 'episodes', 'ignore', 'days'];

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('words')) {
        const s = db.createObjectStore('words', { keyPath: 'id' });
        s.createIndex('lemma', 'lemma', { unique: true });
      }
      if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('series')) db.createObjectStore('series', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('episodes')) {
        const s = db.createObjectStore('episodes', { keyPath: 'id' });
        s.createIndex('seriesId', 'seriesId');
      }
      // key = `${scope}|${lemma}`, scope = 'all' или id сериала
      if (!db.objectStoreNames.contains('ignore')) db.createObjectStore('ignore', { keyPath: 'key' });
      // статистика по дням: { date: 'YYYY-MM-DD', seconds, reviews }
      if (!db.objectStoreNames.contains('days')) db.createObjectStore('days', { keyPath: 'date' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store, mode = 'readonly') {
  const db = await open();
  return db.transaction(store, mode).objectStore(store);
}

export const db = {
  async get(store, key) { return wrap((await tx(store)).get(key)); },
  async put(store, value, key) {
    const s = await tx(store, 'readwrite');
    return wrap(key === undefined ? s.put(value) : s.put(value, key));
  },
  async del(store, key) { return wrap((await tx(store, 'readwrite')).delete(key)); },
  async all(store) { return wrap((await tx(store)).getAll()); },
  async keys(store) { return wrap((await tx(store)).getAllKeys()); },
  async byIndex(store, index, value) { return wrap((await tx(store)).index(index).getAll(value)); },
  async clear(store) { return wrap((await tx(store, 'readwrite')).clear()); },
  async putMany(store, values) {
    const database = await open();
    return new Promise((resolve, reject) => {
      const t = database.transaction(store, 'readwrite');
      const s = t.objectStore(store);
      for (const v of values) s.put(v);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  },
};

// Настройки и мелкие значения
export async function getSetting(key, fallback = null) {
  const v = await db.get('kv', 'set:' + key);
  return v === undefined ? fallback : v;
}
export async function setSetting(key, value) { return db.put('kv', value, 'set:' + key); }

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      const already = await navigator.storage.persisted();
      if (already) return true;
      return await navigator.storage.persist();
    }
  } catch (e) { /* не поддерживается */ }
  return false;
}
