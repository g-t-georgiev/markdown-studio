/**
 * Where the app runs: a browser (the web app or the installed PWA), a VS Code webview, or the
 * desktop app (Tauri).
 *
 * In VS Code the document belongs to VS Code: it arrives from the extension, and saving,
 * undo, recent files and folders are VS Code's. The app leaves out what the browser needs
 * for those (file menu, drafts, the File System Access API, the service worker) and leaves
 * VS Code's keyboard shortcuts alone.
 */
import { isTauri } from "@tauri-apps/api/core";
import type { ToExtension } from "./vscode/protocol.ts";

export interface VsCodeApi {
  postMessage(message: ToExtension): void;
  getState(): unknown;
  setState(state: unknown): void;
}

const acquire = (globalThis as { acquireVsCodeApi?: () => VsCodeApi }).acquireVsCodeApi;

/** VS Code's webview API (it may be acquired only once, so this module does it), or null. */
export const vscode: VsCodeApi | null = typeof acquire === "function" ? acquire() : null;

/** True inside a VS Code webview. */
export const inVsCode = vscode !== null;

/** True in the desktop app, whose files, updates and windows are its own (no service worker). */
export const inTauri = isTauri();
