import * as vscode from "vscode";
import type { ToExtension, ToWebview } from "../../src/vscode/protocol.ts";
import { makeNonce, webviewHtml } from "./html.ts";

const VIEW_TYPE = "markdownStudio.editor";

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new MarkdownStudioEditor(context), {
      supportsMultipleEditorsPerDocument: true,
    }),
    vscode.commands.registerCommand("markdownStudio.open", (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (target) void vscode.commands.executeCommand("vscode.openWith", target, VIEW_TYPE);
    }),
  );
}

export function deactivate(): void {}

/**
 * Markdown Studio as an editor for Markdown files. The VS Code document stays the source of
 * truth; the webview runs the full app on it, read-only until edits are sent back.
 */
class MarkdownStudioEditor implements vscode.CustomTextEditorProvider {
  private readonly context: vscode.ExtensionContext;
  private template: Promise<string> | null = null;

  constructor(context: vscode.ExtensionContext) {
    this.context = context;
  }

  async resolveCustomTextEditor(
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel,
  ): Promise<void> {
    const root = vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview");
    const webview = panel.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [root, ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri)],
    };
    webview.html = webviewHtml(await this.readTemplate(root), {
      base: webview.asWebviewUri(root).toString(),
      cspSource: webview.cspSource,
      nonce: makeNonce(),
    });

    const send = () => {
      const message: ToWebview = {
        type: "document",
        text: document.getText(),
        version: document.version,
        name: document.uri.path.slice(document.uri.path.lastIndexOf("/") + 1),
      };
      void webview.postMessage(message);
    };
    const subscriptions = [
      webview.onDidReceiveMessage((message: ToExtension) => {
        if (message.type === "ready") send();
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document.uri.toString() === document.uri.toString()) send();
      }),
    ];
    panel.onDidDispose(() => subscriptions.forEach((s) => s.dispose()));
  }

  private readTemplate(root: vscode.Uri): Promise<string> {
    this.template ??= Promise.resolve(
      vscode.workspace.fs.readFile(vscode.Uri.joinPath(root, "index.html")),
    ).then((bytes) => new TextDecoder().decode(bytes));
    return this.template;
  }
}
