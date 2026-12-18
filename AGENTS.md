# Agent instructions

The rules for coding agents (Claude Code reads them through `CLAUDE.md`). The block between the `template:core` markers comes from [vscode-extension-template](https://github.com/g-t-georgiev/vscode-extension-template) and is replaced whole by `template:sync`: change it there, not here. Everything after it belongs to this project.

<!-- template:core -->

## Commands

- **Vite+** (`vp`) formats (Oxfmt), lints (Oxlint), type-checks, tests (Vitest) and bundles; **Bun** is the package manager and runtime (version pinned in `packageManager`). TypeScript is strict with `erasableSyntaxOnly` and `verbatimModuleSyntax`: no enums, no parameter properties, `import type` for types.
- `bun run init` turns a fresh copy of the template into a project, once (identity, modules; see `template/modules.json`). Lines ending in a `module:<name>` comment belong to that module: keep the marker when editing them.
- `bun run template:sync` merges later template releases (3-way, on its own branch; `--check` reports drift, `--add <module>` adds a module). Files the template owns are better changed in the template: an edit here conflicts at the next sync. Never edit `templateVersion` by hand.
- `bun install`; `bun run check` (format, lint and type-aware checks, then `tsc -b` over every tsconfig; must pass before committing); `bunx vp test run` (unit tests, once; `bun run test` watches); `bun run build:extension` (packs `dist-extension/<name>-<version>.vsix`; `--version`, `--pre-release`, `--tests`, `--marketplace` for the stores' build with the github-updates module); `bun run test:host` (host tests in a downloaded VS Code, `VSCODE_TEST_VERSION` picks it); `bun run test:smoke` (`extension/test/smoke/*.smoke.ts` in a real window, driven over the DevTools protocol, in dark, light and both high-contrast themes; local only, needs a desktop; safe to run several at once; screenshots in `test-results/smoke/`).
- Imports come from `vite-plus` (lint enforces it): `import { defineConfig } from "vite-plus"`, tests from `vite-plus/test`.
- Git hooks (`.vite-hooks/`; enable once per clone with `bun run hooks:install`): pre-commit runs `vp staged` (`vp check --fix` on the staged files), pre-push runs `bun run check` and `bunx vp test run`. Don't skip them (`--no-verify`) unless asked.
- Skills live in `.agents/skills/` and are mirrored to `.claude/skills/`: edit `.agents/skills/`, then run `bun run skills:sync`. A unit test fails when the copies differ.

## Layout

- `extension/`: the VS Code package. `package.json` is the manifest at version `0.0.0` (the version is stamped when packaging); `README.md` is the store page; `CHANGELOG.md` is written by release-please; `store/` holds the icon and screenshots; `src/` the extension host code; `test/host/*.host.ts` the host tests (Mocha, `suite`/`test`).
- `src/shared/`: pure code (no DOM, no Node, no `vscode`) with colocated `*.test.ts` unit tests.
- Modules (see `template/modules.json`): `webview` (`extension/webview/`), `web` (the web app in `src/web/`, built by `web.config.ts`: `bun run dev:web`, `bun run build:web`), `pages` (branch previews: `.github/workflows/pages.yml`, `scripts/pages/`), `tauri` (the desktop app in `src-tauri/`, `bun run dev:desktop`; Rust only there and in `desktop.yml`; every plugin's permissions go in `src-tauri/capabilities/default.json`, one by one), `github-updates` (two builds: a GitHub build attached to each GitHub Release, for an extension that updates itself from there, and a `-marketplace` build for the stores; `scripts/distribution.ts` says how their manifests differ). A copy has only the modules it was initialised with.
- `scripts/`: TypeScript tooling. `.github/scripts/`: shell scripts only CI runs. `template/`: template machinery (`project.json` holds the project's identity).
- The extension's identity (`publisher` and `name`) lives in `template/project.json` and `extension/package.json`, and must never change: a new identity installs as a separate extension instead of updating the old one. `scripts/versions.ts` refuses to package a mismatch. The desktop app's identifier (`src-tauri/tauri.conf.json`, tauri module) is `io.github.<publisher>.<name>` and never changes either: `scripts/tauri.test.ts` checks it.

## Working on the extension

- Read `.agents/skills/vscode-extension-architect/SKILL.md` before changing the manifest, activation, a webview, its CSP, or the build.
- Keep logic in pure modules (`src/shared/`, or host modules that don't import `vscode`) with unit tests; the code that calls the `vscode` API stays thin and is covered by host tests.
- Document edits from a webview or command are minimal text changes against a known document version, never a replacement of the whole document: undo, dirty state and the user's cursor depend on it. Keep the document's line endings (CRLF offsets differ from LF ones).
- Never put untrusted content (the user's documents, file names) into a webview with `innerHTML`. If something must be rendered live, it goes through an allowlist sanitizer, and every extension of that allowlist comes with a test case.
- A user-facing change (a command, setting, shortcut or visible UI) updates `extension/package.json` `contributes`, the store page `extension/README.md` and, when it shows, the screenshots in `extension/store/`, in the same pull request. The README links its images as absolute raw URLs on `dev`, so they stay out of the `.vsix`.

## Branches and pull requests

- `dev` is the default branch (integration); `main` is releases. Both are permanent and change only through pull requests.
- Every work branch starts from an up-to-date `origin/dev` (`git fetch origin && git switch -c <branch> origin/dev`) and its pull request targets `dev` (`gh pr create --base dev`), even when a tool proposes `main`.
- Branch names follow [Conventional Branch](https://conventional-branch.github.io): `feature/`, `fix/` (or `bugfix/`), `hotfix/`, `chore/`, then a short lowercase-hyphenated description. No `release/` branches: release-please releases. If a tool names a branch `claude/…`, rename it (`git branch -m <type>/<description>`) before the first push: renaming a branch that has an open pull request closes it.
- Work pull requests are **squash-merged**: the PR title becomes the one commit on `dev`, with a **blank body**. So the title must be a Conventional Commit header (`feat(scope): add …`). Never put the PR description or a list of commits into the squash body: release-please reads bodies too, and `feat:`/`fix:` lines there become duplicate changelog entries.
- `dev` reaches `main` through a pull request titled `chore: merge dev into main`, merged with a **merge commit** (blank body), never squashed and never titled `feat`/`fix`. Rebase merging is off.
- A `hotfix/` branch starts from `main` and reaches it with a **merge commit**, so its own commits land on `main` as they are: each one a Conventional Commit (usually a single `fix(scope): …`). Title the PR `chore: merge <branch> into main` (blank body), never `fix:`, or the fix counts twice. The Release workflow then brings `dev` up to date.
- The rulesets allow one merge method per branch: squash into `dev`, a merge commit into `main` (the release PR too). Both branches take changes only through pull requests whose `CI result` passed; only the `sync-dev` deploy key pushes directly.

## Commits and reviews

- Commits and PR titles follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org): `type(scope): description`, imperative, lowercase, no trailing period, at most 72 characters. Types: `feat`, `fix`, `perf`, `revert`, `docs`, `style`, `refactor`, `test`, `build`, `ci`, `chore`. Breaking changes add `!` and a `BREAKING CHANGE:` footer. The scopes in use are listed in the project section below.
- Pick the type for what users of the extension get: `feat` raises the minor version, `fix`/`perf`/`revert` the patch, and they make up the changelog; the other types release nothing. A dependency update that ships is `fix(deps)`.
- Review comments follow [Conventional Comments](https://conventionalcomments.org): `issue (blocking): …`, `suggestion (non-blocking): …`.

## Releases

- **Never bump a version or edit `extension/CHANGELOG.md` by hand.** release-please keeps one `chore(release): vX.Y.Z` pull request open against `main`, from the Conventional Commits that reached `main`. Merging it tags `vX.Y.Z`, creates the GitHub Release and attaches the `.vsix`; the stores are published through trusted publishing when the `PUBLISH_MARKETPLACE` / `PUBLISH_OPENVSX` variables are `true`. The version lives only in the root `package.json`.
- release-please updates its pull request with the workflow token, so GitHub holds that PR's CI run until someone with write access clicks **Approve workflows to run**; the Release workflow comments on the PR with a link. A dispatched CI run does not count for the PR.
- A `feat`/`fix`/`perf`/`revert` merged into `dev` is packaged as a pre-release `<major>.<minor>.<1000 + run>` once CI passed on it, and published only with `PUBLISH_PRERELEASE=true`.
- Every job that publishes lives in `.github/workflows/release.yml` (the stores trust that file). Only jobs that run no project code get `id-token: write`.

## CI

- `.github/workflows/ci.yml` runs on pull requests and pushes to `dev` and `main`. A docs-only change (Markdown outside `extension/` and `src/`, `docs/`, `LICENSE`, `.claude/`, `.agents/`) runs only the `docs` job (format check and the skill-mirror test); anything else runs `verify` and `extension`. **CI result** is the one required check (rulesets "protect-dev" and "protect-main"). Rename it only together with the ruleset and `.github/scripts/wait-for-ci.sh`.
- `.github/workflows/insiders.yml` runs the host tests against VS Code Insiders (weekly, on pushes to `dev`, by hand). It is advisory and never blocks a merge.
- Pull request workflows restore caches only; `dev` and `main` save them (the 10 GB cache limit fills fast otherwise). One exception: `setup-bun` has no restore-only mode, so the pull request that changes the Bun version saves its Bun binary cache once (about 50 MB, removed after 7 days unused).
- `bun run setup:repo --check` reports drift between the repository's GitHub settings and the template's.

<!-- /template:core -->

## Project

Markdown Studio: a standalone Markdown editor and previewer with VS Code-grade editing, the richest practical Markdown dialect support and a live Platform Compatibility Analyzer. It ships as a web app (PWA, with branch previews on GitHub Pages), and a VS Code extension. The full product spec is in the claude.ai project "Markdown preview + editor".

- Modules: `webview`, `web`, `pages`, `github-updates` (`template/project.json`). The desktop app (Tauri, the `tauri` module) was dropped on 2026-12-18; if it ever comes back, keep the identifier `io.github.g-t-georgiev.markdown-studio` and add it with `template:sync --add tauri`.
- Scopes in use: `preview`, `editor`, `syntax`, `compat`, `ui`, `sync`, `files`, `workspace`, `export`, `pwa`, `vscode`, `pages`, `ci`, `deps`, `skills`.
- Never change the extension's identity `g-t-georgiev.markdown-studio` (`scripts/versions.test.ts`).

### Where this project differs from the template's layout

- The app lives in `src/` (not `src/shared/` and `src/web/`): one codebase for the web app and the VS Code webview (`src/vscode/`, built by `extension/webview.config.ts` into the package's `webview/`). Pure modules keep colocated `*.test.ts` there.
- `vite.config.ts` is the web app's config (no `web.config.ts`); it passes its lint, format and staged settings through `withCore()` from `template/vite.ts`. `bun run dev` serves the web app; `bun run build:web` writes `dist/web` with a relative base (Pages and the desktop app use it).
- The TypeScript projects extend `tsconfig.base.json`: the root (tooling: `*.config.ts`, `template/`), `src/` (the app, with the DOM and `vite/client`), `extension/src/`, `extension/test/` and `scripts/`.
- The smoke test runs on the template's harness (`extension/test/smoke/harness.ts`, `run.ts`); markdown-studio's checks are one scenario, `markdownStudio.smoke.ts` (split mode, typing, undo/redo, save, CRLF, everything that loads lazily, export).
- Store images: `extension/store/*.png`, regenerated with `bun run build:extension && bun extension/store/capture.ts`. The published store page of v0.11.0 and earlier links `vscode/store/` on `dev`: keep those copies until a release with the new links is out, then delete `vscode/`.

### CI, previews and releases

- `.github/dependabot.yml`: one grouped `ci(deps): …` PR a week into `dev` keeps the workflows' actions current; npm dependencies are updated by hand.
- `.github/workflows/pages.yml`: the site is always built on `main`. A push to any other branch, a branch deletion and a manual run elsewhere only dispatch it there (`gh workflow run pages.yml --ref main`); there `scripts/pages/build-site.ts` (`bun run pages:build`; the template's pages module) checks out every branch (`origin/*`, newest 30, `main` and `dev` first) into a worktree under `.pages-work/`, runs its `bun run build:web` (relative base, output in `dist/web`) and copies that into `_site/<pages.prefix>/<name with / as ->/` (`pages.prefix` in `template/project.json` is `branch`; with a `build.json`), then renders the landing page and writes `branches.json`; a branch whose `build:web` does not write `dist/web` (one cut before the template's Pages script) fails until it is rebased; a branch that fails is listed with its error, and only `main` failing fails the run. Builds are cached by commit, its tags and the Bun version in `.pages-cache/<sha>/` (actions/cache: each run saves a new entry, the next restores the newest; entries of commits no branch is at are pruned; bump `CACHE_FORMAT` when the build recipe changes). The whole `_site` deploys with upload-pages-artifact and deploy-pages; nothing is committed to git. One build at a time (a waiting run replaces older waiting ones; the running one is not cancelled). Keep the `branch/<slug>/` paths (never change `pages.prefix`): each build is an installable PWA whose scope and cache names are its folder. Pages source: "GitHub Actions"; the `github-pages` environment only needs `main`. `PAGES_LOCAL=1 bun run pages:build` previews locally (local branches, the checked-out one from the working tree).
- Release details beyond the core: the `package` job packs both builds once; the GitHub `.vsix` goes to the GitHub Release (the GitHub build checks GitHub Releases for updates and ignores pre-releases, `extension/src/updates.ts`), the `-marketplace` one to the stores. Open VSX's first publish uses a one-time `OVSX_PAT` secret. Before 1.0.0, `feat!` raises only the minor version. The root `package.json` version is the product version for the web app, the extension and the desktop app.
- `sync-dev` (in `release.yml`) brings `dev` up to date after every push to `main`: a fast-forward, or a `chore: merge main into dev` merge commit, pushed with the `sync-dev` deploy key (secret `SYNC_DEV_KEY`). A conflict fails the job; then open a `main` → `dev` pull request.

### Architecture

- `src/main.ts`: app shell. Modes (preview/edit/split) live in `#app[data-mode]`; also file commands, global shortcuts and drag and drop. The draft (localStorage, written from `updateTitle`) only brings back unsaved changes; a single file's handle is kept in IndexedDB (`setDraftHandle`) so `reattachDraft` links them to their file again.
- `src/editor/`: CodeMirror 6 setup, formatting helpers (wrap-on-type, smart URL paste), and Lezer extensions for extended syntax.
- `src/preview/pipeline.ts`: unified pipeline. Order matters:
  remark-parse → frontmatter → gfm (`singleTilde: false`) → math → definition lists → directive → containers → emoji hits (records `:shortcode:` positions) → gemoji (`remarkGemoji.ts`) → alerts → inline extensions → heading ids (`{#id}`) → remark-rehype → rehype-raw → source lines (`data-line`) → slug → **sanitize**. Math leaves the pipeline as `code.math-inline` / `pre > code.math-display`; the preview renders it with KaTeX afterwards (so its output skips the allowlist).
- Sanitize allowlist: use the `allow(tag, attrs, classes)` helper. It merges class names into the single `className` rule that hast-util-sanitize honours. `src` also accepts `data:` (pasted images); `href` does not.
- Every custom syntax node carries `data-syntax="…"` (highlight, subscript, superscript, strike-single, wikilink, wikiembed, container) and alerts carry `data-alert-source` (github/obsidian). These exist to feed the compatibility analyzer.
- `src/preview/enhance.ts`: post-render DOM work: alert icons/folding, lazy KaTeX (`math.ts`), lazy Shiki highlighting (`highlight.ts`), lazy Mermaid (`mermaid.ts`) with pan/zoom. Async results apply only if the node is still connected, and are cached for flicker-free re-renders.
- `src/compat/`: compatibility analyzer. `detect.ts` walks the mdast the preview already parsed (`renderDocument` returns it; parsing dominates the cost), `rules.ts` holds the matrix (a rule can depend on the hit detail, e.g. HTML tag or container kind), `fixes.ts` holds pure `(hit, source) => change` fixes applied in passes.
- `src/outline/`: outline panel and TOC. Headings come from `renderDocument().headings`, recorded by `rehypeHeadings` right after rehype-slug, so ids always match the preview. Reuse them instead of slugifying again.
- `src/links/`: link model (`collectLinks` over the shared mdast), completion, and validation (`validate.ts` is pure; `lint.ts` pushes its issues as CodeMirror diagnostics after each idle analysis). Completion sources are Markdown language data (`markdownLanguage.data.of`), so they run alongside the default ones.
- `src/workspace/`: folders. Everything goes through `WorkspaceHost` (`host.ts`; `BrowserHost` over the File System Access API, `VsCodeHost` in `src/vscode/host.ts` over messages to the extension (`extension/src/folder.ts`), `MemoryHost` for tests); hosts share `listFolder`. In VS Code, links open through the extension (`open`/`reveal` messages) and the index worker is inlined (`src/vscode/worker.ts`). Paths are workspace-relative with `/` (`paths.ts` resolves links and wiki links, pure). The open document has `current.path` when it belongs to the folder; saving compares the file's modification time first. In dev builds `window.__studio.openFolder(handle)` opens a folder without the picker (browser tests use an origin-private folder from `navigator.storage.getDirectory()`).
- Workspace index (`src/workspace/index.ts`): every note's headings and links, parsed in a Web Worker (`indexWorker.ts`) and cached by modification time; the open document's entry comes from the editor (`setOpen`) after each idle analysis. `checks.ts` (link checks across files) and the completion sources read it.
- Renames (`src/workspace/rewrite.ts`, pure): `rewriteHeadingLinks` and `rewriteForMove` return text changes for one document. `main.ts` applies the open document's changes through the editor (one undo step) and writes the others through the host. Moving a folder copies the listed files, then removes the old folders only if empty (`remove(path, {onlyIfEmpty})`), so files the listing skips are never lost.
- `src/export/`: export copies the rendered preview after `Preview.settled()` (KaTeX, Shiki, Mermaid and images done), strips app state (`cleanContent`), swaps KaTeX for its MathML, embeds images, and keeps only the CSS rules that match the copy (`css.ts`), with `prefers-color-scheme` pinned. Ctrl+P prints a light export in a hidden iframe, so a dark theme never reaches paper.
- PWA: `public/manifest.webmanifest` (relative scope, so each Pages branch installs on its own; `file_handlers` for `.md`, received through `launchQueue` in `main.ts`). The service worker is generated by the plugin in `vite.config.ts` from `src/pwa/serviceWorker.ts` and registered only in production builds. Icons in `public/` are rendered from `favicon.svg`.
- VS Code extension (`extension/`; plan in `docs/vscode-extension-plan.md`): `extension/package.json` is the manifest template, `extension/src/extension.ts` the extension host side (bundled with `vp pack` to CommonJS), and the webview runs the app from `src/vscode/` (built with `extension/webview.config.ts` into the package's `webview/`). `scripts/build-extension.ts` (the template's) assembles `dist-extension/unpacked` with the product version, checks the identity against `template/project.json` and packs `dist-extension/markdown-studio-<version>.vsix`; `--marketplace` packs the Marketplace/Open VSX build (`…-marketplace.vsix`), which leaves updates and other versions to VS Code's gallery, while the default GitHub build checks GitHub Releases and lists them (`extension/src/updates.ts`). How the two manifests differ is MS's own hook, `scripts/distribution.ts` (the template's github-updates module). `extension/src/html.ts` adds the `<base>`, CSP and script nonce to the built page. Store listing: `extension/README.md` is the store page (not the repo README); its images are PNGs in `extension/store/`, linked absolutely from raw.githubusercontent.com on `dev` (the published store page of v0.11.0 and earlier links `vscode/store/` on `dev`, so copies of the three screenshots stay there until a release with the new links is out; then delete `vscode/`) so they stay out of the `.vsix`, along with the 256 px `icon.png` rendered from `favicon.svg`; regenerate all of them with `bun run build:extension && bun extension/store/capture.ts`.
- `src/platform.ts`: browser or VS Code webview (`inVsCode`, `vscode` API). In VS Code, `main.ts` takes the document from the extension (`receiveDocument`), skips drafts, the file menu, folders, the service worker and its window-wide shortcuts. Edits go back through `DocumentSync` (`src/vscode/sync.ts`): one minimal edit in flight, tagged with id and version; changes from VS Code merge with unconfirmed local edits. Undo/redo keys run VS Code's. Text crosses the protocol with `\n` line endings; the extension converts offsets (`lineColumn`) and line endings.
- `src/ui/sidePanel.ts`: the left panel's tabs (files, outline, links: backlinks and unlinked mentions); `#app[data-side]` reserves its column on wide screens.
- `src/theme.ts`: the colour scheme (`currentScheme`, `onSchemeChange`). In VS Code it follows the theme from the body class by pinning the stylesheets' `prefers-color-scheme` rules; code that reads CSS rules (export) wraps itself in `withSystemMedia`. Don't call `matchMedia("(prefers-color-scheme…)")` directly.
- `src/sync/scroll.ts`: position is exchanged as fractional 1-based source lines via `data-line` anchors. This powers mode switching and split-view sync.

### Roadmap

1. ~~Core loop~~
2. ~~Rich syntax~~
3. ~~Extended syntax~~
4. ~~Platform Compatibility Analyzer~~ (`src/compat/`; plan in `docs/compat-analyzer-plan.md`). `rules.ts` is the source of truth for the matrix; re-verify it against each platform's docs and bump `verifiedAt` when changing it.
5. ~~UX polish~~ (plan and notes in `docs/ux-polish-plan.md`): outline/TOC, link IntelliSense, live link validation, slash commands, table assistant, image paste.
6. ~~Workspace~~ (`src/workspace/`, `src/export/`, `src/pwa/`; plan and notes in `docs/workspace-plan.md`): open a folder through the File System Access API (`showDirectoryPicker`), behind a `WorkspaceHost` interface that steps 7 and 8 implement too. File tree, following wiki/relative links, relative images, path completion and link checks across files, backlinks, heading and file rename, `{#id}` heading ids, HTML/PDF export, installable PWA with `.md` file handling. Single-file mode stays for Firefox and Safari.
7. ~~VS Code extension~~ (`extension/`, `src/vscode/`; plan and notes in `docs/vscode-extension-plan.md`): custom editor with two-way sync, folder access, Problems panel, export and a built-in update check. Real-VS Code checks are listed in the plan's Testing section.
8. ~~Desktop shell (Tauri)~~: dropped (2026-12-18). The installed PWA and the VS Code extension cover it, and the desktop builds made CI slow and flaky (macOS runners).

### Gotchas

- The page's up-front JavaScript has a budget (`ENTRY_BUDGET_KB` in `vite.config.ts`; the build warns past it). Code most documents don't need loads lazily: KaTeX (`src/preview/math.ts`), the emoji table (`src/preview/emoji.ts`: the main thread loads it through `emojiLoad.ts` only for documents with `:shortcode:`s and renders again; the index worker provides it statically, since an inline worker cannot load chunks; tests that need it call `provideEmoji`), Shiki and Mermaid. One KaTeX version for everything (`overrides` in `package.json`), so the stylesheet always matches the markup.
- `src/preview/parse.ts` holds the parse half of the pipeline and must stay DOM-free: the index worker imports it. Vite pre-bundles dependencies for the browser, so the worker gets micromark's DOM build of `decode-named-character-reference`; `workerShim.ts` provides the `document` it needs.

- Single-tilde `~x~` means subscript without spaces and strikethrough with spaces (GitHub renders both as strikethrough). The analyzer should flag this.
- Text/leaf directives (`:name`, `::name`) are restored to source text; only `:::` containers change meaning. `::: kind Title` is normalised to `:::kind[Title]` before parsing (line count preserved).
- Relative links never navigate the app: the preview hands them to `followHref` in `main.ts`, which opens them from the workspace (nothing happens without a folder). Images resolve through `Preview.resolveImage`, which may return a promise; the `<img>` has no `src` until it settles.
