/**
 * The File System Access API for the desktop app, over Tauri's dialogs and file system.
 *
 * The app reads, saves, remembers and watches files through `FileSystemHandle`s (single files
 * in `files/fileService.ts`, folders in `workspace/browserHost.ts`, the recent list and the
 * draft in `workspace/recent.ts`). WebKit (macOS, Linux) has no such API and WebView2's would
 * ask for permission, so the desktop app gets its own: the pickers are the native dialogs, and
 * a handle is an absolute path whose methods call the file system. Everything that works on
 * handles then works unchanged.
 *
 * Handles keep only data (`kind`, `name`, `path`) on themselves, so IndexedDB can store them;
 * `reviveHandle` turns a stored one back into a working handle.
 */

/** What the handles need from the file system (Tauri's in the app, memory in tests). */
export interface NativeFs {
  readDir(path: string): Promise<{ name: string; isDirectory: boolean }[]>;
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  /** null if nothing is there. */
  stat(path: string): Promise<{ isDirectory: boolean; size: number; mtime: number } | null>;
  mkdir(path: string): Promise<void>;
  remove(path: string, recursive: boolean): Promise<void>;
}

export interface DialogFilter {
  name: string;
  extensions: string[];
}

/** The native dialogs; each returns an absolute path, or null if cancelled. */
export interface NativeDialogs {
  openFile(options: { defaultPath?: string; filters: DialogFilter[] }): Promise<string | null>;
  saveFile(options: { defaultPath?: string; filters: DialogFilter[] }): Promise<string | null>;
  openFolder(options: { defaultPath?: string }): Promise<string | null>;
}

let native: { fs: NativeFs; dialogs: NativeDialogs } | null = null;

function nativeFs(): NativeFs {
  if (!native) throw new Error("The desktop file system is not installed");
  return native.fs;
}

// ── Paths (absolute, in the system's own form: C:\notes\a.md or /home/me/a.md) ─────────

const separatorOf = (path: string) => (path.includes("\\") ? "\\" : "/");

/** Windows paths compare without case. */
const comparable = (path: string) =>
  /^[a-z]:[\\/]|^\\\\/i.test(path) ? path.toLowerCase().replace(/\//g, "\\") : path;

export function joinPath(folder: string, name: string): string {
  const sep = separatorOf(folder);
  return folder.endsWith(sep) ? folder + name : folder + sep + name;
}

export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  return trimmed.slice(Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")) + 1);
}

export function parentPath(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (cut < 0) return trimmed;
  // Keep the root's separator: "C:\" and "/".
  return cut === 0 || trimmed[cut - 1] === ":" ? trimmed.slice(0, cut + 1) : trimmed.slice(0, cut);
}

/** The names leading from `folder` to `path`, [] for the folder itself, null if outside. */
export function relativeParts(folder: string, path: string): string[] | null {
  const root = comparable(folder).replace(/[\\/]+$/, "");
  const target = comparable(path).replace(/[\\/]+$/, "");
  if (target === root) return [];
  const sep = separatorOf(root || target);
  if (!target.startsWith(root + sep)) return null;
  // Names in the original case.
  return path
    .replace(/[\\/]+$/, "")
    .slice(root.length + 1)
    .split(/[\\/]/);
}

// ── Handles ──────────────────────────────────────────────────────────────────────────────

const domError = (name: string, message: string) => new DOMException(message, name);

const MIME: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  html: "text/html",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  ico: "image/x-icon",
};

function mimeOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return (dot >= 0 && MIME[name.slice(dot + 1).toLowerCase()]) || "";
}

async function toBytes(data: unknown): Promise<Uint8Array> {
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data))
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
  // The { type: "write", data } form.
  if (data && typeof data === "object" && "data" in data)
    return toBytes((data as { data: unknown }).data);
  throw new TypeError("Unsupported data to write");
}

abstract class TauriHandle {
  readonly kind: "file" | "directory";
  readonly name: string;
  /** Absolute path; also what makes a stored handle revivable. */
  readonly path: string;

