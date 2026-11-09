// Recordings kept on this device until they are uploaded (L2, L6). The audio is saved in pieces
// while recording, so a call, a locked screen or a closed tab keeps everything captured so far,
// and a recording can wait for "Upload later". Stored in IndexedDB, never sent anywhere else.

export interface LocalRecording {
  localId: string;
  studentId: string;
  studentName: string;
  title: string;
  lessonTypeId?: string;
  contentType: string;
  startedAt: string;
  durationSeconds: number;
  /** recording: still being made (or cut off); saved: ready to upload. */
  status: 'recording' | 'saved';
  /** Set once the server knows about it, so an upload can resume. */
  serverId?: string;
  source: 'recorded' | 'uploaded';
}

const DB = 'bg-recorder';
const META = 'recordings';
const CHUNKS = 'chunks';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore(META, { keyPath: 'localId' });
      db.createObjectStore(CHUNKS, { keyPath: ['localId', 'seq'] });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(stores: string[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const saveMeta = (r: LocalRecording) => run([META], 'readwrite', (t) => void t.objectStore(META).put(r));

export const getMeta = (localId: string) => run<LocalRecording>([META], 'readonly', (t) => t.objectStore(META).get(localId));

export async function listLocal(): Promise<LocalRecording[]> {
  const all = (await run<LocalRecording[]>([META], 'readonly', (t) => t.objectStore(META).getAll())) ?? [];
  return all.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export const addChunk = (localId: string, seq: number, blob: Blob) =>
  run([CHUNKS], 'readwrite', (t) => void t.objectStore(CHUNKS).put({ localId, seq, blob }));

/** The whole recording as one file. */
export async function audioOf(r: LocalRecording): Promise<Blob> {
  const rows =
    (await run<{ seq: number; blob: Blob }[]>([CHUNKS], 'readonly', (t) =>
      t.objectStore(CHUNKS).getAll(IDBKeyRange.bound([r.localId, 0], [r.localId, Number.MAX_SAFE_INTEGER])),
    )) ?? [];
  return new Blob(
    rows.sort((a, b) => a.seq - b.seq).map((x) => x.blob),
    { type: r.contentType },
  );
}

export async function removeLocal(localId: string): Promise<void> {
  await run([META, CHUNKS], 'readwrite', (t) => {
    t.objectStore(META).delete(localId);
    t.objectStore(CHUNKS).delete(IDBKeyRange.bound([localId, 0], [localId, Number.MAX_SAFE_INTEGER]));
  });
}

export const newLocalId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
