import * as vscode from "vscode";
import { lineColumn, toLf, type ToExtension, type ToWebview } from "../../src/vscode/protocol.ts";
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
 * Markdown Studio as an editor for Markdown files. The VS Code document is the source of
 * truth: the webview edits it through `WorkspaceEdit`s, and undo, save and the unsaved marker
 * are VS Code's. See `src/vscode/sync.ts` for the webview's side.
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

    const post = (message: ToWebview) => void webview.postMessage(message);
    // The webview works in `\n` text; the file keeps its own line endings.
    const text = () => toLf(document.getText());
    const sendDocument = (extra: { applied?: number; resync?: boolean } = {}) =>
      post({
        type: "document",
        text: text(),
        version: document.version,
        name: document.uri.path.slice(document.uri.path.lastIndexOf("/") + 1),
        ...extra,
      });

    // Changes this panel makes itself are answered with ack, not echoed back as a document.
    let applying = 0;
    let queue = Promise.resolve();
    const applyEdit = async (edit: Extract<ToExtension, { type: "edit" }>) => {
      if (edit.version !== document.version) {
        post({ type: "reject", id: edit.id }); // VS Code changed first; that change was sent
        return;
      }
      const before = text();
      const expected = before.slice(0, edit.from) + edit.insert + before.slice(edit.to);
      const at = (offset: number) => {
        const { line, character } = lineColumn(before, offset);
        return new vscode.Position(line, character);
      };
      const eol = document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
      const change = new vscode.WorkspaceEdit();
      change.replace(
        document.uri,
        new vscode.Range(at(edit.from), at(edit.to)),
        edit.insert.replace(/\n/g, eol),
      );
      applying++;
      let ok = false;
      try {
        ok = await vscode.workspace.applyEdit(change);
      } finally {
        applying--;
      }
      if (!ok) {
        void vscode.window.showWarningMessage(
          `Markdown Studio could not edit ${document.fileName}.`,
        );
        sendDocument({ resync: true }); // back to what the file really says
      } else if (text() === expected) {
        post({ type: "ack", id: edit.id, version: document.version });
      } else {
        sendDocument({ applied: edit.id }); // applied, and something else changed too
      }
    };

    const subscriptions = [
      webview.onDidReceiveMessage((message: ToExtension) => {
        switch (message.type) {
          case "ready":
            sendDocument();
            break;
          case "edit":
            queue = queue
              .then(() => applyEdit(message))
              .catch(() => sendDocument({ resync: true }));
            break;
          case "undo":
          case "redo":
            void vscode.commands.executeCommand(message.type);
            break;
        }
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document.uri.toString() !== document.uri.toString()) return;
        if (applying > 0 || event.contentChanges.length === 0) return;
        sendDocument();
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
