# Markdown Studio

**Markdown Studio** is a Markdown editor and previewer with **VS Code-grade editing**, the **richest practical Markdown dialect support** (GitHub, Obsidian, Pandoc, VitePress) and a live **Platform Compatibility Analyzer** that tells you where your document will render correctly and fixes what won't. It is written in strict TypeScript, with **CodeMirror 6** for editing and a **unified** (remark/rehype) pipeline for the preview.

![Markdown Studio in VS Code: the Markdown source beside its preview](extension/store/split-dark.png)

The repository ships three targets built from a shared TypeScript toolchain powered by **Bun** and **Vite+** (`vp`):

1. **Web app (`src/`)**: the editor in the browser, installable as a PWA, with folder support in Chrome and Edge. Every branch is published to GitHub Pages.
2. **VS Code extension (`extension/`)**: Markdown Studio as a custom editor for `.md` files, with two-way sync to the VS Code document, the Problems panel and export.
3. **Desktop app (`src-tauri/`, in progress)**: a Tauri 2 shell over the same app, with native installers for Windows, macOS and Linux.

## Features

- **Preview, edit or split.** A floating toggle switches modes (`Ctrl+E`, `Ctrl+\`) and keeps the same source line at the top. Split view scrolls both sides together. In the preview you can tick task checkboxes, double-click a block to jump to its source, and copy code blocks.
- **Editor.** Markdown and code-block highlighting, list, task and quote continuation, auto-closing brackets, wrap-on-type for `* _ \` ~ = ( [ <`, smart URL paste, search, folding and multi-cursor. Extended syntax is highlighted too.
- **Rendering.** CommonMark and GFM (tables, task lists, strikethrough, autolinks, footnotes), YAML/TOML front matter and sanitized raw HTML. Also GitHub alerts and Obsidian callouts (custom titles, folding, 25+ type aliases), KaTeX math, theme-aware Mermaid diagrams with pan and zoom, Shiki code highlighting, emoji shortcodes and GitHub-compatible heading anchors.
- **Extended syntax.** `==highlight==`, `H~2~O` / `x^2^`, `[[Wiki Links]]` with aliases, headings and `![[embeds]]`, definition lists, `:::` containers and custom heading ids (`## Title {#id}`).
- **Platform Compatibility Analyzer.** A badge shows how many of eight platforms (CommonMark, GFM, GitHub, GitLab, VS Code, Obsidian, Pandoc, VitePress) render the document fully, coloured by the ones you target. **Show** highlights each issue in the editor (`F8` / `Shift+F8`), and **Fix** rewrites it portably (`==x==` → `<mark>x</mark>`, `[[Page]]` → `[Page](Page.md)`, callouts → GitHub alerts, and more). The rules, with their sources and verification dates, are in `src/compat/rules.ts`.
- **Writing aids.** A filterable outline and **Insert TOC**. Completion for anchors, link targets, references, footnotes, wiki pages and emoji. Live link validation with fixes. Slash commands (`/`). A table assistant (Tab between cells, `Alt+Shift+F` aligns, a toolbar for rows and columns). Image paste and drop.
- **Files.** Open, save and save as through the File System Access API, with drag and drop. Unsaved changes survive closing the app and stay linked to their file.
- **Folders** (Chrome, Edge, VS Code, desktop). A file tree. Links and wiki links open the linked file at the linked heading, with back and forward. Relative images, path completion and link checks across files. Backlinks and unlinked mentions. Renaming a heading, file or folder updates every link to it. A background worker indexes every note.
- **Export.** **Export HTML** writes one self-contained page (only the CSS it uses, images embedded, math as MathML, no scripts). **Print or save as PDF** always prints in a light theme, and **Copy as HTML** is ready to paste into an email or a document.
- **Installable and offline.** The web app installs as its own window, opens `.md` files from the file manager, and works offline.
- **Light and dark themes** that follow the system, or VS Code's theme inside VS Code.

### Shortcuts

| Action                        | Shortcut                                        |
| :---------------------------- | :---------------------------------------------- |
| Toggle Preview / Edit         | `Ctrl+E`                                        |
| Split view                    | `Ctrl+\`                                        |
| Bold / Italic / Strikethrough | `Ctrl+B` / `Ctrl+I` / `Ctrl+Shift+X`            |
| Inline code / Link            | ``Ctrl+` `` / `Ctrl+K`                          |
| New / Open / Save / Save as   | `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` |
| Files / Outline panel         | `Ctrl+Shift+E` / `Ctrl+Shift+O`                 |
| Open folder                   | `Ctrl+Shift+Alt+O`                              |
| Follow link in the editor     | `Ctrl+click`                                    |
| Back / forward (linked files) | `Alt+Left` / `Alt+Right`                        |
| Compatibility popover         | `Ctrl+Shift+K`                                  |
| Next / previous issue         | `F8` / `Shift+F8`                               |
| Fix syntax under the cursor   | `Ctrl+.`                                        |
| Link problems list            | `Ctrl+Shift+M`                                  |
| Format table                  | `Alt+Shift+F`                                   |

## How it works

- **One app, several hosts.** The browser, the VS Code webview and the Tauri window run the same app from `src/`. Everything the app needs from a folder goes through `WorkspaceHost` (`src/workspace/host.ts`). `BrowserHost` serves the browser and the desktop app over the File System Access API, which the desktop app gets from `src/tauri/fsAccess.ts` over `plugin-fs`. `VsCodeHost` serves the webview over messages to the extension. `src/platform.ts` tells the hosts apart.
- **One pipeline, then sanitize.** `src/preview/pipeline.ts` runs remark (front matter, GFM, math, definition lists, directives, containers, emoji, alerts, inline extensions, heading ids), then rehype, and sanitizes last against an explicit allowlist. Every custom node carries `data-syntax` for the analyzer.
- **The analyzer reuses the preview's parse.** `src/compat/detect.ts` walks the mdast the preview already built, so checking costs almost nothing beyond rendering. `rules.ts` holds the platform matrix and `fixes.ts` the pure quick fixes.
- **Heavy parts load lazily.** KaTeX, Shiki, Mermaid and the emoji table load only for documents that need them. The build warns when the up-front JavaScript passes its budget (`ENTRY_BUDGET_KB` in `vite.config.ts`).
- **One colour scheme source.** `src/theme.ts` (`currentScheme`, `onSchemeChange`) follows the system in the browser and VS Code's theme in the webview.
- **Minimal edits in VS Code.** The webview sends one minimal edit at a time back to the VS Code document through `DocumentSync` (`src/vscode/sync.ts`), so undo, save, Git and other extensions see an ordinary text document.

---

## Prerequisites

- [Bun](https://bun.sh/) `1.4.5` (pinned in `package.json`'s `packageManager`, which the workflows read too; on Windows: `powershell -c "irm bun.sh/install.ps1 | iex"`)
- [VS Code](https://code.visualstudio.com/) `>= 1.90` for the extension (its `engines.vscode`)
- For the desktop app only: [Rust](https://www.rust-lang.org/tools/install) and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform

Installing the global `vp` CLI is optional (`irm https://vite.plus/ps1 | iex`): the scripts use the project's own copy.

---

## Installation

```sh
bun install
```

Enable the Vite+ Git hooks (`pre-commit` and `pre-push`) in your local clone, once (see [Git hooks](#git-hooks)):

```sh
bun run hooks:install
```

---

## Development (web app)

```sh
bun run dev
```

Opens the Vite+ dev server at `http://localhost:5173`. In dev builds, `window.__studio.openFolder(handle)` opens a folder without the picker, for browser tests.

## Installable app (PWA)

In Chrome or Edge, install Markdown Studio from the address bar to get its own window. It opens `.md` files from the file manager (`file_handlers` in `public/manifest.webmanifest`) and works offline. Everything, including highlighting, diagrams and math, is cached at install, and a new version announces itself with **Reload**. The service worker is generated at build time from `src/pwa/serviceWorker.ts` and only runs in production builds. Every Pages branch build installs as its own app.

## Branch previews on GitHub Pages

`.github/workflows/pages.yml` publishes the web app to GitHub Pages: the site root is a landing page listing every active branch with its latest commit, and each branch's build is served from `branch/<name>/` (slashes become dashes: `feature/x` is at `branch/feature-x/`). The released app is at [`branch/main/`](https://g-t-georgiev.github.io/markdown-studio/branch/main/).

Every deploy assembles the whole site with `scripts/pages/build-site.ts` and uploads it as an artifact, so deleted branches disappear and nothing is committed to git. Each branch is checked out into its own worktree and built with its own `bun run build:web` (a relative base, output in `dist/web`); one that fails to build is listed as failed. The script renders the landing page and writes `branches.json`, and each build has a `build.json` with the commit it was built from. The script comes from the [template](https://github.com/g-t-georgiev/vscode-extension-template)'s pages module; the `branch/` prefix is `pages.prefix` in `template/project.json`.

Builds are cached by commit: `.pages-cache/<sha>/` holds a branch's built site and a `build.json` with what it was built from, and the workflow persists that folder with `actions/cache` (each run saves a new entry and the next restores the newest). A branch whose commit, tags and Bun version match a cached build is copied instead of built; the log says `built` or `reused` for each branch. Failed builds are never cached, the working tree of a local preview is always built, and after every run entries for commits that no branch points at any more are deleted. `PAGES_CACHE_DIR` moves the cache, `PAGES_CACHE=0` turns it off, and bumping `CACHE_FORMAT` in the script invalidates every entry (do that when the build recipe in the script changes).

The site is always built on `main`: a push to any other branch, and a branch deletion, dispatches the workflow on `main`, and pushes to `main` run it directly. `main` and `dev` are listed first.

One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**. The `github-pages` environment only has to accept deployments from `main`.

Preview locally: `PAGES_LOCAL=1 bun run pages:build` builds your local branches into `_site/` (the checked-out branch from the working tree, uncommitted changes included). Serve `_site/` from any static server; the builds use relative asset URLs, so they work under any path.

## Building the web app

```sh
bun run build:web   # tsc && vp build → dist/
bun run preview     # serve dist/ locally
```

---

## VS Code Extension

### 1. Build and package the `.vsix`

```sh
bun run build:extension                 # dist-extension/markdown-studio-<version>.vsix (the GitHub build)
bun run build:extension --marketplace   # dist-extension/markdown-studio-<version>-marketplace.vsix
```

`scripts/build-extension.ts` (shared with the other extensions made from the [template](https://github.com/g-t-georgiev/vscode-extension-template)):

1. Bundles the extension host side (`extension/src/extension.ts`) into one CommonJS file with `vite-plus/pack`.
2. Builds the webview (the app from `src/vscode/`) with `extension/webview.config.ts`.
3. Writes the manifest from `extension/package.json` with the product version (its identity checked against `template/project.json`; `scripts/distribution.ts` makes the GitHub and marketplace builds differ), and copies `extension/README.md` (the store page), the changelog, the license and the icon into `dist-extension/unpacked`.
4. Packs `dist-extension/unpacked` with `@vscode/vsce`.

The GitHub build checks GitHub Releases for updates and lists them itself. The marketplace build leaves updates and other versions to VS Code's gallery. Other options: `--version <x.y.z>` (to test updates locally), `--pre-release`, `--out <dir>` (instead of `dist-extension/`) and `--tests` (also bundles the host tests into `dist-extension/test`).

The store page's screenshots and icon live in `extension/store/` and are linked from GitHub, so they stay out of the `.vsix`. Regenerate them with `bun run build:extension && bun extension/store/capture.ts`.

### 2. Install locally

**CLI:**

```sh
code --install-extension dist-extension/markdown-studio-<version>.vsix
```

**VS Code UI:** Extensions view (`Ctrl+Shift+X`) → `...` → **Install from VSIX…** → pick the `.vsix`.

The extension's identity (`g-t-georgiev.markdown-studio`) never changes, so a new `.vsix` installs as an update of the previous one.

### 3. Debug

Open the repository in VS Code and press `F5` (**Run Extension**). The launch configuration builds the extension first, then starts an Extension Development Host with `dist-extension/unpacked` loaded and `extension/test/fixtures` open.

### 4. Publish

Releases are automated with [release-please](https://github.com/googleapis/release-please) (`.github/workflows/release.yml`). Versions are never bumped by hand. `package.json`'s `version` is the product version for the web app and the extension.

1. Work pull requests are squash-merged into `dev` with a Conventional Commit title. `dev` goes into `main` through a `chore: merge dev into main` pull request (merge commit).
2. On `main`, release-please keeps a `chore(release): vX.Y.Z` pull request open. It bumps `package.json` and writes `extension/CHANGELOG.md` (the stores' Changelog tab): `feat` raises the minor version, `fix`, `perf` and `revert` the patch.
3. Merging it tags `vX.Y.Z` and creates the GitHub Release. The same run checks that the tag matches the version and goes up (`scripts/release.ts check`), packages both builds, and attaches the GitHub `.vsix` to the release.
4. With the repository variables `PUBLISH_MARKETPLACE=true` and `PUBLISH_OPENVSX=true`, it publishes the marketplace `.vsix` to the [Visual Studio Marketplace](https://marketplace.visualstudio.com/manage) and to [Open VSX](https://open-vsx.org) through trusted publishing (GitHub OIDC), with no stored token. Open VSX's very first publish uses a one-time `OVSX_PAT` secret; delete it afterwards.
5. The Release workflow's `sync-dev` job then brings `dev` up to date with `main`.

**Pre-releases:** with `PUBLISH_PRERELEASE=true`, every `feat`, `fix`, `perf` or `revert` that reaches `dev` is published, once CI has passed on it, to VS Code's pre-release channel as `<major>.<minor>.<1000 + run number>` of the last release (marketplace build only, never committed). Run the Release workflow on `dev` by hand to publish one for any other change. The GitHub build's update check ignores pre-releases.

**Official documentation:**

- [Publishing Extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
- [Testing Extensions](https://code.visualstudio.com/api/working-with-extensions/testing-extension)
- [Bundling Extensions](https://code.visualstudio.com/api/working-with-extensions/bundling-extension)
- [`vsce` on GitHub](https://github.com/microsoft/vscode-vsce)
- [Install from a VSIX](https://code.visualstudio.com/docs/editor/extension-marketplace#_install-from-a-vsix)
- [Open VSX publishing guide](https://github.com/eclipse/openvsx/wiki/Publishing-Extensions)

---

## Desktop app (Tauri)

In progress: a thin Tauri 2 shell (`src-tauri/`, `src/tauri/`) over the same app, which gets the File System Access API over `plugin-fs`, so files, drafts and folders work unchanged. `bun run tauri dev` runs it and `bun run build:desktop` builds the installers, and both need Rust. The plan and notes are in [`docs/tauri-plan.md`](docs/tauri-plan.md).

---

## Quality Checks & Tests

| Command                   | Tooling                                      | Purpose                                                                                        |
| ------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `bun run check`           | Vite+ (`vp check`: Oxfmt, Oxlint), `tsc -b`  | Format, lint and type-check; must pass before committing                                       |
| `bunx vp test run`        | Vite+ Vitest                                 | Unit tests, once                                                                               |
| `bun run test`            | Vite+ Vitest (`vp test`)                     | Unit tests in watch mode                                                                       |
| `bun run test:host`       | `@vscode/test-cli` + `@vscode/test-electron` | Builds the extension and its Mocha host tests, then runs them in a downloaded VS Code          |
| `bun run test:smoke`      | DevTools protocol (`extension/test/smoke/`)  | Drives the built extension in a real VS Code window with real input, three themes, screenshots |
| `bun run build:web`       | `tsc` + Vite+ (Rolldown)                     | Production build of the web app into `dist/web` (relative base)                                |
| `bun run build:extension` | `vite-plus/pack` + `@vscode/vsce`            | Packs the extension (`--marketplace`, `--pre-release`, `--version`, `--tests`)                 |
| `bun run build:desktop`   | Tauri CLI                                    | Desktop installers (needs Rust)                                                                |
| `bun run hooks:install`   | Vite+ (`vp hooks enable`)                    | Enables the Git hooks below in this clone (sets `core.hooksPath`)                              |
| `bun run hooks:status`    | Vite+ (`vp hooks status`)                    | Shows whether the Git hooks are enabled and where they run from                                |

`test:host` downloads VS Code into `.vscode-test/` on first run (git-ignored) and briefly opens a window. Set `VSCODE_TEST_VERSION=insiders` to run the same tests on VS Code Insiders. `test:smoke` writes its screenshots to `test-results/vscode-smoke/`.

### Git hooks

The hooks live in `.vite-hooks/` and run through Vite+:

- **pre-commit**: `vp staged` formats and lints the staged files (`vp check --fix`, set under `staged` in `vite.config.ts`) and adds the fixes to the commit.
- **pre-push**: `bun run check` (format, lint and type-check), then the unit tests (`bunx vp test run`). The VS Code host and smoke tests are left to CI and to you.

Run `bun run hooks:install` once per clone; it sets `core.hooksPath` in the clone's local Git config, which its worktrees share. `bun run hooks:status` shows the current state. To skip the hooks in an emergency, set `VP_GIT_HOOKS=0` for the command (`VP_GIT_HOOKS=0 git commit …`) or pass `--no-verify` (`git push --no-verify`); CI still runs the same checks.

### Continuous Integration

- **`ci.yml`** runs on every pull request, on pushes to `dev` and `main`, and by hand (`workflow_dispatch`).
  - **Detect code changes**: decides whether anything besides docs changed. Docs are Markdown files, `docs/`, `LICENSE`, `.claude/` and `.agents/`; Markdown under `src/` and `extension/` (the shipped `README.md` and `CHANGELOG.md`, test fixtures) counts as code, and so do workflow edits, an empty diff and a manual run. The jobs below run only for code changes.
  - **Docs format and skill mirror**: `vp fmt --check` and the skill-mirror test, only for docs-only changes.
  - **Check, test and build**: `check`, the unit tests and `build:web`, then it packs the extension and uploads the `.vsix` as an artifact.
  - **VS Code host tests**: `test:host` under `xvfb-run`.
  - **CI result**: always runs and fails only when a job above failed or was cancelled; skipped jobs pass. It is the one check to require (the "Require CI" ruleset on `main`).
- **`insiders.yml`** runs the host tests on VS Code Insiders weekly (Mondays), on pushes to `dev` and by hand, never on pull requests: an early warning that leaves a warning on the run and its summary instead of failing it.
- **`pages.yml`** publishes branch previews (above): on `main` it builds and deploys the whole site; on any other branch, and on a branch deletion, it only asks `main` to.
- **`desktop.yml`**: a pull request that touches the shell or its build gets one Linux debug compile without installers. Pushes to `dev` and `main` (and manual runs) build the installers on Windows, macOS and Linux and upload them as artifacts.
- **`release.yml`**: release-please, packaging, GitHub Releases, store publishing and pre-releases (above). A pre-release waits for **CI result** to pass on its commit (`.github/scripts/wait-for-ci.sh`). Release-please updates its PR with `GITHUB_TOKEN`, so GitHub holds the PR's CI run until someone with write access clicks **Approve workflows to run**; **Ask for approval of the release PR's CI run** says so in a comment on the PR, with a link to the held run.
- **`sync-dev`** (a job in `release.yml`, after release-please): after every push to `main`, brings `dev` up to date. It fast-forwards when `dev` has nothing new, otherwise it makes a `chore: merge main into dev` merge commit, and then it requests a Pages site build on `main`, which updates the `dev` preview. A conflict fails the job; then open a `main` → `dev` pull request.

Line endings are LF everywhere (`.gitattributes`: `* text=auto eol=lf`), whatever `core.autocrlf` is set to.

---

## Branching and conventions

- `main` is the release branch and `dev` the integration branch. Both change only through pull requests.
- Work happens on short-lived branches from an up-to-date `dev`, named per [Conventional Branch](https://conventional-branch.github.io) (`feature/…`, `fix/…`, `hotfix/…`, `chore/…`; no `release/…`: release-please releases). Each one is **squash-merged** back into `dev`, and the pull request title, a [Conventional Commit](https://www.conventionalcommits.org) header, becomes the commit.
- `dev` goes into `main` through a `chore: merge dev into main` pull request (**merge commit**, never squash). A `hotfix/` branch starts from `main` and is squash-merged into it.
- Review comments follow [Conventional Comments](https://conventionalcomments.org).

---

## Agent Workflow Skills

Project rules for AI coding agents:

- `AGENTS.md`: commands, branching and merge policy, releases and CI (the block from the template), then this project's layout, architecture and gotchas. `CLAUDE.md` imports it for Claude Code.
- Skills in `.agents/skills/` (the cross-tool location), mirrored in `.claude/skills/` for Claude Code: `conventional-branch`, `conventional-commits`, `conventional-comments` and `vscode-extension-architect`. They come from the template: edit them there, or edit `.agents/skills/` and run `bun run skills:sync`; a test fails when the two copies differ.

---

## License

[MIT](LICENSE) © 2026 Georgi Toni Georgiev
