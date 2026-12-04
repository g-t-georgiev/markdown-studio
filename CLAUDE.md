# Markdown Studio: notes for Claude

Standalone Markdown editor and previewer: VS Code-grade editing, the richest practical Markdown dialect support, and (next) a live Platform Compatibility Analyzer. The full product spec is in the claude.ai project "Markdown preview + editor".

## Stack and commands

- **Vite+** (`vp`): dev server, Rolldown build, Oxlint, Oxfmt, Vitest. **Bun** is the package manager and runtime. TypeScript is strict with `erasableSyntaxOnly`, so no parameter properties and no enums.
- `bun install`, `bun run dev`, `bun run check` (format + lint + type-check; must pass before committing), `bunx vp test run` (Vitest, once; `bun run test` watches), `bun run build:web`, `bun run build:extension` (packs the VS Code extension into `vscode/`), `bun run test:vscode` (Mocha host tests in `vscode/test/host/*.host.ts`, run in a downloaded VS Code in `.vscode-test/`), `bun run test:smoke` (`vscode/test/smoke/`: real input over the DevTools protocol, three themes, screenshots in `test-results/vscode-smoke/`).
- Imports must come from `vite-plus` (enforced by lint), e.g. `import { defineConfig } from "vite-plus"`. Tests use `vite-plus/test`.

## Branching, commits and reviews

