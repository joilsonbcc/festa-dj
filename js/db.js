// Biblioteca guardada no próprio celular (IndexedDB).
let dbp;
const open = () => dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('festa-dj', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('tracks', { keyPath: 'id' });
    r.result.createObjectStore('files');
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
const tx = async (stores, mode, fn) => {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => no(t.error);
  });
};
export const allTracks = () => tx(['tracks'], 'readonly', t => t.objectStore('tracks').getAll());
export const getFile = id => tx(['files'], 'readonly', t => t.objectStore('files').get(id));
export const saveMeta = track => tx(['tracks'], 'readwrite', t => t.objectStore('tracks').put(track));
export const addTrack = (track, blob) => tx(['tracks', 'files'], 'readwrite', t => {
  t.objectStore('files').put(blob, track.id);
  return t.objectStore('tracks').put(track);
});
// A pasta escolhida fica lembrada para buscar só as músicas novas depois.
export const saveFolder = h => tx(['files'], 'readwrite', t => t.objectStore('files').put(h, '__pasta'));
export const getFolder = () => getFile('__pasta');
export const removeTrack = id => tx(['tracks', 'files'], 'readwrite', t => {
  t.objectStore('files').delete(id);
  return t.objectStore('tracks').delete(id);
});
