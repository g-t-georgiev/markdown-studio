/**
 * Build the VS Code extension and pack it as `vscode/markdown-studio-<version>.vsix`.
 *
 *   bun run build:extension                     the version in package.json
 *   bun run build:extension --version 0.7.1     another version (to test updates locally)
 *   bun run build:extension --tests             also bundle the VS Code host tests into vscode/out-test
 *   bun run build:extension --marketplace       the build for the Marketplace and Open VSX
 *                                               (markdown-studio-<version>-marketplace.vsix)
 *   bun run build:extension --pre-release       mark the package as a pre-release (the stores
 *                                               read the flag from the package, not at publish)
 *
 * The default build is the one on GitHub Releases: it checks GitHub for updates and lists
 * its releases itself. The marketplace build leaves both to VS Code's gallery (its update
 * check is off by default and its gear menu has no version list of ours; see
 * `extensionManifest`).
 *
 * The extension folder is assembled in `vscode/out`, which is also what
 * `code --extensionDevelopmentPath=vscode/out` runs.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build as pack } from "vite-plus/pack";
import { extensionManifest, vsixName, type Distribution } from "./versions.ts";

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
const distribution: Distribution = process.argv.includes("--marketplace")
  ? "marketplace"
  : "github";
const manifest = extensionManifest(template, version, distribution);

rmSync(at("vscode/out"), { recursive: true, force: true });
mkdirSync(at("vscode/out/dist"), { recursive: true });

// The webview: the app, built with relative paths.
run(["vp", "build", "--config", "vscode/vite.webview.config.ts"]);
// The extension host side: one CommonJS file for Node, with `vscode` provided by VS Code.
await pack({
  entry: { extension: at("vscode/src/extension.ts") },
  outDir: at("vscode/out/dist"),
  format: ["cjs"],
  platform: "node",
  fixedExtension: false,
  clean: false,
  dts: false,
  report: false,
  deps: { neverBundle: ["vscode"] },
});

writeFileSync(at("vscode/out/package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
copyFileSync(at("vscode/README.md"), at("vscode/out/README.md"));
// The store pages' Changelog tab, written by release-please.
copyFileSync(at("vscode/CHANGELOG.md"), at("vscode/out/CHANGELOG.md"));
copyFileSync(at("LICENSE"), at("vscode/out/LICENSE"));
copyFileSync(at("vscode/store/icon.png"), at("vscode/out/icon.png"));
writeFileSync(at("vscode/out/.vscodeignore"), "**/*.map\n");

// The project's own vsce (bunx would fetch another copy, since vscode/out has no node_modules).
const file = vsixName(version, distribution);
execFileSync(
  process.execPath,
  [
    at("node_modules/@vscode/vsce/vsce"),
    "package",
    "--no-dependencies",
    ...(process.argv.includes("--pre-release") ? ["--pre-release"] : []),
    "--out",
    `../${file}`,
  ],
  { cwd: at("vscode/out"), stdio: "inherit" },
);
console.log(`\nvscode/${file}`);

// The host tests (`bun run test:vscode`), not part of the package: .cjs, since the root
// package.json is an ES module one.
if (process.argv.includes("--tests")) {
  const dir = at("vscode/test/host");
  await pack({
    entry: Object.fromEntries(
      readdirSync(dir)
        .filter((f) => f.endsWith(".host.ts"))
        .map((f) => [f.replace(/.ts$/, ""), `${dir}/${f}`]),
    ),
    outDir: at("vscode/out-test"),
    format: ["cjs"],
    platform: "node",
    fixedExtension: true,
    clean: true,
    dts: false,
    report: false,
    deps: { neverBundle: ["vscode"] },
  });
}
