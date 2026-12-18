/**
 * Until v0.11.2 the extension was `g-t-georgiev.markdown-studio`; the Marketplace refused that
 * name (another publisher's extension has it), so it became `g-t-georgiev.markdown-studio-editor`.
 * A new ID installs as a separate extension, so a copy that updated itself from GitHub Releases
 * ends up with both installed, registering the same editor and commands. Offer to remove the old
 * one.
 */
import * as vscode from "vscode";

export const LEGACY_ID = "g-t-georgiev.markdown-studio";

export function offerLegacyUninstall(): void {
  if (!vscode.extensions.getExtension(LEGACY_ID)) return;
  void (async () => {
    const choice = await vscode.window.showWarningMessage(
      `Markdown Studio is now installed as a new extension, and the old one (${LEGACY_ID}) is still installed. Both open the same files and register the same commands. Uninstall the old one?`,
      "Uninstall",
    );
    if (choice !== "Uninstall") return;
    await vscode.commands.executeCommand("workbench.extensions.uninstallExtension", LEGACY_ID);
    const reload = await vscode.window.showInformationMessage(
      "The old Markdown Studio is uninstalled. Reload the window to finish.",
      "Reload",
    );
    if (reload === "Reload") await vscode.commands.executeCommand("workbench.action.reloadWindow");
  })().catch((err: unknown) =>
    vscode.window.showErrorMessage(`Could not uninstall ${LEGACY_ID}: ${String(err)}`),
  );
}
