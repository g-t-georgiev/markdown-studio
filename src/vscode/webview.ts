/**
 * The app inside VS Code's webview. For now: the live preview of the document the extension
 * sends. The full app (editor, side panel, analyzer) replaces this in the next step.
 */
import "github-markdown-css/github-markdown.css";
import "../style.css";
import "./webview.css";
import { Preview } from "../preview/preview.ts";
import type { ToExtension, ToWebview } from "./protocol.ts";

interface VsCodeApi {
  postMessage(message: ToExtension): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
const preview = new Preview({
  root: document.querySelector<HTMLElement>(".markdown-body")!,
  onToggleTask: () => {},
  onJumpToSource: () => {},
});

let version = -1;
window.addEventListener("message", (event: MessageEvent<ToWebview>) => {
  const message = event.data;
  if (message.type !== "document" || message.version < version) return;
  version = message.version;
  preview.render(message.text);
});

vscode.postMessage({ type: "ready" });