  constructor(kind: "file" | "directory", path: string) {
    this.kind = kind;
    this.path = path;
    this.name = baseName(path);
  }

  async isSameEntry(other: { kind?: string; path?: unknown }): Promise<boolean> {
    return (
      other.kind === this.kind &&
      typeof other.path === "string" &&
      comparable(other.path) === comparable(this.path)
    );
  }

  // Access was given when the file or folder was picked (and is kept across restarts).
  async queryPermission(): Promise<PermissionState> {
    return "granted";
  }

  async requestPermission(): Promise<PermissionState> {
    return "granted";
  }
}

export class TauriFileHandle extends TauriHandle {
  declare readonly kind: "file";

  constructor(path: string) {
    super("file", path);
  }

  async getFile(): Promise<File> {
    const fs = nativeFs();
    const info = await fs.stat(this.path);
    if (!info || info.isDirectory) throw domError("NotFoundError", `${this.path} does not exist`);
    const bytes = await fs.readFile(this.path);
    return new File([bytes as BlobPart], this.name, {
      type: mimeOf(this.name),
      lastModified: info.mtime,
    });
  }

  /** Collects what is written and saves it on close, as the browser's version does. */
  async createWritable() {
    const chunks: Uint8Array[] = [];
    const path = this.path;
    return {
      async write(data: unknown) {
        chunks.push(await toBytes(data));
      },
      async close() {
        const size = chunks.reduce((n, c) => n + c.length, 0);
        const all = new Uint8Array(size);
        let at = 0;
        for (const chunk of chunks) {
          all.set(chunk, at);
          at += chunk.length;
        }
        await nativeFs().writeFile(path, all);
      },
      async abort() {
        chunks.length = 0;
      },
    };
  }
}

export class TauriDirectoryHandle extends TauriHandle {
  declare readonly kind: "directory";

  constructor(path: string) {
    super("directory", path);
  }

  async *entries(): AsyncGenerator<[string, TauriFileHandle | TauriDirectoryHandle]> {
    for (const entry of await nativeFs().readDir(this.path)) {
      const path = joinPath(this.path, entry.name);
      yield [
        entry.name,
        entry.isDirectory ? new TauriDirectoryHandle(path) : new TauriFileHandle(path),
      ];
    }
  }

  async *values(): AsyncGenerator<TauriFileHandle | TauriDirectoryHandle> {
    for await (const [, handle] of this.entries()) yield handle;
  }

  async *keys(): AsyncGenerator<string> {
    for await (const [name] of this.entries()) yield name;
  }

