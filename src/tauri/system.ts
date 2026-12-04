/**
 * What the desktop app hands to the system: links and files to open in their own apps, pages
 * to print in the browser, rich text for the clipboard. Desktop app only; the plugins load
 * lazily.
 */
import { withAutoPrint } from "../export/autoPrint.ts";
import { joinPath } from "./fsAccess.ts";

/** macOS: its webview (WKWebView) cannot print from the page. */
export const onMac = /Macintosh|Mac OS X/.test(navigator.userAgent);

/** Open a web or mail link in the default browser or mail app. */
export async function openExternal(url: string): Promise<void> {
  await (await import("@tauri-apps/plugin-opener")).openUrl(url);
}

/**
 * The absolute path of `path` (workspace-relative, with `/`) in the folder whose handle is
 * `root`, or null if `root` is not a desktop folder.
 */
export function absolutePath(root: unknown, path: string): string | null {
  const base = (root as { path?: unknown } | null)?.path;
  return typeof base === "string" ? path.split("/").reduce(joinPath, base) : null;
}

/** Open a file in the app the system uses for it (an image viewer, a PDF reader…). */
export async function openWithSystem(path: string): Promise<void> {
  await (await import("@tauri-apps/plugin-opener")).openPath(path);
}

/** Print an exported page from the default browser, which also offers "Save as PDF". */
export async function printInBrowser(html: string): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("print_in_browser", { html: withAutoPrint(html) });
}

/** Put `html` on the clipboard as rich text, with `text` for apps that take only plain text. */
export async function copyRichText(html: string, text: string): Promise<void> {
  await (await import("@tauri-apps/plugin-clipboard-manager")).writeHtml(html, text);
}
