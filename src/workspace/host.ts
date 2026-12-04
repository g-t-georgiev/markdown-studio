import { comparePaths, dirname, normalize } from "./paths.ts";

export interface FileStat {
  /** Last modification time, in milliseconds. */
  modified: number;
  size: number;
}

export interface WorkspaceListing {
  /** Every file, as workspace paths, sorted folder by folder. */
  files: string[];
  /** Every folder (including empty ones), sorted the same way. */
  folders: string[];
  /** The scan stopped at the file limit. */
  truncated: boolean;
}

/**
 * What the app needs from an opened folder. The browser implements it with the File System
 * Access API; the VS Code extension and the desktop shell implement it too. Paths are
 * workspace paths (see `paths.ts`).
 */
export interface WorkspaceHost {
  /** The folder's name, shown above the tree. */
  readonly name: string;
  list(): Promise<WorkspaceListing>;
  read(path: string): Promise<string>;
  readBlob(path: string): Promise<Blob>;
  /** Create or replace a file; missing parent folders are created. */
  write(path: string, content: string | Blob): Promise<void>;
  /** null if the file does not exist. */
  stat(path: string): Promise<FileStat | null>;
  /**
   * Delete a file or a folder with its contents. With `onlyIfEmpty`, a folder that still holds
   * anything is left alone (and the call rejects).
   */
  remove(path: string, options?: { onlyIfEmpty?: boolean }): Promise<void>;
  createFolder(path: string): Promise<void>;
}

/** Folders that are never listed: tooling, dependencies and hidden folders. */
export const SKIPPED_FOLDER = /^(?:\..*|node_modules|__pycache__)$/;
/** The scan stops here, so a huge folder (a home directory) cannot stall the app. */
export const MAX_FILES = 5000;

/** A folder entry, as `listFolder` needs it. */
export interface FolderEntry {
  name: string;
  folder: boolean;
}

/**
 * Walk a folder breadth-first with `readDir` (entries of a workspace path, "" for the root),
 * skipping `SKIPPED_FOLDER`s and stopping at `MAX_FILES`. Shared by the hosts.
 */
export async function listFolder(
  readDir: (path: string) => Promise<FolderEntry[]>,
): Promise<WorkspaceListing> {
  const files: string[] = [];
  const folders: string[] = [];
  const queue = [""];
  let truncated = false;
  while (queue.length && !truncated) {
    const prefix = queue.shift()!;
    for (const entry of await readDir(prefix)) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.folder) {
        if (SKIPPED_FOLDER.test(entry.name)) continue;
        folders.push(path);
        queue.push(path);
      } else if (files.push(path) >= MAX_FILES) {
        truncated = true;
        break;
      }
    }
  }
  return { files: files.sort(comparePaths), folders: folders.sort(comparePaths), truncated };
}

export class WorkspaceError extends Error {
  readonly code: "not-found" | "exists" | "outside" | "not-empty";
  constructor(code: WorkspaceError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export function checkedPath(path: string): string {
  const clean = normalize(path);
  if (!clean) throw new WorkspaceError("outside", `"${path}" is outside the folder`);
  return clean;
}

/** An in-memory workspace, for tests and for hosts that have no file system. */
export class MemoryHost implements WorkspaceHost {
  readonly name: string;
  private readonly files = new Map<string, { content: string | Blob; modified: number }>();
  private readonly folders = new Set<string>();
  private clock = 1;

  constructor(name: string, files: Record<string, string> = {}) {
    this.name = name;
    for (const [path, content] of Object.entries(files)) this.put(path, content);
  }

  private put(path: string, content: string | Blob): void {
    const clean = checkedPath(path);
    this.files.set(clean, { content, modified: this.clock++ });
    for (let dir = dirname(clean); dir; dir = dirname(dir)) this.folders.add(dir);
  }

  async list(): Promise<WorkspaceListing> {
    return {
      files: [...this.files.keys()].sort(comparePaths),
      folders: [...this.folders].sort(comparePaths),
      truncated: false,
    };
  }

  private get(path: string) {
    const entry = this.files.get(checkedPath(path));
    if (!entry) throw new WorkspaceError("not-found", `${path} does not exist`);
    return entry;
  }

  async read(path: string): Promise<string> {
    const { content } = this.get(path);
    return typeof content === "string" ? content : content.text();
  }

  async readBlob(path: string): Promise<Blob> {
    const { content } = this.get(path);
    return typeof content === "string" ? new Blob([content]) : content;
  }

  async write(path: string, content: string | Blob): Promise<void> {
    this.put(path, content);
  }

  async stat(path: string): Promise<FileStat | null> {
    const entry = this.files.get(checkedPath(path));
    if (!entry) return null;
    const { content, modified } = entry;
    return { modified, size: typeof content === "string" ? content.length : content.size };
  }

  async remove(path: string, options?: { onlyIfEmpty?: boolean }): Promise<void> {
    const clean = checkedPath(path);
    const inside = (key: string) => key.startsWith(`${clean}/`);
    if (
      options?.onlyIfEmpty &&
      ([...this.files.keys()].some(inside) || [...this.folders].some(inside))
    )
      throw new WorkspaceError("not-empty", `${clean} is not empty`);
    this.files.delete(clean);
    this.folders.delete(clean);
    for (const key of this.files.keys()) if (key.startsWith(`${clean}/`)) this.files.delete(key);
    for (const key of this.folders) if (key.startsWith(`${clean}/`)) this.folders.delete(key);
  }

  async createFolder(path: string): Promise<void> {
    const clean = checkedPath(path);
    for (let dir = clean; dir; dir = dirname(dir)) this.folders.add(dir);
  }
}
