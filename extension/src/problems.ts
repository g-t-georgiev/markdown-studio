import * as vscode from "vscode";
import type { Problem } from "../../src/vscode/problems.ts";
import { lineColumn, toLf, type Settings } from "../../src/vscode/protocol.ts";

const SEVERITY: Record<Problem["severity"], vscode.DiagnosticSeverity> = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  info: vscode.DiagnosticSeverity.Information,
};

interface Fix {
  range: vscode.Range;
  message: string;
  version: number;
  title: string;
  edits: vscode.TextEdit[];
}

/** Markdown Studio's settings. */
export function readSettings(): Settings {
  const config = vscode.workspace.getConfiguration("markdownStudio");
  return {
    targets: config.get<Settings["targets"]>("compatibility.targets", ["github"]),
    defaultMode: config.get<Settings["defaultMode"]>("defaultMode", "preview"),
    problems: config.get<boolean>("problems", true),
  };
}

/** Store targets chosen in the compatibility panel where the setting lives now. */
export async function saveTargets(targets: Settings["targets"]): Promise<void> {
  const config = vscode.workspace.getConfiguration("markdownStudio");
  const where =
    config.inspect("compatibility.targets")?.workspaceValue !== undefined
      ? vscode.ConfigurationTarget.Workspace
      : vscode.ConfigurationTarget.Global;
  await config.update("compatibility.targets", targets, where);
}

/**
 * The problems Markdown Studio finds in its open documents, in the Problems panel, with the
 * text-only fixes as quick fixes. The webview finds them; this places them.
 */
export class Problems implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.QuickFix];
  readonly collection = vscode.languages.createDiagnosticCollection("markdownStudio");
  private readonly fixes = new Map<string, Fix[]>();

  /** `problems` were found in the document's text at `version` (ignored if it moved on). */
  report(document: vscode.TextDocument, version: number, problems: Problem[]): void {
    if (document.version !== version) return; // fresher ones follow
    const text = toLf(document.getText());
    const at = (offset: number) => {
      const { line, character } = lineColumn(text, offset);
      return new vscode.Position(line, character);
    };
    const eol = document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
    const fixes: Fix[] = [];
    const diagnostics = problems.map((p) => {
      const range = new vscode.Range(at(p.from), at(p.to));
      const diagnostic = new vscode.Diagnostic(range, p.message, SEVERITY[p.severity]);
      diagnostic.source = `Markdown Studio (${p.source})`;
      if (p.fix)
        fixes.push({
          range,
          message: p.message,
          version,
          title: p.fix.title,
          edits: p.fix.changes.map(
            (c) =>
              new vscode.TextEdit(
                new vscode.Range(at(c.from), at(c.to)),
                c.insert.replace(/\n/g, eol),
              ),
          ),
        });
      return diagnostic;
    });
    this.collection.set(document.uri, diagnostics);
    this.fixes.set(document.uri.toString(), fixes);
  }

  clear(uri?: vscode.Uri): void {
    if (uri) {
      this.collection.delete(uri);
      this.fixes.delete(uri.toString());
    } else {
      this.collection.clear();
      this.fixes.clear();
    }
  }

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range,
    context: vscode.CodeActionContext,
  ): vscode.CodeAction[] {
    const fixes = this.fixes.get(document.uri.toString()) ?? [];
    const actions: vscode.CodeAction[] = [];
    // VS Code hands back copies of the diagnostics: match them by place and message.
    for (const diagnostic of context.diagnostics) {
      const fix = fixes.find(
        (f) => f.range.isEqual(diagnostic.range) && f.message === diagnostic.message,
      );
      if (!fix || fix.version !== document.version) continue;
      const action = new vscode.CodeAction(fix.title, vscode.CodeActionKind.QuickFix);
      action.edit = new vscode.WorkspaceEdit();
      action.edit.set(document.uri, fix.edits);
      action.diagnostics = [diagnostic];
      action.isPreferred = true;
      actions.push(action);
    }
    return actions;
  }
}
