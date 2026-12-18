/**
 * The github-updates module: the extension is packaged twice.
 *
 * - The GitHub build (`bun run build:extension`, `markdown-studio-editor-<version>.vsix`) is attached to
 *   each GitHub Release. It checks GitHub Releases for updates itself and lists them under
 *   **Install Another Version…** (`extension/src/updates.ts`).
 * - The marketplace build (`--marketplace`, `markdown-studio-editor-<version>-marketplace.vsix`) goes to
 *   the Visual Studio Marketplace and Open VSX, where VS Code's gallery updates it and its gear
 *   menu lists the published versions. Pre-releases are marketplace builds only.
 *
 * Each build records which one it is under `markdownStudio.distribution`, which the extension
 * reads at run time (`distributionOf` in `extension/src/updateCheck.ts`). The marketplace build
 * also turns its own update check off by default and drops our version list from the gear menu.
 */
import type { Distribution } from "./versions.ts";

/** The command that lists GitHub releases from the extension's gear menu (GitHub builds only). */
const VERSION_COMMAND = "markdownStudio.installVersion";

export function distributionManifest(
  manifest: Record<string, unknown>,
  distribution: Distribution,
): Record<string, unknown> {
  const result = structuredClone(manifest) as Record<string, any>;
  result.markdownStudio = { distribution };
  if (distribution === "marketplace") {
    // VS Code updates a gallery install itself, and its gear menu has Install Specific Version.
    const check = result.contributes?.configuration?.properties?.["markdownStudio.updates.check"];
    if (check) check.default = false;
    const menus = result.contributes?.menus;
    if (Array.isArray(menus?.["extension/context"])) {
      menus["extension/context"] = menus["extension/context"].filter(
        (item: { command?: string }) => item.command !== VERSION_COMMAND,
      );
      if (!menus["extension/context"].length) delete menus["extension/context"];
    }
  }
  return result;
}