- `main`: production/release. `dev`: integration (on the remote). Both change only through pull requests.
- Flow: branch from `dev` → open a PR into `dev` → merge (merge commit) → delete the branch. When `dev` is ready, a PR from `dev` into `main` releases it.
- Branch names follow [Conventional Branch](https://conventional-branch.github.io): `feature/`, `fix/` (or `bugfix/`), `hotfix/`, `release/`, `chore/`, then a short lowercase-hyphenated description (`feature/compat-analyzer`, `fix/scroll-sync-jump`). No `polish/`: use `feature/` or `chore/`.
- Commits follow [Conventional Commits 1.0.0](https://www.conventionalcommits.org): `type(scope): description` (imperative, lowercase, no period, ≤ 72 chars), then a short bullet body. Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Scopes in use: `preview`, `editor`, `syntax`, `compat`, `ui`, `sync`, `files`, `workspace`, `export`, `pwa`, `vscode`, `desktop`, `pages`, `ci`, `skills`.
- Review comments follow [Conventional Comments](https://conventionalcomments.org) (`issue (blocking): …`, `suggestion (non-blocking): …`).
- Project skills in `.claude/skills` (`conventional-branch`, `conventional-commits`, `conventional-comments`) spell these out.

## CI and branch previews

- `.github/workflows/ci.yml`: check, test and build on every push and PR.
- `.github/workflows/pages.yml`: builds each pushed branch with a relative base into the `gh-pages` branch at `branch/<name with / as ->/`, prunes deleted branches, and writes `branches.json` (`scripts/pages-publish.sh`, which retries a push another run beat it to), then deploys `gh-pages` with `deploy-pages` from the run whose publish is still the newest after 30 s (others skip; deploys queue, none is cancelled) (Pages source: "GitHub Actions"; the `github-pages` environment allows every branch). The landing page source is `pages/index.html`. A branch only deploys once it contains the workflow. A manual run builds the branch it runs on.
- `.github/workflows/release.yml`: on a `vX.Y.Z` tag, checks the tag equals `package.json`'s version and is higher than the last release (`scripts/release.ts check`), then attaches the `.vsix` to a GitHub Release.
- **Every release PR bumps the version** with `bun run release:version <x.y.z>` (minor for features, patch for fixes). The root `package.json` version is the product version for the web app and the extension. Never change the extension's `publisher` or `name` in `vscode/package.json` (`g-t-georgiev.markdown-studio`): a new identity installs as a separate extension instead of updating the old one (`scripts/versions.test.ts` guards it).
- `.github/workflows/sync-dev.yml`: after every push to `main` (a release), fast-forwards `dev` to `main` so `dev` is never "behind main", then starts the `dev` preview build. If `dev` has diverged (e.g. after a hotfix) it fails instead of merging; then open a `main` → `dev` PR.

## Architecture

- `src/main.ts`: app shell. Modes (preview/edit/split) live in `#app[data-mode]`; also file commands, global shortcuts and drag and drop. The draft (localStorage, written from `updateTitle`) only brings back unsaved changes; a single file's handle is kept in IndexedDB (`setDraftHandle`) so `reattachDraft` links them to their file again.
- `src/editor/`: CodeMirror 6 setup, formatting helpers (wrap-on-type, smart URL paste), and Lezer extensions for extended syntax.
- `src/preview/pipeline.ts`: unified pipeline. Order matters:
  remark-parse → frontmatter → gfm (`singleTilde: false`) → math → definition lists → directive → containers → emoji hits (records `:shortcode:` positions) → gemoji → alerts → inline extensions → heading ids (`{#id}`) → remark-rehype → rehype-raw → source lines (`data-line`) → slug → **sanitize** → KaTeX (after sanitize on purpose).
- Sanitize allowlist: use the `allow(tag, attrs, classes)` helper. It merges class names into the single `className` rule that hast-util-sanitize honours. `src` also accepts `data:` (pasted images); `href` does not.
- Every custom syntax node carries `data-syntax="…"` (highlight, subscript, superscript, strike-single, wikilink, wikiembed, container) and alerts carry `data-alert-source` (github/obsidian). These exist to feed the compatibility analyzer.
- `src/preview/enhance.ts`: post-render DOM work: alert icons/folding, lazy Shiki highlighting (`highlight.ts`), lazy Mermaid (`mermaid.ts`) with pan/zoom. Async results apply only if the node is still connected, and are cached for flicker-free re-renders.
- `src/compat/`: compatibility analyzer. `detect.ts` walks the mdast the preview already parsed (`renderDocument` returns it; parsing dominates the cost), `rules.ts` holds the matrix (a rule can depend on the hit detail, e.g. HTML tag or container kind), `fixes.ts` holds pure `(hit, source) => change` fixes applied in passes.
- `src/outline/`: outline panel and TOC. Headings come from `renderDocument().headings`, recorded by `rehypeHeadings` right after rehype-slug, so ids always match the preview. Reuse them instead of slugifying again.
- `src/links/`: link model (`collectLinks` over the shared mdast), completion, and validation (`validate.ts` is pure; `lint.ts` pushes its issues as CodeMirror diagnostics after each idle analysis). Completion sources are Markdown language data (`markdownLanguage.data.of`), so they run alongside the default ones.
- `src/workspace/`: folders. Everything goes through `WorkspaceHost` (`host.ts`; `BrowserHost` over the File System Access API, `VsCodeHost` in `src/vscode/host.ts` over messages to the extension (`vscode/src/folder.ts`), `MemoryHost` for tests), so Tauri can supply its own; hosts share `listFolder`. In VS Code, links open through the extension (`open`/`reveal` messages) and the index worker is inlined (`src/vscode/worker.ts`). Paths are workspace-relative with `/` (`paths.ts` resolves links and wiki links, pure). The open document has `current.path` when it belongs to the folder; saving compares the file's modification time first. In dev builds `window.__studio.openFolder(handle)` opens a folder without the picker (browser tests use an origin-private folder from `navigator.storage.getDirectory()`).
- Workspace index (`src/workspace/index.ts`): every note's headings and links, parsed in a Web Worker (`indexWorker.ts`) and cached by modification time; the open document's entry comes from the editor (`setOpen`) after each idle analysis. `checks.ts` (link checks across files) and the completion sources read it.
- Renames (`src/workspace/rewrite.ts`, pure): `rewriteHeadingLinks` and `rewriteForMove` return text changes for one document. `main.ts` applies the open document's changes through the editor (one undo step) and writes the others through the host. Moving a folder copies the listed files, then removes the old folders only if empty (`remove(path, {onlyIfEmpty})`), so files the listing skips are never lost.
- `src/export/`: export copies the rendered preview after `Preview.settled()` (Shiki, Mermaid and images done), strips app state (`cleanContent`), swaps KaTeX for its MathML, embeds images, and keeps only the CSS rules that match the copy (`css.ts`), with `prefers-color-scheme` pinned. Ctrl+P prints a light export in a hidden iframe, so a dark theme never reaches paper.
- PWA: `public/manifest.webmanifest` (relative scope, so each Pages branch installs on its own; `file_handlers` for `.md`, received through `launchQueue` in `main.ts`). The service worker is generated by the plugin in `vite.config.ts` from `src/pwa/serviceWorker.ts` and registered only in production builds. Icons in `public/` are rendered from `favicon.svg`.
- VS Code extension (`vscode/`; plan in `docs/vscode-extension-plan.md`): `vscode/package.json` is the manifest template, `vscode/src/extension.ts` the extension host side (bundled with `vp pack` to CommonJS), and the webview runs the app from `src/vscode/` (built with `vscode/vite.webview.config.ts`). `scripts/vsix.ts` assembles `vscode/out` with the product version and packs it. `vscode/src/html.ts` adds the `<base>`, CSP and script nonce to the built page.
- `src-tauri/`: the desktop shell (Tauri 2; plan in `docs/tauri-plan.md`). `tauri.conf.json` takes the version from the root `package.json`; its `identifier` (`io.github.g-t-georgiev.markdown-studio`) never changes (`scripts/versions.test.ts`). `bun run tauri dev` / `bun run build:desktop` need Rust; `.github/workflows/desktop.yml` builds the installers on Windows, macOS and Linux.
- `src/platform.ts`: browser, VS Code webview or desktop app (`inVsCode`, `vscode` API, `inTauri`). In VS Code, `main.ts` takes the document from the extension (`receiveDocument`), skips drafts, the file menu, folders, the service worker and its window-wide shortcuts. Edits go back through `DocumentSync` (`src/vscode/sync.ts`): one minimal edit in flight, tagged with id and version; changes from VS Code merge with unconfirmed local edits. Undo/redo keys run VS Code's. Text crosses the protocol with `\n` line endings; the extension converts offsets (`lineColumn`) and line endings.
- `src/ui/sidePanel.ts`: the left panel's tabs (files, outline, links: backlinks and unlinked mentions); `#app[data-side]` reserves its column on wide screens.
- `src/theme.ts`: the colour scheme (`currentScheme`, `onSchemeChange`). In VS Code it follows the theme from the body class by pinning the stylesheets' `prefers-color-scheme` rules; code that reads CSS rules (export) wraps itself in `withSystemMedia`. Don't call `matchMedia("(prefers-color-scheme…)")` directly.
- `src/sync/scroll.ts`: position is exchanged as fractional 1-based source lines via `data-line` anchors. This powers mode switching and split-view sync.

## Roadmap

1. ~~Core loop~~
2. ~~Rich syntax~~
3. ~~Extended syntax~~
4. ~~Platform Compatibility Analyzer~~ (`src/compat/`; plan in `docs/compat-analyzer-plan.md`). `rules.ts` is the source of truth for the matrix; re-verify it against each platform's docs and bump `verifiedAt` when changing it.
5. ~~UX polish~~ (plan and notes in `docs/ux-polish-plan.md`): outline/TOC, link IntelliSense, live link validation, slash commands, table assistant, image paste.
6. ~~Workspace~~ (`src/workspace/`, `src/export/`, `src/pwa/`; plan and notes in `docs/workspace-plan.md`): open a folder through the File System Access API (`showDirectoryPicker`), behind a `WorkspaceHost` interface that steps 7 and 8 implement too. File tree, following wiki/relative links, relative images, path completion and link checks across files, backlinks, heading and file rename, `{#id}` heading ids, HTML/PDF export, installable PWA with `.md` file handling. Single-file mode stays for Firefox and Safari.
7. ~~VS Code extension~~ (`vscode/`, `src/vscode/`; plan and notes in `docs/vscode-extension-plan.md`): custom editor with two-way sync, folder access, Problems panel, export and a built-in update check. Real-VS Code checks are listed in the plan's Testing section.
8. **Desktop shell (Tauri)** (next; plan in `docs/tauri-plan.md`): a thin shell over the same app, with `plugin-fs` implementing `WorkspaceHost`. The work PC cannot install Rust or the C++ build tools: write and unit-test the TypeScript side there (`mockIPC`), let CI compile `src-tauri/` and build the installers, and run the app on the user's personal PC.

## Gotchas

- `src/preview/parse.ts` holds the parse half of the pipeline and must stay DOM-free: the index worker imports it. KaTeX (via `hast-util-from-html-isomorphic`) creates a `DOMParser` when loaded, so it stays in `pipeline.ts`. Vite pre-bundles dependencies for the browser, so the worker gets micromark's DOM build of `decode-named-character-reference`; `workerShim.ts` provides the `document` it needs.

- Single-tilde `~x~` means subscript without spaces and strikethrough with spaces (GitHub renders both as strikethrough). The analyzer should flag this.
- Text/leaf directives (`:name`, `::name`) are restored to source text; only `:::` containers change meaning. `::: kind Title` is normalised to `:::kind[Title]` before parsing (line count preserved).
- Relative links never navigate the app: the preview hands them to `followHref` in `main.ts`, which opens them from the workspace (nothing happens without a folder). Images resolve through `Preview.resolveImage`, which may return a promise; the `<img>` has no `src` until it settles.
