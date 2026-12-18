# VS Code extension: implementation plan

Roadmap item 7 in `CLAUDE.md`: Markdown Studio as an editor for `.md` files inside VS Code, with the same preview, editing features, compatibility analyzer and link checks as the web app. The VS Code document stays the source of truth: undo, save, dirty state, Git and other extensions keep working as they do for any text file.

## Delivery

One feature per branch and pull request, each branched from the previous one:

| #   | Branch                     | Depends on                    |
| :-- | :------------------------- | :---------------------------- |
| 1   | `feature/vscode-scaffold`  | (this plan)                   |
| 2   | `feature/vscode-platform`  | the extension package from 1  |
| 3   | `feature/vscode-editing`   | the app in the webview from 2 |
| 4   | `feature/vscode-workspace` | document sync from 3          |
| 5   | `feature/vscode-problems`  | the workspace host from 4     |
| 6   | `feature/vscode-export`    | the app in the webview from 2 |
| 7   | `feature/vscode-updates`   | the release pipeline from 1   |

Then a `dev` → `main` release (v0.7.0), the first one that ships a `.vsix`. Shipped 2026-12-04; v0.7.1 and v0.7.2 followed with a leaner build, the MIT license and tests in a real VS Code (see Testing).

## Versions and updates

An update must replace the installed extension, never sit next to it or require uninstalling first. VS Code treats two builds as the same extension when their **identifier** (`publisher.name`) matches, and as an update when the **version** is higher. Settings, state and the user's "Reopen With" choices carry over.

- **The identifier is fixed for good:** `g-t-georgiev.markdown-studio` (`publisher` and `name` in `extension/package.json`). Changing either one later creates a different extension that cannot update the old one, so they are checked in CI and never edited.
- **One product version.** The root `package.json` `version` is the version of Markdown Studio (web app, extension and, from step 8, the desktop app); it was set to the release of the time (0.6.1) when this plan started. The extension's manifest takes it at build time, so the two cannot drift.
- **Every release bumps it.** Until v0.10.2 a release PR set it with `bun run release:version <x.y.z>`. Since then release-please does: after `dev` is merged into `main`, it keeps a `chore(release): vX.Y.Z` PR open against `main` with the version raised from the Conventional Commits (features the minor, fixes the patch) and their entries in `extension/CHANGELOG.md`, which `scripts/vsix.ts` copies into the `.vsix` for the stores' Changelog tab. Merging it tags `vX.Y.Z` and creates the GitHub Release.
- **Merge policy, so the versions are right.** Work PRs are squash-merged into `dev`, one Conventional Commit per PR titled by the PR with a blank body (release-please parses bodies too), so the PR title decides the bump, the changelog entry and the pre-release. `dev` → `main` stays a merge commit titled `chore: merge dev into main`, so release-please sees each of those commits once.
- **CI enforces it.** The release workflow packages a release only in the run where release-please created it, and fails unless the tag equals `package.json`'s version and that version is higher than the previous tag. It builds `markdown-studio-<version>.vsix` and attaches it to the GitHub Release.
- **Installing a newer `.vsix` updates in place.** "Extensions: Install from VSIX…" (or `code --install-extension`) over an older version replaces it, with no uninstall step. Step 1 checks this with a separate extensions folder.
- **Automatic updates.** VS Code only updates extensions on its own from a gallery. Step 7 adds both routes:
  - **Built-in update check** (works without any marketplace): once a day the extension asks GitHub for the latest release. If it is newer, a notification offers **Update**, which downloads the `.vsix` and installs it with VS Code's `workbench.extensions.installExtension` command, then offers **Reload**. A setting turns it off. The repository is public, so the check needs no token.
  - **Marketplace and Open VSX:** the release workflow publishes a separate marketplace build there with trusted publishing once each store is switched on (see "Two builds of each release" below). Then VS Code (and VSCodium, Cursor and others through Open VSX) updates the extension automatically like any other.
- **Branch builds** (`.vsix` artifacts from CI) are for testing. They carry the version of the branch they come from, so installing one replaces the installed extension too; the update check only offers releases.

### Going back to an earlier version

Nothing prevents a downgrade; only VS Code's command line asks for `--force` as a safeguard.

