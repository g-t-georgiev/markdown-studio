# Desktop shell (Tauri): implementation plan

Roadmap item 8 in `CLAUDE.md`: Markdown Studio as a desktop app for Windows, macOS and Linux. It is a thin shell over the same app: Tauri 2 shows the built web app in the system webview (WebView2, WKWebView, WebKitGTK) and gives it what a browser cannot: the real file system without permission prompts, double-clicking a `.md` file to open it, files and folders that stay open across restarts, and updates that install themselves.

## Where each part is built and tested

The work PC cannot install Rust or the C++ build tools; the personal PC can. The split:

| Part                                                                      | Needs                                                     | Where                                              |
| :------------------------------------------------------------------------ | :-------------------------------------------------------- | :------------------------------------------------- |
| The app side: the desktop file handles, dialogs, file opening, updater UI | TypeScript and the `@tauri-apps/*` packages (Bun)         | Anywhere. Unit tests use an in-memory file system. |
| The Tauri CLI (`tauri icon`, `tauri signer generate`, config checks)      | `@tauri-apps/cli`, an npm package with a prebuilt binary  | Anywhere                                           |
| The Rust shell (`src-tauri/`): written anywhere, compiled by `cargo`      | Rust (rustup), and on Windows the Visual Studio C++ tools | CI (Windows, macOS, Linux runners)                 |
| Running it (`bun run tauri dev`) and the checklist below                  | All of the above, or an installer built by CI             | The personal PC                                    |

CI is the compiler for the work PC: the desktop workflow builds the installers on each push that touches the app or `src-tauri/` and uploads them as artifacts. The Windows NSIS installer installs per user (no admin rights); whether the work PC's policy runs an unsigned installer is checked once in step 1.

## Delivery

One feature per branch and pull request, each branched from the previous one:

| #   | Branch                    | Depends on                  |
| :-- | :------------------------ | :-------------------------- |
| 1   | `feature/tauri-scaffold`  | (this plan)                 |
| 2   | `feature/tauri-platform`  | the shell from 1            |
| 3   | `feature/tauri-workspace` | the platform seam from 2    |
| 4   | `feature/tauri-files`     | opening documents from 2    |
| 5   | `feature/tauri-export`    | the platform seam from 2    |
| 6   | `feature/tauri-updates`   | the release pipeline from 1 |

Then a `dev` → `main` release (v0.8.0), the first one that ships installers.

### 1. Scaffold

- `src-tauri/`: `Cargo.toml`, `tauri.conf.json`, `src/main.rs` / `lib.rs`, `capabilities/`, icons rendered from `public/favicon.svg` (`tauri icon`).
- The window loads the web build (`dist/`, built with a relative base and without the service worker); `bun run tauri dev` uses the Vite dev server.
- `.github/workflows/desktop.yml`: `tauri build` on `windows-latest`, `macos-latest` and `ubuntu-latest` (Rust cache), uploading the installers: NSIS `.exe` and `.msi`, `.dmg`, `.AppImage` and `.deb`.
- Scripts: `bun run tauri` (the CLI), `bun run build:desktop`.
- `Cargo.lock` is not committed yet: it needs `cargo`, so CI resolves the dependencies on each build. The first `bun run tauri dev` on the personal PC creates it; commit it then, so builds stay reproducible.
- The webview has no Content Security Policy yet (`csp: null`); step 2 sets one once the app runs and its needs (workers from `blob:`, `data:` images, KaTeX fonts) can be checked.

### 2. Platform

