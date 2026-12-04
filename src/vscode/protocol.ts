/**
 * Messages between the VS Code extension (Node) and the app in its webview. Both sides import
 * these types; keep this file free of DOM and Node APIs.
 */

/** Extension → webview. */
export type ToWebview = {
  type: "document";
  /** The document's full text. */
  text: string;
  /** VS Code's version number of the document, which grows with every change. */
  version: number;
};

/** Webview → extension. */
export type ToExtension = { type: "ready" };
