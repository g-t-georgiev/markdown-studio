/**
 * Recently opened folders and files. File System Access handles can be stored in IndexedDB
 * (not localStorage), which is how a folder reopens on the next visit. The desktop app's
 * handles are stored as their data and revived on the way out (`reviveHandle`).
 */
import { reviveHandle } from "../tauri/fsAccess.ts";

export interface RecentEntry {
  kind: "folder" | "file";
  name: string;
  handle: FileSystemHandle;
  /** For a file opened inside a folder: its workspace path. */
  path?: string;
  opened: number;
}

const DB = "markdown-studio";
const STORE = "kv";
const KEY = "recent";
const LIMIT = 8;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB unavailable"));
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
    });
  } finally {
    db.close();
  }
}

export async function getRecent(): Promise<RecentEntry[]> {
  try {
    const entries = ((await run("readonly", (s) => s.get(KEY))) as RecentEntry[] | undefined) ?? [];
    return entries.map((e) => ({ ...e, handle: reviveHandle(e.handle) }));
  } catch {
    return [];
  }
}

async function setRecent(entries: RecentEntry[]): Promise<void> {
  try {
    await run("readwrite", (s) => s.put(entries, KEY));
  } catch {
    /* storage unavailable (private window): the list is just not remembered */
  }
}

async function same(a: RecentEntry, b: RecentEntry): Promise<boolean> {
  if (a.kind !== b.kind) return false;
  try {
    return await a.handle.isSameEntry(b.handle);
  } catch {
    return false;
  }
}

/** Put `entry` first, dropping older copies of the same folder or file. */
export async function addRecent(entry: Omit<RecentEntry, "opened">): Promise<void> {
  const next: RecentEntry = { ...entry, opened: Date.now() };
  const kept: RecentEntry[] = [];
  for (const old of await getRecent()) if (!(await same(old, next))) kept.push(old);
  await setRecent([next, ...kept].slice(0, LIMIT));
}

export async function removeRecent(entry: RecentEntry): Promise<void> {
  const kept: RecentEntry[] = [];
  for (const old of await getRecent()) if (!(await same(old, entry))) kept.push(old);
  await setRecent(kept);
}

const DRAFT_HANDLE = "draft-handle";

/** The file behind the unsaved draft (localStorage cannot hold file handles), or null. */
export async function getDraftHandle(): Promise<FileSystemFileHandle | null> {
  try {
    const stored = (await run("readonly", (s) => s.get(DRAFT_HANDLE))) as FileSystemFileHandle;
    return stored ? reviveHandle(stored) : null;
  } catch {
    return null;
  }
}

export async function setDraftHandle(handle: FileSystemFileHandle | null): Promise<void> {
  try {
    if (handle) await run("readwrite", (s) => s.put(handle, DRAFT_HANDLE));
    else await run("readwrite", (s) => s.delete(DRAFT_HANDLE));
  } catch {
    /* storage unavailable: the draft just comes back detached */
  }
}
