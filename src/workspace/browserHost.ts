import {
  checkedPath,
  MAX_FILES,
  SKIPPED_FOLDER,
  WorkspaceError,
  type FileStat,
  type WorkspaceHost,
  type WorkspaceListing,
} from "./host.ts";
import { comparePaths } from "./paths.ts";

/** The parts of the File System Access API that TypeScript's DOM library leaves out. */
type PermissionMode = { mode: "read" | "readwrite" };
export interface PermissionHandle extends FileSystemHandle {
  queryPermission?(opts: PermissionMode): Promise<PermissionState>;
  requestPermission?(opts: PermissionMode): Promise<PermissionState>;
}
type PickerWindow = Window & {
  showDirectoryPicker?: (opts?: object) => Promise<FileSystemDirectoryHandle>;
};

const w = window as PickerWindow;
/** Chrome and Edge can open folders; Firefox and Safari cannot. */
export const hasFolderAccess = typeof w.showDirectoryPicker === "function";

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

/** Ask the user for a folder. null if they cancelled. */
export async function pickFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (!w.showDirectoryPicker) return null;
  try {
    return await w.showDirectoryPicker({ id: "markdown-studio", mode: "readwrite" });
  } catch (err) {
    if (isAbort(err)) return null;
    throw err;
  }
}

/**
 * Whether the app may read and write `handle`. With `request`, asks the user (this needs a
 * click or key press); without it, only checks.
 */
export async function hasPermission(
  handle: FileSystemHandle,
  request: boolean,
  mode: PermissionMode["mode"] = "readwrite",
): Promise<boolean> {
  const h = handle as PermissionHandle;
  const opts: PermissionMode = { mode };
  if (!h.queryPermission) return true;
  if ((await h.queryPermission(opts)) === "granted") return true;
  if (!request || !h.requestPermission) return false;
  return (await h.requestPermission(opts)) === "granted";
}

function notFound(path: string): WorkspaceError {
  return new WorkspaceError("not-found", `${path} does not exist`);
}

export class BrowserHost implements WorkspaceHost {
  readonly root: FileSystemDirectoryHandle;
  readonly name: string;

  constructor(root: FileSystemDirectoryHandle) {
    this.root = root;
    this.name = root.name;
  }

  private async folder(parts: string[], create: boolean): Promise<FileSystemDirectoryHandle> {
    let dir = this.root;
    for (const part of parts) {
      try {
        dir = await dir.getDirectoryHandle(part, { create });
      } catch (err) {
        if (err instanceof DOMException && err.name === "NotFoundError")
          throw notFound(parts.join("/"));
        throw err;
      }
    }
    return dir;
  }

  private async file(path: string, create = false): Promise<FileSystemFileHandle> {
    const parts = checkedPath(path).split("/");
    const name = parts.pop()!;
    const dir = await this.folder(parts, create);
    try {
      return await dir.getFileHandle(name, { create });
    } catch (err) {
      if (
        err instanceof DOMException &&
        (err.name === "NotFoundError" || err.name === "TypeMismatchError")
      )
        throw notFound(path);
      throw err;
    }
  }

  async list(): Promise<WorkspaceListing> {
    const files: string[] = [];
    const folders: string[] = [];
    const queue: [string, FileSystemDirectoryHandle][] = [["", this.root]];
    let truncated = false;
    while (queue.length && !truncated) {
      const [prefix, dir] = queue.shift()!;
      for await (const entry of dir.values()) {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.kind === "directory") {
          if (SKIPPED_FOLDER.test(entry.name)) continue;
          folders.push(path);
          queue.push([path, entry as FileSystemDirectoryHandle]);
        } else if (files.push(path) >= MAX_FILES) {
          truncated = true;
          break;
        }
      }
    }
    return { files: files.sort(comparePaths), folders: folders.sort(comparePaths), truncated };
  }

  async read(path: string): Promise<string> {
    return (await (await this.file(path)).getFile()).text();
  }

  async readBlob(path: string): Promise<Blob> {
    return (await this.file(path)).getFile();
  }

  async write(path: string, content: string | Blob): Promise<void> {
    const handle = await this.file(path, true);
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
  }

  async stat(path: string): Promise<FileStat | null> {
    try {
      const file = await (await this.file(path)).getFile();
      return { modified: file.lastModified, size: file.size };
    } catch (err) {
      if (err instanceof WorkspaceError && err.code === "not-found") return null;
      throw err;
    }
  }

  async remove(path: string, options?: { onlyIfEmpty?: boolean }): Promise<void> {
    const parts = checkedPath(path).split("/");
    const name = parts.pop()!;
    const dir = await this.folder(parts, false);
    await dir.removeEntry(name, { recursive: !options?.onlyIfEmpty });
  }

  async createFolder(path: string): Promise<void> {
    await this.folder(checkedPath(path).split("/"), true);
  }

  /** The workspace path of a file picked in a dialog, or null if it is outside the folder. */
  async pathOf(handle: FileSystemHandle): Promise<string | null> {
    const parts = await this.root.resolve(handle);
    return parts?.length ? parts.join("/") : null;
  }

  /** The file's handle, e.g. to remember it in the recent list. */
  async handle(path: string): Promise<FileSystemFileHandle> {
    return this.file(path);
  }
}