- **From GitHub Releases:** **Markdown Studio: Install Another Version…** lists every release and installs the one picked.
- **From a `.vsix`:** install the older file with **Extensions: Install from VSIX…** (or `code --install-extension <file> --force`). It replaces the installed version in place, like an update.
- **From the Marketplace or Open VSX:** the extension's gear menu offers **Install Specific Version…**, listing the published versions. VS Code then stops auto-updating that extension until the user turns it back on. This comes with publishing, no code of ours.
- **The built-in update check respects a rollback:** it remembers the highest version ever installed. An installed version lower than that is a deliberate choice, so versions up to the highest are not offered again, only newer ones. Its notification also has **Skip This Version**.

## Architecture

### Package layout

- `extension/`: the extension. `extension/package.json` is its manifest (contributes, activation, settings) and is not part of the Bun workspace; it has no runtime dependencies.
- `extension/src/extension.ts`: the extension host side (Node), bundled by `vp pack` into `dist-extension/unpacked/dist/extension.cjs` with `vscode` as an external.
- The webview runs the app itself, built from the same `src/` with a VS Code entry into `dist-extension/unpacked/webview/` (`src/vscode/` holds its entry and message types).
- `scripts/build-extension.ts` (`bun run build:extension`; `scripts/vsix.ts` until the move onto the template's build) builds both, copies the version into the manifest, adds `LICENSE` and packs the `.vsix` with `@vscode/vsce` (a dev dependency). The extension host side is bundled through `vite-plus/pack`'s API, which keeps `vscode` external.
- `extension/test/`: host tests (`host/*.host.ts`, Mocha), the smoke test (`smoke/`) and the fixture folder they open. `.vscode/launch.json` (F5) runs the built extension on the fixtures.

### Custom editor

- A `CustomTextEditorProvider` registered for `*.md` and `*.markdown` with priority `option`: VS Code's own text editor stays the default, and "Reopen Editor With… → Markdown Studio" (or the `workbench.editorAssociations` setting) makes it the default for those who want it. A command **Open in Markdown Studio** and an editor title button do the same.
- The webview gets a strict Content Security Policy with a nonce, and loads only from the extension's `webview/` and the workspace folders (`localResourceRoots`), through `asWebviewUri`.

### The platform seam (step 2)

`main.ts` assumes a browser today: the File System Access API, `localStorage` drafts, the file menu, the PWA. Step 2 moves those behind a small `Platform` interface chosen at start-up:

- **Browser platform:** what the app does now.
- **VS Code platform:** the document comes from the extension and changes go back to it; no file menu, drafts, recent list or service worker; settings and UI state go to the webview state and VS Code settings; links to other files open through VS Code.
- **Keyboard:** inside VS Code the app's window-wide shortcuts (Ctrl+E, `Ctrl+\`, Ctrl+S, Ctrl+P, Ctrl+Shift+E/O, Alt+Left/Right) are left to VS Code, whose bindings users expect. Editor shortcuts inside CodeMirror (bold, links, tables) stay. The app's own commands get contributed keybindings later, active only when the Markdown Studio editor has focus.

Done in step 2: `src/platform.ts` detects the webview; `main.ts` takes the document from the extension and kept it read-only until step 3 sent edits back. The Files and Links tabs are hidden until step 4 provides a folder.

The editor, preview, analyzer, outline, link tools and side panel are shared unchanged.

### Document sync (step 3)

- The extension sends the document text and version on open and on every change made elsewhere (text editor, Git, other extensions).
- Edits in the webview go back as minimal `WorkspaceEdit`s (the analyzer's `minimalChange`), debounced and tagged so their echo is ignored.
- Undo and redo are VS Code's (`Ctrl+Z` in the webview runs VS Code's undo), so history is shared with the text editor. Save, Save As, Revert and the dirty marker are VS Code's.
- Scroll position and mode (preview, edit, split) are kept in the webview state, so they survive hiding the tab.

Done in step 3:

- `src/vscode/sync.ts` (`DocumentSync`, pure and unit-tested) keeps the webview's text in step with VS Code's. One edit is in flight at a time: the minimal change from the text VS Code confirmed, tagged with an id and the document version it applies to. Typing meanwhile goes out with the next edit.
- The extension (`extension/src/extension.ts`) applies edits one after another. A stale version gets `reject`, an exact result `ack`, and a result that includes other changes too (a formatter on type) gets the `document` with `applied`. A refused edit (read-only file) gets a warning and the `document` with `resync`. Its own edits do not come back as documents.
- A change made elsewhere arrives as a `document` and is merged with local edits VS Code has not confirmed yet (CodeMirror's `ChangeSet.map`), so nothing typed is lost and the cursor stays put.
- Text crosses as `\n` text: CodeMirror counts a line break as one character even in CRLF files. The extension turns offsets into line and column (`lineColumn`) and writes inserts with the file's own line ending.
- Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z in the editor run VS Code's undo and redo. The app's own unsaved marker is off; VS Code's tab shows it.
- Mode and the top source line are stored per tab with `setState`, and restored when VS Code recreates the webview.

### The workspace host (step 4)

- `VsCodeHost` implements `WorkspaceHost` in the webview by messaging the extension, which uses `workspace.fs` and `workspace.findFiles` on the workspace folder that holds the document. Files outside any folder work as single documents.
- The index worker, link checks across files, completion, backlinks, renames and relative images all work through it unchanged. A webview cannot start a worker from a resource URL, so the worker script is loaded through a `blob:` URL there.
- Following a link opens the file in VS Code (in Markdown Studio when it is the default for Markdown, otherwise the text editor), at the heading.
- File system watchers replace the browser's "check on focus", so the index and images refresh as files change.

Done in step 4:

- `src/vscode/host.ts` (`VsCodeHost`) sends each `WorkspaceHost` call as an `fs` message with an id; `extension/src/folder.ts` answers it with `workspace.fs`. The folder is the workspace folder that holds the document, or else the document's own folder; an untitled document has none. Both hosts list folders with the shared `listFolder` (`src/workspace/host.ts`).
- Files open in VS Code have unsaved text: `read` returns the document's text, `stat` changes with its version, and `write` edits the document (undoable, saved by the user) instead of the file on disk.
- Following a link, a backlink or a wiki link sends `open` to the extension. It runs `vscode.open` at the heading's line (from the index) and sends `reveal` with the heading to a Markdown Studio panel, if that is where the file opens.
- The index worker is built inline (`src/vscode/worker.ts`, `?worker&inline`) and starts from a `blob:` URL.
- A watcher on the folder sends `files-changed` (debounced): the listing, the index and images refresh. Images wait for the first listing, so they never load from the webview's own URL.
- The Links tab (backlinks, unlinked mentions) is shown. The Files tab stays hidden: VS Code's Explorer does that job, including renames and moves.

### Problems panel and settings (step 5)

- The compatibility analyzer's issues and the link checks go to a `DiagnosticCollection`, so they show in the Problems panel and on the file in the explorer, with quick fixes as code actions where the fix is pure (`fixes.ts`).
- Settings: compatibility targets, default mode, and whether diagnostics are reported.
- The theme follows VS Code's (light, dark, high contrast) through the webview's body classes.

Done in step 5:

- After each analysis the webview turns the compatibility issues for the target platforms (one problem per place, naming the platforms) and the link issues into `Problem`s (`src/vscode/problems.ts`, pure). It sends them with the version of the text they were found in, only once VS Code has that text (`DocumentSync.versionOf`).
- `extension/src/problems.ts` places them in a `DiagnosticCollection` and offers the text-only fixes as quick fixes (the analyzer's portable rewrites, link corrections) while the document is still at that version. Fixes that run code (creating a missing note) stay in Markdown Studio. Problems are cleared when the file's last Markdown Studio tab closes, since only open documents are analysed.
- Settings: `markdownStudio.compatibility.targets` (also set from the compatibility badge, which writes it back), `markdownStudio.defaultMode` (a new tab's mode) and `markdownStudio.problems`. `extension/src/manifest.test.ts` keeps the target list equal to the analyzer's platforms.
- Theme: `src/theme.ts` reads light or dark from VS Code's body class and pins every `prefers-color-scheme` rule of the page to it, since that media query cannot be relied on to follow VS Code's theme. Exports read the original rules (`withSystemMedia`); Mermaid re-renders on change.

### Export (step 6)

- Export HTML and Copy as HTML reuse `src/export/` and save through VS Code's save dialog.
- Webviews cannot print. **Print or save as PDF** exports the page to a temporary file and opens it in the default browser, ready for Ctrl+P.

Done in step 6:

- Commands **Export HTML…**, **Copy as HTML** and **Print or Save as PDF…** (Command Palette and the editor title's "…" menu, only for a Markdown Studio tab). The extension sends `command` to the panel last focused.
- The webview builds the page with `src/export/` as in the browser (in VS Code's light or dark theme; printing is always light) and sends `export` back. **Save** uses VS Code's save dialog, next to the document by default, then offers to open it in the browser.
- **Print** writes the page to the extension's global storage (`print/<name>.html`) with a script that opens the print dialog once it loads, and opens it in the default browser, where "Save as PDF" is a print destination.
- **Copy** writes rich HTML to the clipboard from the webview when allowed. Otherwise VS Code's clipboard gets the HTML source, since it only holds text.

### Updates (step 7)

Done in step 7:

- `extension/src/updateCheck.ts` (pure, tested) reads GitHub's latest release and picks its `.vsix`. It offers the release when it is newer than the installed version and than the highest version ever installed (a rollback), and not skipped. `extension/src/updates.ts` runs it 15 seconds after start-up, then hourly, at most once a day (`markdownStudio.updates.check`). **Markdown Studio: Check for Updates** checks now and offers any newer release. Every step is logged to the "Markdown Studio Updates" output channel. A failed automatic check stays quiet (only logged), but a failed install after **Update** always shows an error, with links to download the `.vsix` and to the log.
- The notification offers **Update**, **Release Notes** and **Skip This Version**. **Update** downloads to a `file:` path in the temp folder (`vsixDownloadUri`) and installs with `workbench.extensions.installExtension`. That command reads a .vsix only from `file:` or `vscode-remote:` and fails with "No Servers" otherwise; up to v0.10.1 the download went to `context.globalStorageUri`, a `vscode-userdata:` URI on the desktop, so every in-app update failed (the 0.8.1 one silently). `extension/test/host/updates.host.ts` installs the packed .vsix from that path in real VS Code and checks that the old URI still fails. After installing, it offers **Reload Window**. Closing the notification offers the version again the next day.
- The extension activates on `onStartupFinished`, so the check runs without a Markdown Studio tab.
- The release workflow publishes to the Visual Studio Marketplace (`vsce publish --oidc`) and Open VSX (`ovsx publish --trusted-publishing`) through trusted publishing, so no store token is stored. One job packages both builds and passes them on as artifacts; only the publish jobs get `id-token: write`, and they run no project code. Each store is switched on with a repository variable (`PUBLISH_MARKETPLACE`, `PUBLISH_OPENVSX`) once a trusted publisher for `release.yml` is registered there. Open VSX trusts a publisher only for an extension that already exists, so the first Open VSX publish uses a one-time `OVSX_PAT` secret, deleted afterwards. (Until v0.10.2 the workflow published with `VSCE_PAT`/`OVSX_PAT` secrets that were never added.)
- **Pre-release channel.** With the repository variable `PUBLISH_PRERELEASE=true`, the same workflow publishes the marketplace build to VS Code's pre-release channel when a `feat`, `fix`, `perf` or `revert` commit lands on `dev` (a manual run on `dev` publishes one for anything). The version is `<major>.<minor>.<1000 + run number>` of the last release tag (`prereleaseVersion`, tested; never committed): above every patch of that minor, below the next minor, and within the 32-bit limit on version parts. `bun run build:extension --pre-release` passes `--pre-release` to `vsce package`, since the stores read the flag from the package's manifest. The GitHub build never sees them: they are not GitHub Releases, and `parseRelease` skips prereleases anyway.
- Decided since: the publisher is `g-t-georgiev` (the same as VectorForge SVG Studio) and the license is MIT, shipped in the `.vsix`.
- **Two builds of each release** (done after v0.8.1). VS Code updates a Marketplace or Open VSX install by itself, so a GitHub update check there would offer the same version a second time. `extensionManifest` (`scripts/versions.ts`, tested) records the build's distribution in the manifest (`markdownStudio.distribution`, read by `distributionOf`):
  - `github` (`bun run build:extension`, `markdown-studio-<version>.vsix`, attached to the GitHub Release): the update check is on, and **Markdown Studio: Install Another Version…** lists GitHub's releases (`parseReleases`, `versionEntries`) in a quick pick, newest first, with the date, `latest` and `installed` marked and a release-notes button. Picking one installs it like **Update**. It is also in the extension's gear menu in the Extensions view (`extension/context`) and behind **Other Versions…** in the "latest version" message of a manual check. Going back to an older version keeps the rollback rule: versions up to the highest installed are not offered again.
  - `marketplace` (`--marketplace`, `markdown-studio-<version>-marketplace.vsix`, published by the release workflow when the store is switched on, never attached to the GitHub Release; `parseRelease` skips it anyway): the update check defaults to off, the gear-menu entry is dropped (VS Code's own **Install Specific Version…** is there), **Install Another Version…** runs VS Code's `workbench.extensions.action.install.anotherVersion` with the extension id, and **Check for Updates** runs `workbench.extensions.action.checkForUpdates`. Both command ids and the id argument were checked in VS Code 1.149 and 1.150.

## Testing

- Unit tests for the pure parts: the message protocol, the version checks, the release version script, diagnostics mapping.
- Each step is checked by hand in VS Code with `code --extensionDevelopmentPath`, and the packed `.vsix` is installed into a separate extensions folder (`code --extensions-dir`) to check installs and in-place updates without touching the real setup.
- Steps 3–7 were first checked in a browser harness: the built webview under the real CSP, with a fake extension answering its messages.
- Since v0.7.2, tests run in a real VS Code that `@vscode/test-electron` downloads into `.vscode-test/` (a portable copy, nothing installed; allowed on the work PC too). Host tests run locally and in CI (`xvfb-run` on Linux); the smoke test runs locally, since real input on a CI machine is prone to timing failures. The smoke test drives the webview over the DevTools protocol, a pattern taken from VectorForge SVG Studio.

### To check in real VS Code

Automated since v0.7.1 (run in a downloaded VS Code; `.vscode-test/`):

- `bun run test:host` (`extension/test/host/`, also in CI): every contributed command is registered; a release .vsix installs from where updates download it (and not from a `vscode-userdata:` URI); Open in Markdown Studio; compatibility and link problems from the webview, at the right place, following edits made in VS Code; quick fixes apply; a CRLF file outside the workspace; the `markdownStudio.problems` setting; closing the tab clears its problems.
- `bun run test:smoke` (`extension/test/smoke/`, real keyboard and mouse input, local only): `markdownStudio.defaultMode`; typing, Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z, Ctrl+S and the unsaved marker; a CRLF file edited in place stays CRLF; dark, light and high-contrast themes; no CSP violations or console errors.

The rest still needs a person. Install the `.vsix` and open a folder with a few linked notes, an image, and a CRLF file.

- [ ] **Editing (step 3):** typing in Markdown Studio and in the text editor side by side, in both directions at once; a read-only file (warning, text restored); mode and scroll kept when the tab is hidden and shown.
- [ ] **Folder (step 4):** relative images; link completion and broken-link checks across files; Ctrl+click a link and a wiki link (opens the file at the heading, in the text editor or Markdown Studio, whichever is the default); backlinks (Links tab); renaming a heading with F2 updates links in other files (open ones become unsaved); creating, changing and deleting files outside the app refreshes links and images; a file outside any workspace folder; an untitled file.
- [ ] **Problems (step 5):** problems update while typing in Markdown Studio; targets changed from the badge update the setting and the other way round; the theme switched while the tab is open (preview, code, Mermaid).
- [ ] **Export (step 6):** Export HTML… (save dialog next to the file, Open in Browser); Copy as HTML (paste into a rich editor; or HTML source with the fallback message); Print or Save as PDF… (browser opens with the print dialog, light page).
- [ ] **Updates (step 7):** with the latest release installed, Check for Updates says it is the latest version; install a lower build (for example `bun run build:extension --version 0.7.0`) and check that Update installs the latest release in place and Reload Window works; Skip This Version; a rollback (install the lower build by hand after the release) is not offered the release again; `markdownStudio.updates.check` off. **Install Another Version…** from the Command Palette and the gear menu: the list, the release-notes button, picking the installed version, installing an older and a newer release.

## Limits

- Webviews have no File System Access API and cannot print; both are covered above.
- VS Code for the Web (vscode.dev) can run the extension only if the extension host bundle avoids Node APIs; that is a goal, not yet planned.
