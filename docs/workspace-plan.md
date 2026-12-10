# Workspace: implementation plan

Roadmap item 6 in `CLAUDE.md`: open a folder instead of a single file, and build what step 5 left out for lack of folder access. Everything runs in the browser (Chrome and Edge) and as an installable PWA, with no desktop runtime. The VS Code extension (step 7, `VsCodeHost`) and the Tauri shell (step 8, `docs/tauri-plan.md`) plug in behind the same interface.

## Delivery

One feature per branch and pull request, each branched from the previous one, as in step 5:

| #   | Branch                     | Depends on                     |
| :-- | :------------------------- | :----------------------------- |
| 1   | `feature/workspace-folder` | (this plan)                    |
| 2   | `feature/workspace-links`  | the folder from 1              |
| 3   | `feature/workspace-checks` | the file index from 1, links 2 |
| 4   | `feature/heading-ids`      | (none; ordered before 5 and 6) |
| 5   | `feature/backlinks`        | the workspace index from 3     |
| 6   | `feature/heading-rename`   | the index from 3, custom ids 4 |
| 7   | `feature/export`           | (none)                         |
| 8   | `feature/pwa`              | (none; last, so it caches all) |

Then a `dev` → `main` release (v0.6.0).

## Shared foundation: the workspace host

`src/workspace/host.ts` defines what the app needs from a folder, and nothing else talks to the file system:

```ts
interface WorkspaceHost {
  readonly name: string; // folder name, shown in the tree
  list(): Promise<string[]>; // every file, as workspace-relative POSIX paths
  read(path: string): Promise<string>;
  readBlob(path: string): Promise<Blob>; // images for the preview
  write(path: string, content: string | Blob): Promise<void>;
  stat(path: string): Promise<{ modified: number } | null>; // null: missing
}
```

- **Browser implementation:** `showDirectoryPicker()` (File System Access API, Chromium only). The directory handle is kept in IndexedDB, so the folder reopens on the next visit after one permission prompt (Chrome can also remember "Allow on every visit").
- **Other hosts:** VS Code implements it with `workspace.fs` over webview messages (`src/vscode/host.ts`, step 7); the desktop app (step 8) reuses `BrowserHost`, over File System Access handles it implements with `plugin-fs` (`src/tauri/fsAccess.ts`), and watches the folder instead of checking on focus.
- **Single-file mode stays.** Without a folder, or in Firefox and Safari, the app works exactly as today.
- **Paths:** all paths are workspace-relative with `/`. Pure functions in `src/workspace/paths.ts` resolve a link from the current document (`../a/b.md#x`), refuse to leave the folder, and decode `%20` and `<…>` destinations. Unit tested.
- **Skipped folders:** `.git`, `node_modules` and other dot-folders are not listed. Above 5,000 files the scan stops and says so.
- **No file watching in the browser.** The list is refreshed when the window regains focus. Before saving, the file's modification time is compared with the time it was read; if another program changed it, the app asks before overwriting.

### The workspace index

Link checks, backlinks and heading rename need to know the headings and links of every Markdown file, not just the open one.

- `src/workspace/index.ts` keeps, per Markdown file: headings (`{depth, text, id}`) and outgoing links (target path, anchor, source range). It reuses `parseMarkdown()` and `collectLinks()`, so ids match the preview exactly.
- Indexing runs in a Web Worker (the remark half of the pipeline has no DOM) and is cached by modification time, so only changed files are parsed again.
- The open document is indexed from the editor on every change, not from disk.

## 1. Folder and file tree

- **Open Folder** (Ctrl+Shift+Alt+O, and a button next to Open) shows a file tree panel on the left. The outline moves to a second tab in the same panel, so both never compete for the column.
- The tree shows Markdown files and folders; other files appear dimmed, and images can be dragged into the editor.
- Clicking a file opens it. Unsaved changes ask first (save, discard, cancel). The window title and file chip show the workspace-relative path.
- New file and new folder from the tree's context menu; rename and delete wait for link updates (item 6) to avoid breaking links silently.
- Recently opened folders and files are listed under the Open button.

