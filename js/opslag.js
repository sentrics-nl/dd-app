// Lokale opslag in IndexedDB: inspecties (auto-bewaren), foto's (blobs) en instellingen.
const DB = 'dd-app';
const VERSIE = 1;
let dbBelofte = null;

function open() {
  if (dbBelofte) return dbBelofte;
  dbBelofte = new Promise((ok, fout) => {
    const r = indexedDB.open(DB, VERSIE);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of ['inspecties', 'fotos', 'instellingen']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fout(r.error);
  });
  return dbBelofte;
}

async function tx(store, modus, fn) {
  const db = await open();
  return new Promise((ok, fout) => {
    const t = db.transaction(store, modus);
    const s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => ok(r && 'result' in r ? r.result : undefined);
    t.onerror = () => fout(t.error);
    t.onabort = () => fout(t.error);
  });
}

export const lees = (store, sleutel) => tx(store, 'readonly', (s) => s.get(sleutel));
export const schrijf = (store, sleutel, waarde) => tx(store, 'readwrite', (s) => s.put(waarde, sleutel));
export const wis = (store, sleutel) => tx(store, 'readwrite', (s) => s.delete(sleutel));
export const alles = (store) => tx(store, 'readonly', (s) => s.getAll());
export async function wisAlles() {
  for (const s of ['inspecties', 'fotos']) await tx(s, 'readwrite', (st) => st.clear());
}
