const DB_NAME = 'pdf-mapper-db';
const DB_VERSION = 1;
const STORES = { templates: { keyPath: 'id' }, excel: { keyPath: 'id' }, outputs: { keyPath: 'id' }, settings: { keyPath: 'key' } };
let dbPromise = null;
export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      Object.entries(STORES).forEach(([name, cfg]) => { if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: cfg.keyPath }); });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
export async function put(storeName, value) { const db = await openDB(); return new Promise((res, rej) => { const t = db.transaction(storeName, 'readwrite'); t.objectStore(storeName).put(value); t.oncomplete = () => res(value); t.onerror = () => rej(t.error); }); }
export async function get(storeName, key) { const db = await openDB(); return new Promise((res, rej) => { const t = db.transaction(storeName, 'readonly'); const r = t.objectStore(storeName).get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
export async function getAll(storeName) { const db = await openDB(); return new Promise((res, rej) => { const t = db.transaction(storeName, 'readonly'); const r = t.objectStore(storeName).getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); }); }
export async function remove(storeName, key) { const db = await openDB(); return new Promise((res, rej) => { const t = db.transaction(storeName, 'readwrite'); t.objectStore(storeName).delete(key); t.oncomplete = () => res(true); t.onerror = () => rej(t.error); }); }
export async function clear(storeName) { const db = await openDB(); return new Promise((res, rej) => { const t = db.transaction(storeName, 'readwrite'); t.objectStore(storeName).clear(); t.oncomplete = () => res(true); t.onerror = () => rej(t.error); }); }