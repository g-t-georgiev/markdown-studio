/**
 * Messages between the VS Code extension (Node) and the app in its webview. Both sides import
 * these types; keep this file free of DOM and Node APIs. Text crosses with `\n` line endings
 * (CodeMirror counts a line break as one character whatever the file uses), and offsets are
 * UTF-16 offsets into that text; the extension converts to and from the file's own endings.
 */

/** Extension → webview. */
export type ToWebview =
  | {
      /** VS Code's text: on open, after a change made elsewhere, or after an edit plus more. */
      type: "document";
      text: string;
      /** VS Code's version number of the document, which grows with every change. */
      version: number;
      /** The file name, for the outline and exports. */
      name: string;
      /** The id of the webview's edit this text already includes, if any. */
      applied?: number;
      /** VS Code refused an edit (e.g. a read-only file): replace the text, drop local edits. */
      resync?: boolean;
    }
  /** The webview's edit `id` was applied exactly; the document is now at `version`. */
  | { type: "ack"; id: number; version: number }
  /** The webview's edit `id` was not applied: the document changed first (a `document` came before). */
  | { type: "reject"; id: number };

/** Webview → extension. */
export type ToExtension =
  | { type: "ready" }
  /** Replace [from, to) with `insert` in the document at `version`. */
  | { type: "edit"; id: number; version: number; from: number; to: number; insert: string }
  /** VS Code's undo and redo, so both editors share one history. */
  | { type: "undo" }
  | { type: "redo" };

/** Text with `\n` line endings, as the webview sees it. */
export function toLf(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/** The line and column (both from 0) of `offset` in `\n` text. */
export function lineColumn(text: string, offset: number): { line: number; character: number } {
  let line = 0;
  let start = 0;
  for (let i = text.indexOf("\n"); i !== -1 && i < offset; i = text.indexOf("\n", i + 1)) {
    line++;
    start = i + 1;
  }
  return { line, character: offset - start };
}