  [Symbol.asyncIterator]() {
    return this.entries();
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<TauriFileHandle> {
    const fs = nativeFs();
    const path = joinPath(this.path, name);
    const info = await fs.stat(path);
    if (info?.isDirectory) throw domError("TypeMismatchError", `${path} is a folder`);
    if (!info) {
      if (!options?.create) throw domError("NotFoundError", `${path} does not exist`);
      await fs.writeFile(path, new Uint8Array());
    }
    return new TauriFileHandle(path);
  }

  async getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<TauriDirectoryHandle> {
    const fs = nativeFs();
    const path = joinPath(this.path, name);
    const info = await fs.stat(path);
    if (info && !info.isDirectory) throw domError("TypeMismatchError", `${path} is a file`);
    if (!info) {
      if (!options?.create) throw domError("NotFoundError", `${path} does not exist`);
      await fs.mkdir(path);
    }
    return new TauriDirectoryHandle(path);
  }

  async removeEntry(name: string, options?: { recursive?: boolean }): Promise<void> {
    const fs = nativeFs();
    const path = joinPath(this.path, name);
    const info = await fs.stat(path);
    if (!info) throw domError("NotFoundError", `${path} does not exist`);
    if (info.isDirectory && !options?.recursive && (await fs.readDir(path)).length)
      throw domError("InvalidModificationError", `${path} is not empty`);
    await fs.remove(path, !!options?.recursive);
  }

  /** The names leading from this folder to `handle`, or null if it is not inside. */
  async resolve(handle: { path?: unknown }): Promise<string[] | null> {
    return typeof handle.path === "string" ? relativeParts(this.path, handle.path) : null;
  }
}

/** A handle stored in IndexedDB (a plain `{ kind, name, path }`) as a working one again. */
export function reviveHandle<T>(value: T): T {
  const stored = value as { kind?: unknown; path?: unknown } | null;
  if (!stored || stored instanceof TauriHandle || typeof stored.path !== "string") return value;
  if (stored.kind === "file") return new TauriFileHandle(stored.path) as T;
  if (stored.kind === "directory") return new TauriDirectoryHandle(stored.path) as T;
  return value;
}

// ── Pickers ──────────────────────────────────────────────────────────────────────────────

interface PickerOptions {
  suggestedName?: string;
  startIn?: { kind?: string; path?: unknown };
  types?: { description?: string; accept: Record<string, string[]> }[];
}

const abort = () => domError("AbortError", "The user cancelled");

/** The browser's `types` as dialog filters (extensions without dots). */
export function filtersOf(types: PickerOptions["types"]): DialogFilter[] {
  return (types ?? []).map((t) => ({
    name: t.description ?? "Files",
    extensions: Object.values(t.accept)
      .flat()
      .map((e) => e.replace(/^\./, "")),
  }));
}

/** The folder a dialog starts in: the folder itself, or the folder holding the file. */
function startFolder(startIn: PickerOptions["startIn"]): string | undefined {
  if (typeof startIn?.path !== "string") return undefined;
  return startIn.kind === "file" ? parentPath(startIn.path) : startIn.path;
}

async function showOpenFilePicker(options: PickerOptions = {}): Promise<TauriFileHandle[]> {
  const path = await native!.dialogs.openFile({
    defaultPath: startFolder(options.startIn),
    filters: filtersOf(options.types),
  });
  if (!path) throw abort();
  return [new TauriFileHandle(path)];
}

async function showSaveFilePicker(options: PickerOptions = {}): Promise<TauriFileHandle> {
  const folder = startFolder(options.startIn);
  const name = options.suggestedName;
  const path = await native!.dialogs.saveFile({
    defaultPath: folder && name ? joinPath(folder, name) : (name ?? folder),
    filters: filtersOf(options.types),
  });
  if (!path) throw abort();
  return new TauriFileHandle(path);
}

async function showDirectoryPicker(options: PickerOptions = {}): Promise<TauriDirectoryHandle> {
  const path = await native!.dialogs.openFolder({ defaultPath: startFolder(options.startIn) });
  if (!path) throw abort();
  return new TauriDirectoryHandle(path);
}

/**
 * A handle for the file or folder at `path` (opened from the system, dropped), or null. Typed
 * as the browser's handles, which the rest of the app takes.
 */
export async function handleAt(
  path: string,
): Promise<FileSystemFileHandle | FileSystemDirectoryHandle | null> {
  const info = await nativeFs().stat(path);
  if (!info) return null;
  const handle = info.isDirectory ? new TauriDirectoryHandle(path) : new TauriFileHandle(path);
  return handle as unknown as FileSystemFileHandle | FileSystemDirectoryHandle;
}

/** Whether the file named `name` is an image, by its extension. */
export function isImageName(name: string): boolean {
  return mimeOf(name).startsWith("image/");
}

/**
 * Give `target` (the window) the pickers, backed by `fs` and `dialogs`. Must run before the
 * modules that check for the API (`fileService.ts`, `browserHost.ts`) are evaluated.
 */
export function installFileSystemAccess(
  fs: NativeFs,
  dialogs: NativeDialogs,
  target: object = globalThis,
): void {
  native = { fs, dialogs };
  Object.assign(target, { showOpenFilePicker, showSaveFilePicker, showDirectoryPicker });
}
