/**
 * File access abstraction. Today: File System Access API (Chromium/Edge)
 * with an <input type=file> / download fallback. A Tauri implementation can
 * slot in behind the same interface later.
 */

export interface OpenedFile {
  name: string;
  content: string;
  handle: FileSystemFileHandle | null;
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

export async function openFile(): Promise<OpenedFile | null> {
  if (w.showOpenFilePicker) {
    try {
      const [handle] = await w.showOpenFilePicker({ types: PICKER_TYPES, multiple: false });
      const file = await handle.getFile();
      return { name: file.name, content: await file.text(), handle };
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

export async function readDroppedFile(item: DataTransferItem): Promise<OpenedFile | null> {
  const withHandle = item as DataTransferItem & {
    getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
  };
  if (withHandle.getAsFileSystemHandle) {
    const handle = await withHandle.getAsFileSystemHandle();
    if (handle?.kind === "file") {
      const fileHandle = handle as FileSystemFileHandle;
      const file = await fileHandle.getFile();
      return { name: file.name, content: await file.text(), handle: fileHandle };
    }
  }
  const file = item.getAsFile();
  return file ? { name: file.name, content: await file.text(), handle: null } : null;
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

export async function saveAs(suggestedName: string, content: string): Promise<OpenedFile | null> {
  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({ suggestedName, types: PICKER_TYPES });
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
