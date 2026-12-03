/**
 * Single-file access: File System Access API (Chromium/Edge) with an <input type=file> /
 * download fallback. Folders go through `WorkspaceHost` (src/workspace/).
 */

export interface OpenedFile {
  name: string;
  content: string;
  handle: FileSystemFileHandle | null;
  /** Workspace path, when the file belongs to the open folder. */
  path?: string;
  /** Modification time when read or last saved, to notice changes made elsewhere. */
  modified?: number;
}

const PICKER_TYPES = [
  {
    description: "Markdown",
    accept: { "text/markdown": [".md", ".markdown", ".mdx", ".mdown", ".mkd", ".txt"] },
  },
];

type PickerWindow = Window & {
  showOpenFilePicker?: (opts?: object) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (opts?: object) => Promise<FileSystemFileHandle>;
};

const w = window as PickerWindow;
export const hasNativeFileAccess = typeof w.showOpenFilePicker === "function";

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export async function openFile(startIn?: FileSystemHandle): Promise<OpenedFile | null> {
  if (w.showOpenFilePicker) {
    try {
      const [handle] = await w.showOpenFilePicker({
        types: PICKER_TYPES,
        multiple: false,
        ...(startIn ? { startIn } : {}),
      });
      const file = await handle.getFile();
      return { name: file.name, content: await file.text(), handle, modified: file.lastModified };
    } catch (err) {
      if (isAbort(err)) return null;
      throw err;
    }
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".md,.markdown,.mdx,.mdown,.mkd,.txt,text/markdown,text/plain";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      resolve(file ? { name: file.name, content: await file.text(), handle: null } : null);
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

export type Dropped = { file: OpenedFile } | { folder: FileSystemDirectoryHandle };

/**
 * Read a dropped file, or return a dropped folder's handle. Call it during the drop event:
 * the item is only readable until the event handler returns.
 */
export async function readDropped(item: DataTransferItem): Promise<Dropped | null> {
  const withHandle = item as DataTransferItem & {
    getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
  };
  // Both must be requested synchronously, before the first await.
  const pending = withHandle.getAsFileSystemHandle?.();
  const plain = item.getAsFile();
  const handle = pending ? await pending : null;
  if (handle?.kind === "directory") return { folder: handle as FileSystemDirectoryHandle };
  if (handle?.kind === "file") {
    const fileHandle = handle as FileSystemFileHandle;
    const file = await fileHandle.getFile();
    return {
      file: {
        name: file.name,
        content: await file.text(),
        handle: fileHandle,
        modified: file.lastModified,
      },
    };
  }
  return plain ? { file: { name: plain.name, content: await plain.text(), handle: null } } : null;
}

/** Write to an existing handle. Returns false if there is no handle (caller should Save As). */
export async function saveToHandle(
  handle: FileSystemFileHandle | null,
  content: string,
): Promise<boolean> {
  if (!handle) return false;
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
  return true;
}

export async function saveAs(
  suggestedName: string,
  content: string,
  startIn?: FileSystemHandle,
): Promise<OpenedFile | null> {
  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName,
        types: PICKER_TYPES,
        ...(startIn ? { startIn } : {}),
      });
      await saveToHandle(handle, content);
      return { name: handle.name, content, handle };
    } catch (err) {
      if (isAbort(err)) return null;
      throw err;
    }
  }
  const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: suggestedName });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { name: suggestedName, content, handle: null };
}

/**
 * Save an exported file (HTML…): the save dialog, or a download where the browser has none.
 * Returns false if the user cancelled.
 */
export async function saveExport(
  suggestedName: string,
  content: string,
  type: { description: string; mime: string; extension: string },
  startIn?: FileSystemHandle,
): Promise<boolean> {
  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName,
        types: [{ description: type.description, accept: { [type.mime]: [type.extension] } }],
        ...(startIn ? { startIn } : {}),
      });
      await saveToHandle(handle, content);
      return true;
    } catch (err) {
      if (isAbort(err)) return false;
      throw err;
    }
  }
  const url = URL.createObjectURL(new Blob([content], { type: `${type.mime};charset=utf-8` }));
  const a = Object.assign(document.createElement("a"), { href: url, download: suggestedName });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/**
 * Save an image beside the document: the save dialog opens in the document's folder.
 * Returns the chosen file name, null if the user cancelled, or undefined when the browser
 * cannot save files or the document has never been saved (so there is no folder).
 */
export async function saveImageNextTo(
  documentHandle: FileSystemFileHandle | null,
  image: Blob,
  suggestedName: string,
): Promise<string | null | undefined> {
  if (!w.showSaveFilePicker || !documentHandle) return undefined;
  const extension = suggestedName.slice(suggestedName.lastIndexOf("."));
  try {
    const handle = await w.showSaveFilePicker({
      suggestedName,
      startIn: documentHandle,
      types: [{ description: "Image", accept: { [image.type || "image/png"]: [extension] } }],
    });
    const writable = await handle.createWritable();
    await writable.write(image);
    await writable.close();
    return handle.name;
  } catch (err) {
    if (isAbort(err)) return null;
    throw err;
  }
}
