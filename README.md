# Markdown Studio

A standalone Markdown editor and previewer with VS Code-grade editing, the richest practical Markdown dialect support, and a live **Platform Compatibility Analyzer** that tells you where your document will render correctly (GitHub, VS Code, Obsidian, GitLab, Pandoc, CommonMark).

## Stack

| Layer                     | Choice                                                                                                                                                                |
| :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Toolchain                 | [Vite+](https://viteplus.dev) (`vp`: dev server, Rolldown build, Oxlint, Oxfmt, Vitest)                                                                               |
| Runtime / package manager | [Bun](https://bun.sh)                                                                                                                                                 |
| Language                  | TypeScript (strict, erasable syntax only)                                                                                                                             |
| Editor                    | CodeMirror 6 (`@codemirror/lang-markdown` + nested code-block languages)                                                                                              |
| Rendering                 | unified: remark-parse → frontmatter → gfm → math → gemoji → alerts → remark-rehype → rehype-raw → slug → sanitize; KaTeX, Shiki and Mermaid run lazily in the preview |

## Branching and conventions

- `main`: production/release branch; `dev`: integration branch
- Work happens on short-lived branches from `dev`, named per [Conventional Branch](https://conventional-branch.github.io) (`feature/…`, `fix/…`, `hotfix/…`, `release/…`, `chore/…`), merged back into `dev` through a pull request
- `dev` is released to `main` through a pull request
- Commits follow [Conventional Commits](https://www.conventionalcommits.org); review comments follow [Conventional Comments](https://conventionalcomments.org)

## CI and previews

Every push and pull request runs format, lint, type-check, tests, a build, and the VS Code extension's host tests in a downloaded VS Code. Every branch is also built to GitHub Pages; the landing page lists the active branches with their latest commit and links to each build. After a release (`dev` merged into `main`), `dev` is fast-forwarded to `main` automatically.

## Getting started

Requires [Bun](https://bun.sh) (`powershell -c "irm bun.sh/install.ps1 | iex"` on Windows).

```sh
bun install
bun run dev              # vp dev   → http://localhost:5173
bun run check            # vp check → format + lint + type-check
bun run test             # vp test   → Vitest in watch mode (bunx vp test run for a single run)
bun run build:web        # tsc && vp build
bun run build:extension  # VS Code extension → vscode/markdown-studio-<version>.vsix (--marketplace: the Marketplace/Open VSX build)
bun run test:vscode      # extension host tests in a downloaded VS Code
bun run test:smoke       # real-input smoke test in VS Code (screenshots in test-results/)
```

To try the extension: **Extensions: Install from VSIX…** in VS Code, or run it from source with `code --extensionDevelopmentPath=vscode/out` after `bun run build:extension`.

## Versions and releases

`package.json`'s `version` is the product version, shared by the web app and the VS Code extension. Nobody sets it by hand: once `dev` is merged into `main`, [release-please](https://github.com/googleapis/release-please) (in `.github/workflows/release.yml`) keeps a `chore(release): vX.Y.Z` PR open against `main` that raises it from the Conventional Commits since the last release (minor for features, patch for fixes) and adds them to `vscode/CHANGELOG.md`, the extension's changelog. Merging that PR tags `vX.Y.Z` and creates the GitHub Release; the same workflow then checks that the tag matches the version, packs the extension, attaches it to the release and publishes it to the Visual Studio Marketplace and Open VSX.

The extension's identity (`g-t-georgiev.markdown-studio`) never changes, so each new `.vsix` installs as an update of the previous one, with no uninstall step.

Installing the global `vp` CLI is optional (`irm https://vite.plus/ps1 | iex`); the scripts use the project-local copy.

## What works today

- **Floating top-right toggle** for Preview ↔ Edit, plus a Split view button
- **Position-preserving mode switches**: the same source line stays at the top, and the block you were editing flashes when you return to Preview
- **Split view** with two-way scroll sync
- **Interactive preview**: click task checkboxes to update the source, double-click a block to jump to it in the editor, copy buttons on code blocks
- **Editor**: Markdown and code-block syntax highlighting, list, task and blockquote continuation on Enter, auto-closing brackets, wrap-on-type for `* _ \` ~ = ( [ <`, smart URL paste (`[selection](url)`), search, folding, multi-cursor
- **Files**: open, save and save as through the File System Access API (Chromium/Edge), drag and drop. Unsaved changes survive closing the app: the next visit reopens the file with them, still linked to it, so Save writes to the original (after asking if the file changed meanwhile). With nothing unsaved, the app starts with the Welcome document
- **Folders** (Chrome and Edge): **Open Folder** (or drop a folder on the window) shows a file tree in the side panel, next to the outline. Open files from the tree, create files and folders, and drag a file into the editor to link it. Unsaved changes ask Save / Don't save / Cancel; a file changed by another program reloads when you come back (or asks before you overwrite it). The folder reopens on the next visit, and the file menu lists recent folders and files
- **Following links** in a folder: click a relative link or `[[wiki link]]` in the preview (or Ctrl+click it in the editor) to open the file at the linked heading; Alt+Left / Alt+Right and the mouse's back and forward buttons go back and forward. Wiki links resolve like Obsidian (exact path, then the same name anywhere, nearest first); a link to a missing note offers to create it. Relative images and `![[embeds]]` show in the preview, and pasted images are saved next to the document (in its `assets/` folder if it has one)
- **Links across files** in a folder: completion suggests files after `](` and `![](` (paths relative to the document), headings of another file after `](other.md#`, every note after `[[` (images after `![[`) and a note's headings after `[[Note#`. Link checks report missing files, `#anchors` that match no heading in the linked file, and wiki links that match no note (with a fix that creates it) or several. Every note's headings and links are indexed in a background worker and refreshed when files change
- **Backlinks**: the side panel's Links tab lists every note that links to the open one (Markdown or wiki links, with the line and the linked heading); click one to open it at the link. **Unlinked mentions** finds the note's name in other notes as plain text, and **Link** turns a mention into a wiki link
- **Renaming**: F2 on a heading renames it and updates every link to it, in the document and across the folder (after showing which notes change). Right-click a file or folder in the tree (or Shift+F10) to rename or move it, which updates links to it and its own relative links, or to delete it, which lists the links that would break
- **Export**: **Export HTML** saves one self-contained page (only the CSS it uses, images embedded, math as MathML so no fonts are needed, code colours and diagrams included, no scripts) in the colour scheme on screen. **Print or save as PDF** (Ctrl+P) prints a light version of the same page; **Copy as HTML** puts it on the clipboard for email and documents
- **Installable app** (Chrome and Edge): install Markdown Studio from the address bar to get its own window, open `.md` files from the file manager with it, and use it offline (everything, including highlighting, diagrams and math, is cached at install). A new version announces itself with **Reload**
- **Rendering**: CommonMark + GFM (tables, task lists, strikethrough, autolinks, footnotes), YAML/TOML frontmatter, and sanitized raw HTML
- **GitHub alerts** (`> [!NOTE]` and the other four kinds) plus **Obsidian callouts** (custom titles, `[!type]-` / `[!type]+` folding, 25+ type aliases)
- **Math**: inline `$…$` and display `$$…$$` via KaTeX
- **Mermaid diagrams**, theme-aware, with Ctrl+wheel zoom, drag to pan and zoom buttons; Mermaid only loads when a document contains a diagram
- **Syntax-highlighted code blocks** via Shiki (GitHub light/dark themes, grammars loaded on demand, including `diff`)
- **Emoji shortcodes** (`:rocket:`) and GitHub-compatible heading anchors
- **Extended syntax** (Obsidian, Pandoc, VuePress): `==highlight==`, `H~2~O` / `x^2^`, `[[Wiki Links]]` (aliases, `#heading`, `![[embeds]]`), definition lists, `:::` containers (`::: tip Title`, `::: details`) and custom heading ids (`## Title {#id}`, Pandoc and VitePress). The editor highlights all of these too
- **Platform Compatibility Analyzer**: a badge next to the mode toggle shows how many of eight platforms (CommonMark, GFM, GitHub, GitLab, VS Code, Obsidian, Pandoc, VitePress) render the document fully, coloured by the platforms you target. Each platform lists its issues; **Show** highlights them in the editor (`F8` / `Shift+F8` to cycle) and **Fix** rewrites them portably (`==x==` → `<mark>x</mark>`, `[[Page]]` → `[Page](Page.md)`, callouts and containers → GitHub alerts, and more). The rules, with sources and verification dates, live in `src/compat/rules.ts`
- **Outline**: a filterable list of headings that follows the section you are in; click to jump. **Insert TOC** writes a linked table of contents (plain Markdown, so it renders everywhere) and refreshes it when run again
- **Link IntelliSense**: completion for heading anchors after `](#`, link targets already used in the document after `](`, reference labels after `][`, footnotes after `[^`, wiki pages and headings after `[[`, and emoji after `:` plus two letters
- **Live link validation**: anchors that match no heading, references and footnotes without a definition, unused definitions, empty targets and duplicate headings are underlined as you type, with fixes such as "Change to #closest-heading" or "Add a definition"
- **Slash commands**: type `/` at the start of a line (or after a space) for headings, lists, code, tables, alerts, details, math, Mermaid, dividers, a table of contents, front matter, links, images, footnotes and today's date; Tab moves between the placeholders
- **Table assistant**: in a table, Tab / Shift+Tab move between cells (Tab past the last cell adds a row), Enter adds a row (or leaves the table from an empty last row), Shift+Enter adds a line break, Alt+Shift+F aligns the pipes; a floating toolbar inserts and deletes rows and columns and sets column alignment
- **Image paste and drop**: paste or drop an image into the editor. A saved document gets the image saved beside it (the save dialog opens in its folder) and a relative link; otherwise the image is embedded as a `data:` URI in a reference definition at the end of the document. GitHub and GitLab strip embedded images, and the analyzer says so
- Light and dark themes that follow the system setting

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

## Project layout

```
src/
  main.ts               app shell, modes, file commands, shortcuts
  platform.ts           browser, VS Code webview or desktop app
  theme.ts              colour scheme (follows VS Code's theme in the webview)
  editor/setup.ts       CodeMirror 6 configuration and theme
  editor/formatting.ts  wrap-on-type, formatting keymap, smart paste
  editor/slash.ts       the / menu: snippets and commands
  editor/table.ts       GFM table model: parse, format, row and column operations (pure)
  editor/tableAssist.ts table keys and toolbar
  editor/imagePaste.ts  image paste and drop
  files/images.ts       image names, alt text and embedding (pure)
  editor/syntaxExtensions.ts  Lezer parsers so the editor highlights extended syntax
  preview/pipeline.ts   unified pipeline + sanitize schema + source-line mapping
  preview/remarkAlerts.ts GitHub alerts + Obsidian callouts
  preview/remarkInline.ts  ==mark==, ~sub~, ^sup^, [[wiki links]], ![[embeds]]
  preview/remarkContainers.ts  ::: containers (VuePress + directive syntax)
  preview/remarkHeadingIds.ts  ## Title {#id} custom heading ids
  preview/preview.ts    preview DOM, task toggling, copy buttons
  preview/enhance.ts    alert icons/folding, Shiki + Mermaid mounting, diagram pan/zoom
  preview/highlight.ts  lazy Shiki highlighter with cache
  preview/mermaid.ts    lazy, theme-aware Mermaid renderer with cache
  sync/scroll.ts        line-based scroll mapping and split-view sync
  files/fileService.ts  File System Access API with fallbacks
  ui/modeToggle.ts      floating Preview/Edit/Split control
  compat/detect.ts      feature detection on the shared mdast, with source ranges
  compat/rules.ts       per-platform support matrix (sources, verification dates)
  compat/evaluate.ts    per-platform reports and the badge summary
  compat/ui.ts          badge + popover
  compat/highlight.ts   editor decorations and F8 navigation
  compat/fixes.ts       quick fixes
  outline/panel.ts      outline view (filter, keyboard navigation, current section)
  ui/sidePanel.ts       the left panel and its tabs (files, outline, links)
  ui/dialog.ts          modal dialogs (save changes?, names)
  workspace/host.ts     WorkspaceHost: what the app needs from a folder; in-memory host for tests
  workspace/browserHost.ts  WorkspaceHost over the File System Access API
  workspace/paths.ts    workspace paths, link and wiki link resolution (pure)
  workspace/workspace.ts  the open folder and its file list
  workspace/tree.ts     file tree view
  workspace/recent.ts   recent folders and files (IndexedDB)
  workspace/linkAt.ts   the link under the cursor, for Ctrl+click (pure)
  workspace/history.ts  back and forward through linked files
  workspace/indexer.ts  a document's headings and outgoing links, with positions (pure)
  workspace/index.ts    WorkspaceIndex: every note's headings and links, cached by modification time
  workspace/indexWorker.ts  runs the indexer off the main thread (workerShim.ts stands in for document)
  workspace/checks.ts   link checks across files (pure)
  workspace/backlinks.ts  backlinks and unlinked mentions view
  workspace/mentions.ts  unlinked mentions of a note's name (pure)
  workspace/rewrite.ts  link rewrites for heading renames and file moves (pure)
  ui/contextMenu.ts     small floating menu (the tree's right-click menu)
  export/html.ts        HTML export, printing and Copy as HTML
  export/css.ts         picks the CSS rules an export needs (pure)
  export/autoPrint.ts   a page that prints itself once loaded (VS Code, desktop on macOS)
  vscode/webview.ts     the app's entry inside the VS Code webview (protocol.ts: its messages)
  vscode/sync.ts        keeps the webview's text in step with the VS Code document (pure)
  vscode/host.ts        WorkspaceHost over messages to the extension
  vscode/problems.ts    analyzer and link issues as Problems panel entries (pure)
  vscode/worker.ts      the index worker, inlined for the webview
  tauri/fsAccess.ts     the File System Access API for the desktop app (native dialogs, plugin-fs)
  tauri/install.ts      installs it before the rest of the app loads
  tauri/window.ts       desktop window title and the unsaved-changes guard on close
  tauri/watch.ts        watches the open folder in the desktop app
  tauri/open.ts         files opened from the system or dropped on the desktop window
  tauri/system.ts       links, files, printing and the clipboard through the system
  workspace/startWorker.ts  starts the index worker (swapped for vscode/worker.ts in the webview build)
  pwa/serviceWorker.ts  the service worker source, generated at build time (plugin in vite.config.ts)
  preview/parse.ts      the DOM-free parse half of the pipeline (also used by the worker)
  workspace/images.ts   object URLs for the folder's images, for the preview
  outline/toc.ts        table of contents generation and update
  links/model.ts        headings, targets and labels of the latest render
  links/complete.ts     link, reference, footnote, wiki and emoji completion
  links/validate.ts     link checks and their fixes (pure)
  links/lint.ts         CodeMirror diagnostics, gutter and problems panel
  preview/rehypeHeadings.ts  records each heading with the id the preview gave it
pages/index.html        GitHub Pages landing page (branch previews)
src-tauri/              the desktop shell (Tauri 2): config, capabilities, Rust entry, icons
vscode/                 the VS Code extension: manifest, extension host side (src/), tests (test/)
scripts/                packing the extension, versions and releases, publishing branch previews
```

## Roadmap

1. ~~Core loop: editor, preview, floating toggle, scroll sync~~
2. ~~Rich syntax: GitHub alerts, footnotes, KaTeX math, Mermaid, emoji, Shiki highlighting~~
3. ~~Extended syntax: WikiLinks, `==highlight==`, definition lists, `:::` containers, `~sub~` / `^sup^`~~
4. ~~Platform Compatibility Analyzer: an AST walk produces a per-platform report, with click-to-highlight and quick fixes~~
5. ~~UX polish: outline/TOC, link IntelliSense, live link validation, slash commands, table assistant, image paste~~
6. ~~Workspace: open a folder in the browser (file tree, following links, relative images, path completion and link checks across files, backlinks, heading and file rename, `{#id}` heading ids), export to HTML and PDF, and an installable app (PWA)~~
7. ~~VS Code extension: Markdown Studio as a custom editor for `.md` files, with the preview, analyzer and editing features inside VS Code; updates install over the previous version (plan in `docs/vscode-extension-plan.md`)~~
8. Desktop shell (Tauri), in progress: native installers for Windows, macOS and Linux (plan in `docs/tauri-plan.md`)

## License

[MIT](LICENSE)
