const DB = "folio-html-studio";
const RECENT_KEY = "recent-list";
const MAX_RECENT = 10;

export type Draft = {
  id?: string;
  html: string;
  name: string;
  savedAt: number;
  pageCount?: number;
};

async function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("drafts");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveDraft(draft: Draft) {
  const db = await openDb();
  try {
    const existing = await new Promise<Draft[]>((resolve) => {
      const req = db.transaction("drafts").objectStore("drafts").get(RECENT_KEY);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
    const id = draft.id || draft.name;
    const entry: Draft = { ...draft, id };
    const nextList = [
      entry,
      ...existing.filter((item) => (item.id || item.name) !== id),
    ].slice(0, MAX_RECENT);

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("drafts", "readwrite");
      const store = tx.objectStore("drafts");
      store.put(entry, "latest");
      store.put(nextList, RECENT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadDraft(): Promise<Draft | undefined> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction("drafts")
        .objectStore("drafts")
        .get("latest");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function loadRecentDrafts(): Promise<Draft[]> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction("drafts")
        .objectStore("drafts")
        .get(RECENT_KEY);
      request.onsuccess = () =>
        resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export async function deleteRecentDraft(id: string): Promise<Draft[]> {
  const db = await openDb();
  try {
    const existing = await new Promise<Draft[]>((resolve) => {
      const req = db.transaction("drafts").objectStore("drafts").get(RECENT_KEY);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
    const next = existing.filter((item) => (item.id || item.name) !== id);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("drafts", "readwrite");
      tx.objectStore("drafts").put(next, RECENT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return next;
  } finally {
    db.close();
  }
}
