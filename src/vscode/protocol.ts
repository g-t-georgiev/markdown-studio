/**
 * Messages between the VS Code extension (Node) and the app in its webview. Both sides import
 * these types; keep this file free of DOM and Node APIs. Text crosses with `\n` line endings
 * (CodeMirror counts a line break as one character whatever the file uses), and offsets are
 * UTF-16 offsets into that text; the extension converts to and from the file's own endings.
 */

import type { PlatformId } from "../compat/rules.ts";
import type { Problem } from "./problems.ts";

/** Markdown Studio's settings in VS Code (`markdownStudio.*`). */
export interface Settings {
  /** Platforms whose compatibility problems are reported. */
  targets: PlatformId[];
  /** The mode a new tab opens in. */
  defaultMode: "preview" | "edit" | "split";
  /** Report compatibility and link problems in the Problems panel. */
  problems: boolean;
}

export type ExportCommand = "exportHtml" | "copyHtml" | "print";

/** A file operation on the workspace folder (see `WorkspaceHost`); paths are workspace paths. */
export type FsRequest =
  | { op: "list" }
  | { op: "read"; path: string }
  | { op: "readBlob"; path: string }
  | { op: "write"; path: string; content: string | Uint8Array }
  | { op: "stat"; path: string }
  | { op: "remove"; path: string; onlyIfEmpty?: boolean }
  | { op: "createFolder"; path: string };

export type FsErrorCode = "not-found" | "exists" | "outside" | "not-empty";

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
      /**
       * The folder the app can reach through `fs` requests: the workspace folder that holds the
       * document, or else the document's own folder. Absent for an unsaved (untitled) document.
       */
      folder?: { name: string; path: string };
      /** The id of the webview's edit this text already includes, if any. */
      applied?: number;
      /** VS Code refused an edit (e.g. a read-only file): replace the text, drop local edits. */
      resync?: boolean;
    }
  /** The webview's edit `id` was applied exactly; the document is now at `version`. */
  | { type: "ack"; id: number; version: number }
  /** The webview's edit `id` was not applied: the document changed first (a `document` came before). */
  | { type: "reject"; id: number }
  /** The answer to `fs` request `id`. */
  | { type: "fs"; id: number; ok: true; value: unknown }
  | { type: "fs"; id: number; ok: false; code?: FsErrorCode; message: string }
  | ({ type: "settings" } & Settings)
  /** A command from VS Code's command palette or editor title menu. */
  | { type: "command"; command: ExportCommand }
  /** Files in the folder changed on disk. */
  | { type: "files-changed" }
  /** Show a heading (by id or text) or a line: the document was opened from a link. */
  | { type: "reveal"; anchor?: string; line?: number };

/** Webview → extension. */
export type ToExtension =
  | { type: "ready" }
  /** Replace [from, to) with `insert` in the document at `version`. */
  | { type: "edit"; id: number; version: number; from: number; to: number; insert: string }
  /** VS Code's undo and redo, so both editors share one history. */
  | { type: "undo" }
  | { type: "redo" }
  | { type: "fs"; id: number; request: FsRequest }
  /** The document's problems, found in its text at `version`. */
  | { type: "problems"; version: number; problems: Problem[] }
  /**
   * An export of the preview: `save` asks where to save it, `print` opens it in the browser
   * (a webview cannot print), `copy` puts the HTML source on the clipboard.
   */
  | { type: "export"; action: "save" | "print" | "copy"; name: string; html: string }
  /** Targets changed in the compatibility panel: store them in the settings. */
  | { type: "targets"; targets: PlatformId[] }
  /** Open a file of the folder in VS Code; for Markdown, at a heading or line (from 1). */
  | { type: "open"; path: string; anchor?: string; line?: number };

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
