// Keeps the project in this browser (IndexedDB): the settings and the
// screenshots themselves, so a reload brings everything back. Nothing leaves
// the device. If storage isn't available, the tool still works, unsaved.

import { CAROUSEL } from './mode.js';

// Each tool keeps its own project.
const DB = CAROUSEL ? 'carousel-maker' : 'screenshot-framer';
let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('project');
      req.result.createObjectStore('images');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  });
}

export const store = {
  loadProject: () => tx('project', 'readonly', (s) => s.get('current')).catch(() => null),
  saveProject: (p) => tx('project', 'readwrite', (s) => s.put(p, 'current')).catch(() => {}),
  loadImage: (id) => tx('images', 'readonly', (s) => s.get(id)).catch(() => null),
  saveImage: (id, blob) => tx('images', 'readwrite', (s) => s.put(blob, id)).catch(() => {}),
  // Drops images no longer used by `keep` (a Set of ids).
  async prune(keep) {
    try {
      const keys = await tx('images', 'readonly', (s) => s.getAllKeys());
      const gone = keys.filter((k) => !keep.has(k));
      if (gone.length) await tx('images', 'readwrite', (s) => gone.forEach((k) => s.delete(k)));
    } catch {}
  },
};