## 2. Following links, relative images

- **Preview:** clicking a relative link (`[x](notes/a.md#intro)`, `[[Page]]`, `[[Page#Heading]]`) opens the file and jumps to the heading. Links to non-Markdown files open in a new tab from a blob URL. Back and forward (Alt+Left / Alt+Right and mouse buttons) move through the files visited.
- **Editor:** Ctrl+click on a link does the same.
- **Wiki links** resolve like Obsidian: an exact path first, then the shortest path ending in `Page.md`, case-insensitively. A link that resolves to nothing offers to create the file.
- **Relative images** in the preview (`![](img/a.png)`, `<img src>`, `![[a.png]]`) are read from the folder and shown through blob URLs, revoked when they leave the document. This replaces step 5's session-only memory for pasted images.
- **Image paste** in a workspace saves the image next to the document without a dialog (`image-YYYYMMDD-HHMMSS.png`, or into an `assets/` folder if the document's folder already has one).

## 3. Path completion and link checks across files

Completion (added to the step 5 sources):

| Typed                 | Suggests                                           |
| :-------------------- | :------------------------------------------------- |
| `](`, `![](`, `src="` | files and folders relative to the current document |
| `](other.md#`         | headings of `other.md`                             |
| `[[`                  | every Markdown file by name (shortest unique path) |
| `[[Page#`             | headings of `Page.md`                              |

Validation (added to the step 5 checks, same diagnostics and fixes):

| Check                                           | Severity | Action                          |
| :---------------------------------------------- | :------- | :------------------------------ |
| Relative link or image to a missing file        | error    | change to the closest file path |
| `file.md#anchor` with no such heading in `file` | error    | change to the closest heading   |
| `[[Page]]` that resolves to no file             | warning  | create the file                 |
| `[[Page]]` that matches several files           | warning  | use the full path               |

External URLs are still not fetched. Without a folder the step 5 behaviour is unchanged.

## 4. Custom heading ids (`{#id}`)

- `## Title {#custom}` sets the heading's id and removes the braces from the text, in the preview, the outline, completion and link checks.
- Analyzer feature `heading-id-attr` (now in `rules.ts` and the analyzer plan's matrix). Support has to be re-verified against each platform's docs before it goes into `rules.ts`; from memory, Pandoc and VitePress support it and GitHub shows the braces as text.
- Fix for platforms without it: remove the attribute and put `<a id="custom"></a>` before the heading text, so existing links keep working.

## 5. Backlinks

- A **Backlinks** tab in the side panel lists every place in the workspace that links to the open file (Markdown links and wiki links), grouped by file, with the line as context. Clicking one opens that file at the link.
- Links to a specific heading show under that heading.
- Also counts mentions of the file name that are not links ("unlinked mentions"), with a button to turn one into a wiki link.

## 6. Rename heading, rename file

- **Rename heading** (F2 on a heading line): changes the heading text and updates every link to its old id, in this document and, with a workspace, in other files. A preview lists all the changes before anything is written. Headings with a custom `{#id}` keep their id, so no links change.
- **Rename and move files** from the tree, updating relative links and wiki links pointing at them, with the same preview. Delete asks first and lists the links that would break.
- Other files are written through the host with the modification-time check from the foundation; the open document changes through the editor, so Ctrl+Z undoes it there.

## 7. Export

- **HTML:** one self-contained file. Theme CSS, KaTeX CSS and fonts, Shiki colours and Mermaid diagrams (as SVG) are inlined, images are embedded as data URIs, and scripts are left out.
- **PDF:** the browser's print dialog with a print stylesheet (no toolbar or editor, page breaks avoided inside code, tables and diagrams). Ctrl+P prints the preview.
- **Copy as HTML** for pasting into email and documents.
- Optional "Fix all for …" before export, using the analyzer's fixes on a copy, so the file on disk is unchanged.

## 8. Installable app (PWA)

- A web app manifest and a service worker that caches the built files, so the app installs from Chrome or Edge and works offline.
- **File handling:** the installed app registers for `.md` and `.markdown`, so files open in it from Explorer (`launchQueue`).
- Paths are relative, so each branch preview on GitHub Pages installs as its own app.
- No new runtime dependency: the service worker is generated at build time from Vite's manifest.

## Browser limits

- Folder access needs Chrome or Edge. Firefox and Safari keep single-file mode, and the Open Folder button explains why.
- The browser asks for permission again in each new session unless "Allow on every visit" is chosen.
- No file watching; changes made by other programs are picked up on focus.

## Testing

- Unit tests for every pure part: path resolution, wiki link resolution, the index, completion contexts, each new check and its fix, `{#id}` parsing, link rewriting for renames, the export HTML.
- An in-memory `WorkspaceHost` for tests, so nothing needs a real folder.
- Each PR is checked by hand in Chrome against a test folder before it is pushed. The PWA is checked by installing it from the `dev` preview.

## Implementation notes (shipped)

What changed from the plan while building it:

- **The host interface grew.** `list()` returns `{ files, folders, truncated }` (the tree shows empty folders, and the 5,000-file cap is reported), and the host gained `remove(path, { onlyIfEmpty })` and `createFolder(path)` for the tree's new file, new folder, rename, move and delete. `MemoryHost` implements all of it for tests.
- **The index worker needs a shim.** The parse half of the pipeline moved to `src/preview/parse.ts`, which stays DOM-free so the index worker can run it. Vite pre-bundles micromark's browser build of `decode-named-character-reference`, which uses `document`; `workerShim.ts` provides a minimal one backed by `character-entities`.
- **Backlinks are not grouped by heading.** Each backlink shows the heading it links to as a badge, which reads better in a narrow panel.
- **Moving a folder copies, then cleans up.** There is no rename in the File System Access API. The listed files are copied (with their links rewritten) and the old folders are removed only once empty, so files the listing skips (`.git`, hidden folders) are never lost. Delete removes a folder with everything in it, after a confirmation that lists the links that would break.
- **Export uses MathML for math.** Inlining KaTeX's fonts would add about 300 KB to every file; the MathML KaTeX already emits renders natively in current browsers. Only the CSS rules that match the exported content are kept, and the colour scheme is pinned to the one on screen.
- **Printing goes through a hidden frame.** Ctrl+P prints a light export, so a dark theme never reaches paper. Mermaid diagrams keep the colours they were rendered in.
- **The service worker comes from a small build plugin** (in `vite.config.ts`) using Rolldown's bundle information rather than Vite's manifest file: it precaches the page, the entry chunk with its static imports, CSS and the public files, then (still during install, best-effort, six at a time) every lazy file: Shiki grammars, Mermaid, KaTeX and its `.woff2` fonts, the emoji table, the index worker (about 17 MB on disk, 4 MB to download). So the installed app works fully offline without each feature having been used online first. An update copies files an older version already cached (content-hashed names) and downloads only what changed. Lookups ignore `Vary`: `vite preview` sends `Vary: Origin` and module scripts carry an `Origin` header, which made every cached script miss offline (fixed after v0.9.0). A new version installs in the background and then waits until the old tabs close; the page tells the user (`src/pwa/updates.ts`, `updateNotice.ts`: "A new version of Markdown Studio is ready" with **Reload**, which asks the waiting worker to take over and reloads; other open windows then say they still run the old version). Taking over early keeps the old cache until the next update, for those windows, and lookups try the current cache first. Open windows ask for a new version hourly. `@types/node` is a dev dependency for the config only.
- **Deferred:** "Fix all for …" before export, and a message in Firefox and Safari explaining why Open Folder is missing (the command is hidden there).
