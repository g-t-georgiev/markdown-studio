import * as vscode from "vscode";
import type { ToExtension } from "../../src/vscode/protocol.ts";

type Export = Extract<ToExtension, { type: "export" }>;

/** Opens the print dialog as soon as the page has loaded in the browser. */
export function withAutoPrint(html: string): string {
  const script = `<script>addEventListener("load", () => setTimeout(() => print(), 300));</script>`;
  return html.includes("</body>") ? html.replace("</body>", `${script}</body>`) : html + script;
}

/** Save, print or copy an exported page of `document`. */
export async function handleExport(
  message: Export,
  document: vscode.TextDocument,
  storage: vscode.Uri,
): Promise<void> {
  switch (message.action) {
    case "copy":
      await vscode.env.clipboard.writeText(message.html);
      void vscode.window.showInformationMessage("Copied the HTML source of the preview.");
      return;
    case "save": {
      const target = await vscode.window.showSaveDialog({
        defaultUri:
          document.uri.scheme === "untitled"
            ? undefined
            : vscode.Uri.joinPath(document.uri, "..", message.name),
        filters: { "Web page": ["html", "htm"] },
        saveLabel: "Export",
      });
      if (!target) return;
      await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(message.html));
      const open = await vscode.window.showInformationMessage(
        `Exported ${target.path.slice(target.path.lastIndexOf("/") + 1)}.`,
        "Open in Browser",
      );
      if (open) await vscode.env.openExternal(target);
      return;
    }
    case "print": {
      // A webview cannot print: the browser can, and offers "Save as PDF" too.
      const folder = vscode.Uri.joinPath(storage, "print");
      await vscode.workspace.fs.createDirectory(folder);
      const file = vscode.Uri.joinPath(folder, message.name);
      await vscode.workspace.fs.writeFile(
        file,
        new TextEncoder().encode(withAutoPrint(message.html)),
      );
      if (!(await vscode.env.openExternal(file)))
        void vscode.window.showWarningMessage(`Could not open ${file.fsPath} in the browser.`);
      return;
    }
  }
}
