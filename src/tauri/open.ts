/**
 * Files that reach the desktop app from outside: opened from the system (double-click, "Open
 * With", the command line, a second launch) and dropped on the window on macOS and Linux. On
 * Windows, drops stay HTML5 drops (see `src-tauri/src/lib.rs`).
 */
import { isImageName } from "./fsAccess.ts";

export interface Sorted {
  /** The first folder, to open as the workspace. */
  folder?: FileSystemDirectoryHandle;
  /** The first file that is not an image, to open as the document. */
  file?: FileSystemFileHandle;
  /** Image files, to insert into the document when dropped. */
  images: FileSystemFileHandle[];
}

/** Sort what was opened or dropped (missing paths are null) into what the app does with it. */
export function sortOpened(
  handles: (FileSystemFileHandle | FileSystemDirectoryHandle | null)[],
): Sorted {
  const sorted: Sorted = { images: [] };
  for (const handle of handles) {
    if (!handle) continue;
    if (handle.kind === "directory") sorted.folder ??= handle;
    else if (isImageName(handle.name)) sorted.images.push(handle);
    else sorted.file ??= handle;
  }
  return sorted;
}

/**
 * Call `open` with the paths the system asks the app to open: those it started with, and
 * those that arrive later. The shell queues them until the page takes them, so none is lost
 * before this listener exists.
 */
export async function onOpenedPaths(open: (paths: string[]) => void): Promise<void> {
  const [{ listen }, { invoke }] = await Promise.all([
    import("@tauri-apps/api/event"),
    import("@tauri-apps/api/core"),
  ]);
  const take = async () => {
    const paths = await invoke<string[]>("take_opened_files");
    if (paths.length) open(paths);
  };
  await listen("files-opened", () => void take().catch(console.error));
  await take();
}

export interface DropHandlers {
  enter(): void;
  leave(): void;
  /** `x` and `y` are in CSS pixels, like a mouse event's `clientX` and `clientY`. */
  drop(paths: string[], x: number, y: number): void;
}

/** Follow files dragged onto the window from outside (macOS and Linux; nothing on Windows). */
export async function onDesktopDrop(handlers: DropHandlers): Promise<void> {
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  await getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === "enter") handlers.enter();
    else if (payload.type === "leave") handlers.leave();
    else if (payload.type === "drop") {
      const at = payload.position.toLogical(window.devicePixelRatio);
      handlers.drop(payload.paths, at.x, at.y);
    }
  });
}
