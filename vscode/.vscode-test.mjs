import { defineConfig } from "@vscode/test-cli";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

// Runs the bundled host tests inside a downloaded VS Code, against the extension as built in
// vscode/out. `bun run test:vscode` builds both first.
export default defineConfig({
  label: "extensionHost",
  // A glob, relative to this file (an absolute Windows path is not one).
  files: "out-test/*.host.cjs",
  extensionDevelopmentPath: at("out"),
  workspaceFolder: at("test/fixtures"),
  launchArgs: ["--disable-extensions", "--disable-workspace-trust"],
  mocha: { ui: "tdd", timeout: 30_000 },
});
