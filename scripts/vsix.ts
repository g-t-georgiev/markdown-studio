/**
 * Build the VS Code extension and pack it as `vscode/markdown-studio-<version>.vsix`.
 *
 *   bun run vsix                     the version in package.json
 *   bun run vsix --version 0.7.1     another version (to test updates locally)
 *
 * The extension folder is assembled in `vscode/out`, which is also what
 * `code --extensionDevelopmentPath=vscode/out` runs.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extensionManifest } from "./versions.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const run = (args: string[], cwd = root) =>
  execFileSync("bunx", args, { cwd, stdio: "inherit", shell: process.platform === "win32" });

const flag = process.argv.indexOf("--version");
const product = (JSON.parse(readFileSync(at("package.json"), "utf8")) as { version: string })
  .version;
const version = flag > 0 ? process.argv[flag + 1] : product;
const template = JSON.parse(readFileSync(at("vscode/package.json"), "utf8")) as Record<
  string,
  unknown
>;
const manifest = extensionManifest(template, version);

rmSync(at("vscode/out"), { recursive: true, force: true });
mkdirSync(at("vscode/out/dist"), { recursive: true });

// The webview: the app, built with relative paths.
run(["vp", "build", "--config", "vscode/vite.webview.config.ts"]);
// The extension host side: one CommonJS file for Node, with `vscode` provided by VS Code.
run([
  "vp",
  "pack",
  "vscode/src/extension.ts",
  "--no-config",
  "--format",
  "cjs",
  "--platform",
  "node",
  "--deps.never-bundle",
  "vscode",
  "--out-dir",
  "vscode/out/dist",
  "--no-clean",
  "--report=false",
]);

writeFileSync(at("vscode/out/package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
copyFileSync(at("vscode/README.md"), at("vscode/out/README.md"));
copyFileSync(at("public/icon-192.png"), at("vscode/out/icon.png"));
writeFileSync(at("vscode/out/.vscodeignore"), "**/*.map\n");

// The project's own vsce (bunx would fetch another copy, since vscode/out has no node_modules).
const file = `markdown-studio-${version}.vsix`;
execFileSync(
  process.execPath,
  [
    at("node_modules/@vscode/vsce/vsce"),
    "package",
    "--no-dependencies",
    "--skip-license",
    "--out",
    `../${file}`,
  ],
  { cwd: at("vscode/out"), stdio: "inherit" },
);
console.log(`\nvscode/${file}`);
