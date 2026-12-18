/// <reference types="mocha" />
// Installing a release .vsix the way the update check and Install Another Version… do, in a
// real VS Code (`bun run test:host`, which packs the .vsix first).
import * as assert from "node:assert";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { vsixDownloadUri } from "../../src/updates.ts";

const EXTENSION_ID = "g-t-georgiev.markdown-studio-editor";
// The bundled tests (dist-extension/test/) sit next to the packed .vsix in dist-extension/.
const vscodeDir = join(__dirname, "..");
const version = (
  JSON.parse(readFileSync(join(vscodeDir, "..", "package.json"), "utf8")) as { version: string }
).version;
const packed = join(vscodeDir, `markdown-studio-editor-${version}.vsix`);

suite("Installing a release .vsix", () => {
  test("installs from where the update downloads it", async () => {
    const target = vsixDownloadUri(version);
    assert.strictEqual(target.scheme, "file");
    mkdirSync(dirname(target.fsPath), { recursive: true });
    copyFileSync(packed, target.fsPath);
    try {
      await vscode.commands.executeCommand("workbench.extensions.installExtension", target);
    } finally {
      // The copy under test runs from dist-extension/unpacked; this removes only the installed one.
      await vscode.commands
        .executeCommand("workbench.extensions.uninstallExtension", EXTENSION_ID)
        .then(undefined, () => undefined);
    }
  });

  test("a vscode-userdata URI, like the global storage folder's, cannot be installed", async () => {
    // What updates did up to 0.10.1: VS Code refuses before reading the file.
    const userData = vsixDownloadUri(version).with({ scheme: "vscode-userdata" });
    await assert.rejects(
      Promise.resolve(
        vscode.commands.executeCommand("workbench.extensions.installExtension", userData),
      ),
      /No Servers/,
    );
  });
});
