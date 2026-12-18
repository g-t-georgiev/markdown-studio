import * as vscode from "vscode";
import { lineColumn, toLf, type ToExtension, type ToWebview } from "../../src/vscode/protocol.ts";
import { handleExport } from "./export.ts";
import { answerFs, folderOf, uriOf, type Folder } from "./folder.ts";
import { makeNonce, webviewHtml } from "./html.ts";
import { Problems, readSettings, saveTargets } from "./problems.ts";
import { startUpdateChecks } from "./updates.ts";
import { offerLegacyUninstall } from "./legacy.ts";

const VIEW_TYPE = "markdownStudio.editor";

export function activate(context: vscode.ExtensionContext): void {
  // While the old extension is installed it owns the same commands and editor: registering them
  // again throws, so offer to remove it and start nothing else until the window reloads.
  if (offerLegacyUninstall()) return;
  startUpdateChecks(context);
  const problems = new Problems();
  const editor = new MarkdownStudioEditor(context, problems);
  context.subscriptions.push(
    problems.collection,
    vscode.languages.registerCodeActionsProvider({ language: "markdown" }, problems, {
      providedCodeActionKinds: Problems.kinds,
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("markdownStudio")) return;
      const settings = readSettings();
      if (!settings.problems) problems.clear();
      editor.broadcast({ type: "settings", ...settings });
    }),
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, editor, {
      supportsMultipleEditorsPerDocument: true,
    }),
    ...(["exportHtml", "copyHtml", "print"] as const).map((command) =>
      vscode.commands.registerCommand(`markdownStudio.${command}`, () => {
        if (!editor.sendToActive({ type: "command", command }))
          void vscode.window.showInformationMessage("Open a file in Markdown Studio first.");
      }),
    ),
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
  /** Open panels by document URI, to reveal a heading in one a link opened. */
  private readonly panels = new Map<string, Set<(message: ToWebview) => void>>();
  /** Where to go in a document a link is opening, until its panel is ready. */
  private readonly reveals = new Map<string, Extract<ToWebview, { type: "reveal" }>>();

  private readonly problems: Problems;

  constructor(context: vscode.ExtensionContext, problems: Problems) {
    this.context = context;
    this.problems = problems;
  }

  /** The Markdown Studio panel last focused, while it is open. */
  private active: ((message: ToWebview) => void) | null = null;

  /** Send a message to the active panel; false if there is none. */
  sendToActive(message: ToWebview): boolean {
    this.active?.(message);
    return this.active !== null;
  }

  /** Send a message to every open Markdown Studio panel. */
  broadcast(message: ToWebview): void {
    for (const posts of this.panels.values()) for (const post of posts) post(message);
  }

  async resolveCustomTextEditor(
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel,
  ): Promise<void> {
    const root = vscode.Uri.joinPath(this.context.extensionUri, "webview");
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
    const key = document.uri.toString();
    const posts = this.panels.get(key) ?? new Set();
    this.panels.set(key, posts.add(post));
    const folder = folderOf(document);
    // The webview works in `\n` text; the file keeps its own line endings.
    const text = () => toLf(document.getText());
    const sendDocument = (extra: { applied?: number; resync?: boolean } = {}) =>
      post({
        type: "document",
        text: text(),
        version: document.version,
        name: document.uri.path.slice(document.uri.path.lastIndexOf("/") + 1),
        folder: folder ? { name: folder.name, path: folder.path } : undefined,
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
          case "ready": {
            post({ type: "settings", ...readSettings() });
            sendDocument();
            const reveal = this.reveals.get(key);
            this.reveals.delete(key);
            if (reveal) post(reveal);
            break;
          }
          case "fs":
            void answerFs(folder, message.id, message.request).then(post);
            break;
          case "open":
            if (folder) void this.open(folder, message).catch(showError);
            break;
          case "problems":
            if (readSettings().problems)
              this.problems.report(document, message.version, message.problems);
            break;
          case "export":
            void handleExport(message, document, this.context.globalStorageUri).catch(showError);
            break;
          case "targets":
            void saveTargets(message.targets).catch(showError);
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
      ...(folder ? [watchFolder(folder, () => post({ type: "files-changed" }))] : []),
    ];
    if (panel.active) this.active = post;
    subscriptions.push(
      panel.onDidChangeViewState(() => {
        if (panel.active) this.active = post;
      }),
    );
    panel.onDidDispose(() => {
      if (this.active === post) this.active = null;
      subscriptions.forEach((s) => s.dispose());
      posts.delete(post);
      if (!posts.size) {
        this.panels.delete(key);
        this.problems.clear(document.uri); // only open documents are analysed
      }
    });
  }

  /**
   * Open a file of the folder the way VS Code opens it (in Markdown Studio when it is the
   * default editor for Markdown, else the text editor), at the heading or line.
   */
  private async open(folder: Folder, target: Extract<ToExtension, { type: "open" }>) {
    const uri = uriOf(folder, target.path);
    const key = uri.toString();
    const reveal: Extract<ToWebview, { type: "reveal" }> = {
      type: "reveal",
      anchor: target.anchor,
      line: target.line,
    };
    const going = target.anchor !== undefined || target.line !== undefined;
    if (going) this.reveals.set(key, reveal);
    const line = Math.max(0, (target.line ?? 1) - 1);
    await vscode.commands.executeCommand("vscode.open", uri, {
      selection: target.line ? new vscode.Range(line, 0, line, 0) : undefined,
    });
    // A Markdown Studio panel that was already open gets it now; a new one when it is ready.
    const posts = this.panels.get(key);
    if (going && posts?.size && this.reveals.get(key) === reveal) {
      this.reveals.delete(key);
      for (const post of posts) post(reveal);
    }
    // Opened in the text editor (or not at all): forget it.
    setTimeout(() => this.reveals.get(key) === reveal && this.reveals.delete(key), 10_000);
  }

  private readTemplate(root: vscode.Uri): Promise<string> {
    this.template ??= Promise.resolve(
      vscode.workspace.fs.readFile(vscode.Uri.joinPath(root, "index.html")),
    ).then((bytes) => new TextDecoder().decode(bytes));
    return this.template;
  }
}

function showError(err: unknown): void {
  void vscode.window.showErrorMessage(
    `Markdown Studio: ${err instanceof Error ? err.message : String(err)}`,
  );
}

/** Tell the webview when files in its folder change on disk (debounced). */
function watchFolder(folder: Folder, changed: () => void): vscode.Disposable {
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(folder.root, "**/*"),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(changed, 300);
  };
  const events = [watcher.onDidCreate(soon), watcher.onDidChange(soon), watcher.onDidDelete(soon)];
  return new vscode.Disposable(() => {
    clearTimeout(timer);
    events.forEach((e) => e.dispose());
    watcher.dispose();
  });
}