- `inTauri` next to `inVsCode` in `src/platform.ts`; `main.ts` picks the desktop behaviour at start-up, as it does for VS Code.
- Open and Save As through the native dialogs (`plugin-dialog`), reading and writing through `plugin-fs`: no File System Access API, no draft handles in IndexedDB.
- The window title shows the file and the unsaved marker; closing the window or quitting with unsaved changes asks first (Save / Don't Save / Cancel).
- The last open file (and its unsaved text) comes back after a restart.
- No service worker, no install prompt, no `launchQueue`.

Done in step 2 (a change of approach from the plan above):

- The app already does everything through File System Access handles: single files, saving with the change check, the draft and its file, recent files, and folders (`BrowserHost`). So instead of a second code path, the desktop app gets that API: `src/tauri/fsAccess.ts` provides `showOpenFilePicker`, `showSaveFilePicker` and `showDirectoryPicker` over the native dialogs, and handles that are absolute paths whose methods call `plugin-fs` (no permission prompts). WebKit on macOS and Linux has no such API at all; WebView2's own would prompt, so the desktop app uses this one everywhere.
- `src/tauri/install.ts` installs it before anything looks for it (`main.ts` imports it first). The plugins load lazily, only in the desktop app.
- Handles keep only data (`kind`, `name`, `path`), so IndexedDB stores them; `recent.ts` revives them (`reviveHandle`) when reading the recent list and the draft's file.
- Access: a file or folder picked in a dialog joins the file system scope (a folder recursively), and `tauri-plugin-persisted-scope` keeps it across restarts. `capabilities/default.json` allows only the file commands the handles use.
- The window title follows the document (`setTitle`), and closing the window with unsaved changes asks Save / Don't Save / Cancel with the app's own dialog (`onCloseRequested`).
- As in the browser, unsaved text comes back after a restart, linked to its file; a saved file does not reopen by itself.
- Tests: `fsAccess.test.ts` runs the handles against an in-memory file system, including the real `BrowserHost` over them.
- Not yet: a Content Security Policy (`csp: null`) waits for the first run, where its needs can be checked; a file dropped on the window opens without its file on macOS and Linux (Save asks where), until step 4 uses Tauri's drop events (done there).

### 3. Workspace

- Folders already work since step 2 (`BrowserHost` over the desktop handles), so no `TauriHost` is needed. What is left:
- Changes on disk (`watch`, debounced) refresh the tree, the index, links and images.
- Check that the last folder reopens after a restart without a dialog (the persisted scope from step 2).
- Images and links resolve through the host, as in the browser; the index worker runs as in the browser.

Done in step 3:

- `src/tauri/watch.ts` watches the open folder (`plugin-fs` `watch`, recursive, 300 ms debounce; the Rust plugin's `watch` feature). A change runs what VS Code's `files-changed` does: the listing, the index and changed images refresh, and the open file reloads if it changed on disk and has no unsaved edits. Changes inside folders the tree skips (`.git`, `node_modules`, hidden folders) are ignored, so Git does not cause rescans.
- `main.ts` starts the watcher when a folder opens and stops it when the folder closes or another opens (`watchWorkspace`). The check on focus stays as a fallback.
- The last folder reopens at start-up without a dialog: its handle comes back from the recent list and access is always granted (step 2's persisted scope).

### 4. Files

- File associations for `.md` and `.markdown` (`bundle.fileAssociations`): double-clicking opens Markdown Studio.
- A file passed on the command line or opened from the system (`RunEvent::Opened` on macOS) opens in the running window: `plugin-single-instance` hands a second launch's file to the first.
- Recent files and folders in the file menu.

Done in step 4:

- `bundle.fileAssociations` registers `.md` and `.markdown` (role Editor) with the installers.
- `src-tauri/src/lib.rs` collects the files the system asks to open: the launch arguments, a second launch's arguments (`plugin-single-instance`, registered first; the running window comes to the front and the second process exits) and macOS's `RunEvent::Opened`. Each joins the file system scope, then waits in a queue; the page drains it (`take_opened_files`) at start-up and on each `files-opened` event, so a file is never lost before the page listens. `src/tauri/open.ts` turns the paths into handles: a folder opens as the workspace, a document opens after the folder is restored (so a file inside it opens as part of it).
- Drops: Tauri's drop handler turns off HTML5 drag and drop on Windows, which the file tree's moves use. So the window is built in `lib.rs` instead of `tauri.conf.json`, with the handler off on Windows only. On Windows a dropped file is an HTML5 drop, read through WebView2's own `getAsFileSystemHandle`; on macOS and Linux the shell's drop events bring paths (the fs plugin adds dropped paths to the scope): Markdown files and folders open, images go into the document at the drop point.
- Recent files and folders were already in the file menu (step 2's handles).
- `plugin-single-instance` needs Rust 1.94 (`rust-version` in `Cargo.toml`).

### 5. Export

- Export HTML and Copy as HTML as in the browser; saving goes through the native dialog.
- Print or Save as PDF: the webview's print where it has one (WebView2, WKWebView), else the exported HTML in the default browser, as in VS Code.

Done in step 5:

- Export HTML already worked since step 2: it saves through the app's own save picker, so the native dialog opens, starting in the open folder.
- Print or Save as PDF: WebView2 (Windows) and WebKitGTK (Linux) print the export from the hidden frame, as in the browser. WKWebView (macOS) cannot print from the page, so there the export goes to the app's cache folder and opens in the default browser, which shows the print dialog itself (`print_in_browser` in `lib.rs`; `withAutoPrint`, now shared with the extension in `src/export/autoPrint.ts`).
- Copy as HTML writes rich text and plain text through `plugin-clipboard-manager`: WebKit may refuse a clipboard write that comes after the wait for the preview to settle.
- Found while doing this: links did nothing in the desktop app (a webview opens no new windows). `plugin-opener` now opens web and mail links in the default apps (`opener:default`), and its script takes the preview's `target="_blank"` clicks. Non-Markdown files of the folder (PDFs, images) open in the system's app for them instead of a browser tab (`src/tauri/system.ts`).

### 6. Updates

- `plugin-updater` checks GitHub Releases for `latest.json` and offers to install a newer version in place, then restart; a setting turns the check off.
- Update packages are signed with a Tauri key pair (`tauri signer generate`, no Rust needed): the public key is in `tauri.conf.json`, the private key and its password are repository secrets (`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`). The updater refuses unsigned or wrongly signed packages.
- The release workflow builds the installers on the `vX.Y.Z` tag and attaches them and `latest.json` to the GitHub Release next to the `.vsix`.

## Versions and identity

- **The identifier is fixed for good:** `io.github.g-t-georgiev.markdown-studio` (`identifier` in `tauri.conf.json`). The installers, file associations, app data folder and updater all key on it; a new identifier installs a second app beside the first. `scripts/versions.test.ts` guards it like the extension's identity.
- **One product version:** `tauri.conf.json` reads the version from the root `package.json`, so the web app, the extension and the desktop app share it and the release checks cover all three.
- **Updates replace the installed version** (same identifier, higher version). Going back to an earlier version means running its installer by hand.
- **Code signing:** the installers start unsigned. Windows SmartScreen and macOS Gatekeeper warn on first launch ("More info → Run anyway"; right-click → Open). Signing certificates cost money and are a later decision; the update signature above is separate and free.

## Testing

- **Unit tests (anywhere):** the desktop handles against an in-memory file system (`src/tauri/fsAccess.test.ts`), and the updater logic, in Vitest like the rest.
- **CI:** a pull request that touches the shell or its build gets one quick Linux compile (debug, no installers); pushes to `dev` and `main` that touch the app, and manual runs, build the installers on all three systems.
- **On the personal PC** (`bun run tauri dev`, then an installer from CI):

### To check on the desktop

- [ ] **Scaffold (step 1):** the app starts on Windows (and macOS or Linux if at hand); the CI installer installs per user and starts; on the work PC, whether the unsigned installer runs at all.
- [ ] **Platform (step 2):** Open, Save, Save As (the native dialogs); the window title and unsaved marker; closing with unsaved changes (Save / Don't Save / Cancel); unsaved text comes back after a restart, linked to its file; Open Folder, the tree, saving in the folder; the recent list after a restart.
- [ ] **Workspace (step 3):** open a folder; tree, links, images, backlinks, renames; files changed outside the app; the folder reopens after a restart without asking.
- [ ] **Files (step 4):** double-click a `.md` file with the app closed and with it open; a second file opens in the same window; recent files; dropping a Markdown file, a folder and an image (on Windows: whether saving a dropped file writes to it or WebView2 asks for permission).
- [ ] **Export (step 5):** Export HTML, Copy as HTML (paste into Word or a mail), Print or Save as PDF (on macOS: in the browser; on Linux: that WebKitGTK shows the print dialog); a web link in the preview and a link to a PDF in the folder open in their apps.
- [ ] **Updates (step 6):** install an older build, then check that Update installs the release and restarts.

## Limits

- Linux uses WebKitGTK, which lags behind Chromium; the CI build covers compiling, not rendering, so the preview (KaTeX, Mermaid, CSS) needs one look there.
- No mobile targets.
