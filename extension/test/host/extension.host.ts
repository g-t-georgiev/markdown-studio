/// <reference types="mocha" />
// Runs inside VS Code (`bun run test:host`), against the built extension: the webview really
// renders, analyses and talks to the extension, so these check the whole loop.
import * as assert from "node:assert";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";

const EXTENSION_ID = "g-t-georgiev.markdown-studio-editor";
const VIEW_TYPE = "markdownStudio.editor";

function fixture(name: string): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, "run with extension/test/fixtures as the workspace folder");
  return vscode.Uri.joinPath(folder.uri, name);
}

async function waitFor<T>(probe: () => T | undefined | null | false, ms = 20_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = probe();
    if (value) return value;
    if (Date.now() - start > ms) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** Markdown Studio's diagnostics for a file. */
const studioProblems = (uri: vscode.Uri) =>
  vscode.languages
    .getDiagnostics(uri)
    .filter((d) => typeof d.source === "string" && d.source.startsWith("Markdown Studio"));

const isHighlight = (d: vscode.Diagnostic) => d.message.includes("==");

async function openInStudio(uri: vscode.Uri): Promise<vscode.TextDocument> {
  await vscode.commands.executeCommand("vscode.openWith", uri, VIEW_TYPE);
  await waitFor(() => {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    return input instanceof vscode.TabInputCustom && input.viewType === VIEW_TYPE;
  });
  return vscode.workspace.openTextDocument(uri);
}

const config = () => vscode.workspace.getConfiguration("markdownStudio");

suite("Markdown Studio in VS Code", () => {
  suiteSetup(async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(extension, `${EXTENSION_ID} is not loaded`);
    await extension.activate();
  });

  teardown(async () => {
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    // Discard edits so each test starts from the files on disk.
    for (const doc of vscode.workspace.textDocuments.filter((d) => d.isDirty)) {
      await vscode.window.showTextDocument(doc);
      await vscode.commands.executeCommand("workbench.action.files.revert");
    }
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    await config().update("problems", undefined, vscode.ConfigurationTarget.Global);
  });

  test("registers every contributed command", async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID)!;
    const contributed = (extension.packageJSON.contributes.commands as { command: string }[]).map(
      (c) => c.command,
    );
    const registered = await vscode.commands.getCommands(true);
    for (const id of contributed) assert.ok(registered.includes(id), `${id} is not registered`);
  });

  test("Open in Markdown Studio opens the custom editor", async () => {
    await vscode.window.showTextDocument(fixture("notes.md"));
    await vscode.commands.executeCommand("markdownStudio.open");
    await waitFor(() => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputCustom && input.viewType === VIEW_TYPE;
    });
  });

  test("reports compatibility and link problems from the webview", async () => {
    const uri = fixture("notes.md");
    await openInStudio(uri);
    const problems = await waitFor(() => {
      const found = studioProblems(uri);
      return found.some(isHighlight) && found.some((d) => d.message.includes("missing.md"))
        ? found
        : null;
    });
    const highlight = problems.find(isHighlight)!;
    // "Some ==highlighted== text." on line 3: the range covers the syntax.
    assert.strictEqual(highlight.range.start.line, 2);
    assert.strictEqual(highlight.range.start.character, 5);
    // The heading link to other.md resolves: only the missing file is reported.
    assert.ok(!problems.some((d) => d.message.includes("other.md")), "other.md#details is fine");
  });

  test("follows edits made in VS Code", async () => {
    const uri = fixture("notes.md");
    const doc = await openInStudio(uri);
    await waitFor(() => studioProblems(uri).some(isHighlight));
    const edit = new vscode.WorkspaceEdit();
    edit.insert(uri, new vscode.Position(doc.lineCount, 0), "\nMore ==marks== here.\n");
    assert.ok(await vscode.workspace.applyEdit(edit));
    const highlights = await waitFor(() => {
      const found = studioProblems(uri).filter(isHighlight);
      return found.length === 2 ? found : null;
    });
    assert.ok(highlights.some((d) => d.range.start.line > 4));
  });

  test("quick fixes apply", async () => {
    const uri = fixture("notes.md");
    const doc = await openInStudio(uri);
    const highlight = await waitFor(() => studioProblems(uri).find(isHighlight));
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
      "vscode.executeCodeActionProvider",
      uri,
      highlight.range,
      vscode.CodeActionKind.QuickFix.value,
    );
    // The command returns the actions without their diagnostics: find it by its title.
    const fix = actions.find((a) => a.title === "Rewrite portably" && a.edit);
    assert.ok(fix?.edit, `no quick fix in ${actions.map((a) => a.title).join(", ")}`);
    assert.ok(await vscode.workspace.applyEdit(fix.edit));
    assert.ok(!doc.lineAt(2).text.includes("=="), `fixed line: ${doc.lineAt(2).text}`);
    await waitFor(() => !studioProblems(uri).some(isHighlight));
  });

  test("places problems right in a CRLF file outside the workspace", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "markdown-studio-")), "crlf.md");
    writeFileSync(file, "# Title\r\n\r\nFirst line.\r\nA ==mark== here.\r\n");
    const uri = vscode.Uri.file(file);
    const doc = await openInStudio(uri);
    assert.strictEqual(doc.eol, vscode.EndOfLine.CRLF);
    const highlight = await waitFor(() => studioProblems(uri).find(isHighlight));
    assert.strictEqual(highlight.range.start.line, 3);
    assert.strictEqual(highlight.range.start.character, 2);
    assert.strictEqual(doc.getText(highlight.range), "==mark==");
  });

  test("the problems setting clears and brings back problems", async () => {
    const uri = fixture("notes.md");
    await openInStudio(uri);
    await waitFor(() => studioProblems(uri).length > 0);
    await config().update("problems", false, vscode.ConfigurationTarget.Global);
    await waitFor(() => studioProblems(uri).length === 0);
    await config().update("problems", true, vscode.ConfigurationTarget.Global);
    // Sent again with the next analysis: an edit starts one.
    const edit = new vscode.WorkspaceEdit();
    edit.insert(uri, new vscode.Position(0, 0), "\n");
    await vscode.workspace.applyEdit(edit);
    await waitFor(() => studioProblems(uri).length > 0);
  });

  test("closing the tab clears its problems", async () => {
    const uri = fixture("notes.md");
    await openInStudio(uri);
    await waitFor(() => studioProblems(uri).length > 0);
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    await waitFor(() => studioProblems(uri).length === 0);
  });
});
