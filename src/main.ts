// First: in the desktop app it provides the file pickers the modules below look for.
import "./tauri/install.ts";
import "github-markdown-css/github-markdown.css";
import "./style.css";

import { markdownLanguage } from "@codemirror/lang-markdown";
import { Annotation, Compartment, EditorState, Prec, Transaction } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { detectFeatures } from "./compat/detect.ts";
import { evaluate, type Issue } from "./compat/evaluate.ts";
import type { FeatureHit } from "./compat/features.ts";
import { canFix, fixHit, fixSource, minimalChange } from "./compat/fixes.ts";
import { compatHighlight, showHits } from "./compat/highlight.ts";
import { CompatPanel } from "./compat/ui.ts";
import { createEditor, setDoc } from "./editor/setup.ts";
import { imageFiles, imagePaste, insertImages, type ImageHost } from "./editor/imagePaste.ts";
import { slashCompletionSource } from "./editor/slash.ts";
import { tableAssist } from "./editor/tableAssist.ts";
import {
  openFile,
  readDropped,
  saveImageNextTo,
  saveAs,
  saveExport,
  saveToHandle,
  type OpenedFile,
} from "./files/fileService.ts";
import { exportHtml, printHtml, staticCopy } from "./export/html.ts";
import { imageMarkdown } from "./files/images.ts";
import { linkCompletionSource } from "./links/complete.ts";
import { linkLint, showLinkIssues } from "./links/lint.ts";
import { collectLinks, EMPTY_MODEL, type LinkModel } from "./links/model.ts";
import { validateLinks } from "./links/validate.ts";
import { OutlineView } from "./outline/panel.ts";
import { findToc, sectionAt, upsertToc } from "./outline/toc.ts";
import { headingsOf, parseMarkdown } from "./preview/parse.ts";
import type { RenderedMarkdown } from "./preview/pipeline.ts";
import type { Heading } from "./preview/rehypeHeadings.ts";
import { Preview, toggleTaskMarker } from "./preview/preview.ts";
import { slugify } from "./preview/remarkInline.ts";
import { inTauri, inVsCode, vscode } from "./platform.ts";
import { updateNotice } from "./pwa/updateNotice.ts";
import { UPDATE_CHECK_MS, watchForUpdates } from "./pwa/updates.ts";
import { handleAt } from "./tauri/fsAccess.ts";
import { onDesktopDrop, onOpenedPaths, sortOpened } from "./tauri/open.ts";
import {
  absolutePath,
  copyRichText,
  onMac,
  openExternal,
  openWithSystem,
  printInBrowser,
} from "./tauri/system.ts";
import { watchFolder } from "./tauri/watch.ts";
import { guardWindowClose, setWindowTitle } from "./tauri/window.ts";
import welcome from "./sample.md?raw";
import type { ExportCommand, Settings, ToWebview } from "./vscode/protocol.ts";
import { VsCodeHost } from "./vscode/host.ts";
import { compatProblems, linkProblems, type Problem } from "./vscode/problems.ts";
import { followVsCodeTheme } from "./theme.ts";
import { DocumentSync, type TextEdit } from "./vscode/sync.ts";
import {
  editorTopLine,
  previewTopLine,
  scrollEditorToLine,
  scrollPreviewToLine,
  ScrollSync,
} from "./sync/scroll.ts";
import { showMenu } from "./ui/contextMenu.ts";
import { askText, askToSave, showDialog } from "./ui/dialog.ts";
import { ModeToggle, type Mode } from "./ui/modeToggle.ts";
import { SidePanel } from "./ui/sidePanel.ts";
import {
  BrowserHost,
  hasFolderAccess,
  hasPermission,
  pickFolder,
} from "./workspace/browserHost.ts";
import type { WorkspaceHost } from "./workspace/host.ts";
import { BacklinksView, type MentionGroup } from "./workspace/backlinks.ts";
import { checkWorkspaceLinks } from "./workspace/checks.ts";
import { NavHistory, type Location } from "./workspace/history.ts";
import { WorkspaceIndex, workerIndexer } from "./workspace/index.ts";
import { linksOf } from "./workspace/indexer.ts";
import {
  applyTextChanges,
  headingContent,
  rewriteForMove,
  rewriteHeadingLinks,
  withHeadingContent,
  type TextChange,
} from "./workspace/rewrite.ts";
import { findMentions, mentionLink, type Mention } from "./workspace/mentions.ts";
import { ImageUrls } from "./workspace/images.ts";
import { linkAt, type LinkAt } from "./workspace/linkAt.ts";
import {
  basename,
  dirname,
  EXTERNAL,
  hrefFor,
  isImage,
  isMarkdown,
  join,
  normalize,
  relativePath,
  resolveHref,
  resolveWiki,
  stem,
  wikiTarget,
} from "./workspace/paths.ts";
import {
  addRecent,
  getDraftHandle,
  getRecent,
  removeRecent,
  setDraftHandle,
  type RecentEntry,
} from "./workspace/recent.ts";
import { FileTreeView } from "./workspace/tree.ts";
import { Workspace } from "./workspace/workspace.ts";

const DRAFT_KEY = "markdown-studio:draft";
const MODE_KEY = "markdown-studio:mode";
const FOLDER_OPEN_KEY = "markdown-studio:folder-open";
const RENDER_DEBOUNCE_MS = 150;

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const keys = (combo: string) => (isMac ? combo.replace("Ctrl+", "⌘") : combo);

// ── DOM skeleton ─────────────────────────────────────────────

const app = document.querySelector<HTMLDivElement>("#app")!;
app.dataset.host = inVsCode ? "vscode" : "browser";
app.innerHTML = `
  <div class="file-chip" title="File">
    <button type="button" class="file-name"></button>
    <div class="file-menu" hidden>
      <button type="button" data-cmd="new">New<kbd>${keys("Ctrl+N")}</kbd></button>
      <button type="button" data-cmd="open">Open…<kbd>${keys("Ctrl+O")}</kbd></button>
      <button type="button" data-cmd="openFolder" ${hasFolderAccess ? "" : "hidden"}>Open Folder…<kbd>${keys("Ctrl+Shift+Alt+O")}</kbd></button>
      <button type="button" data-cmd="closeFolder" hidden>Close Folder</button>
      <button type="button" data-cmd="save">Save<kbd>${keys("Ctrl+S")}</kbd></button>
      <button type="button" data-cmd="saveAs">Save as…<kbd>${keys("Ctrl+Shift+S")}</kbd></button>
      <div class="file-menu-separator" role="separator"></div>
      <button type="button" data-cmd="exportHtml">Export HTML…</button>
      <button type="button" data-cmd="print">Print or save as PDF…<kbd>${keys("Ctrl+P")}</kbd></button>
      <button type="button" data-cmd="copyHtml">Copy as HTML</button>
      <div class="file-recent" hidden></div>
    </div>
  </div>
  <main class="panes">
    <section class="pane editor-pane" aria-label="Markdown source"></section>
    <section class="pane preview-pane" aria-label="Preview" tabindex="-1">
      <article class="markdown-body"></article>
    </section>
  </main>
  <div class="drop-overlay" hidden>${hasFolderAccess ? "Drop a Markdown file or a folder to open it" : "Drop a Markdown file to open it"}</div>
`;

const editorPane = app.querySelector<HTMLElement>(".editor-pane")!;
const previewPane = app.querySelector<HTMLElement>(".preview-pane")!;
const fileChip = app.querySelector<HTMLElement>(".file-chip")!;
const fileNameEl = app.querySelector<HTMLButtonElement>(".file-name")!;
const fileMenu = app.querySelector<HTMLElement>(".file-menu")!;
const recentEl = app.querySelector<HTMLElement>(".file-recent")!;
const closeFolderItem = app.querySelector<HTMLButtonElement>("[data-cmd=closeFolder]")!;
const dropOverlay = app.querySelector<HTMLElement>(".drop-overlay")!;

// ── Document state ───────────────────────────────────────────

let current: OpenedFile = { name: "Untitled.md", content: "", handle: null };
let savedContent = "";
/** The workspace path of the document saved as a draft, restored once its folder reopens. */
let draftPath: string | undefined;

/** What is kept between visits. Only unsaved changes come back; a saved document does not. */
interface Draft {
  name: string;
  content: string;
  path?: string;
  /** The file's modification time when it was last read or saved. */
  modified?: number;
  /** Missing in drafts from before v0.6.1: treated as unsaved, so nothing is lost. */
  dirty?: boolean;
}
let restoredDraft: Draft | null = null;

function loadInitialDoc(): string {
  if (inVsCode) return "";
  try {
    const stored = localStorage.getItem(DRAFT_KEY);
    const draft = stored ? (JSON.parse(stored) as Draft) : null;
    if (draft && draft.dirty !== false) {
      // Unsaved changes from last time: they come back unsaved (savedContent stays ""), and
      // reattachDraft() links them to their file again.
      restoredDraft = draft;
      current.name = draft.name;
      current.modified = draft.modified;
      draftPath = draft.path;
      return draft.content;
    }
  } catch {
    /* storage unavailable or corrupt: fall through */
  }
  current.name = "Welcome.md";
  savedContent = welcome;
  return welcome;
}

const initialDoc = loadInitialDoc();

// ── Workspace ────────────────────────────────────────────────

const workspace = new Workspace();
/** A folder remembered from the last visit, waiting for the user to grant access again. */
let pendingFolder: RecentEntry | null = null;

// ── Preview ──────────────────────────────────────────────────

const previewRoot = previewPane.querySelector<HTMLElement>(".markdown-body")!;
const preview = new Preview({
  root: previewRoot,
  onToggleTask(line) {
    const docLine = view.state.doc.line(line);
    const next = toggleTaskMarker(docLine.text);
    if (next === null) return;
    const keep = previewPane.scrollTop;
    view.dispatch({
      changes: { from: docLine.from, to: docLine.to, insert: next },
      userEvent: "input.toggleTask",
    });
    renderNow();
    previewPane.scrollTop = keep;
  },
  onJumpToSource(line) {
    if (mode === "preview") setMode("edit");
    const pos = view.state.doc.line(Math.min(line, view.state.doc.lines)).from;
    view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    view.focus();
  },
  resolveImage: resolveImageUrl,
  onOpenLink(link) {
    const href = link.getAttribute("href") ?? "";
    const wiki = link.classList.contains("wikilink");
    const target = wiki ? (link.dataset.target ?? decodeHrefPath(href)) : undefined;
    void followHref(href, target).catch(reportError);
  },
  onRendered(doc, source) {
    latest = doc;
    latestSource = source;
    links = collectLinks(doc.tree, doc.headings);
    outline.update(doc.headings);
    updateSection();
    scheduleAnalysis(doc, source);
  },
});

/** The most recent render: its headings feed the outline. */
let latest: RenderedMarkdown | null = null;
let latestSource = "";
/** Headings, targets and labels of the latest render, for link completion. */
let links: LinkModel = EMPTY_MODEL;

let renderTimer = 0;

/** Images saved beside the document this session, by path: the browser cannot read that folder. */
const sessionImages = new Map<string, string>();

/** Images read from the open folder, for the preview. */
const imageUrls = new ImageUrls();

const imageHost: ImageHost = {
  save: (image, name) =>
    workspace.host && current.path
      ? saveImageToWorkspace(image, name)
      : saveImageNextTo(current.handle, image, name),
  remember(path, image) {
    const old = sessionImages.get(path);
    if (old) URL.revokeObjectURL(old);
    sessionImages.set(path, URL.createObjectURL(image));
  },
  onError: (err) => reportError(err),
};
/** Set while the folder VS Code sent with the document is first listed. */
let folderLoading: Promise<void> | null = null;

/** The URL of an image in the document: pasted this session, or a file of the folder. */
function resolveImageUrl(
  src: string,
  img: HTMLImageElement,
): string | undefined | Promise<string | undefined> {
  if (folderLoading) return folderLoading.then(() => resolveImageUrl(src, img));
  let decoded = src;
  try {
    decoded = decodeURIComponent(src);
  } catch {
    /* keep as written */
  }
  const session = sessionImages.get(src) ?? sessionImages.get(decoded);
  if (session || !workspace.host) return session;
  const path =
    img.dataset.syntax === "wikiembed"
      ? resolveWiki(decoded, workspace.files, current.path ?? "").path
      : workspace.actual(resolveHref(current.path ?? "", src)?.path ?? "");
  if (!path) return undefined;
  return imageUrls.cached(path) ?? imageUrls.load(path);
}

function scheduleRender(): void {
  clearTimeout(renderTimer);
  renderTimer = window.setTimeout(renderNow, RENDER_DEBOUNCE_MS);
}
function renderNow(): void {
  clearTimeout(renderTimer);
  preview.render(view.state.doc.toString());
}

// ── Editor ───────────────────────────────────────────────────

/** A document change that came from VS Code. */
const fromHost = Annotation.define<boolean>();

/** Read-only until VS Code's text arrives. */
const hostReadOnly = new Compartment();

/** Keeps the editor and VS Code's document in step; null until VS Code's text arrives. */
let sync: DocumentSync | null = null;

const view: EditorView = createEditor({
  parent: editorPane,
  doc: initialDoc,
  onChange() {
    updateTitle();
    scheduleRender();
  },
  extensions: [
    ...(inVsCode ? vsCodeEditing() : []),
    compatHighlight,
    linkLint,
    tableAssist,
    imagePaste(imageHost),
    markdownLanguage.data.of({
      autocomplete: linkCompletionSource(
        () => links,
        () =>
          workspace.host
            ? {
                path: current.path ?? "",
                files: workspace.files,
                headingsOf: (p) => index.headingsOf(p),
              }
            : null,
      ),
    }),
    markdownLanguage.data.of({ autocomplete: slashCompletionSource(() => insertToc()) }),
    EditorView.updateListener.of((u) => {
      if (u.selectionSet) updateSection();
    }),
    EditorView.domEventHandlers({
      mousedown(e, v) {
        if (!(isMac ? e.metaKey : e.ctrlKey) || e.button !== 0 || e.altKey || e.shiftKey)
          return false;
        const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos === null) return false;
        const line = v.state.doc.lineAt(pos);
        const link = linkAt(line.text, pos - line.from);
        if (!link) return false;
        e.preventDefault();
        openLinkAt(link);
        return true;
      },
    }),
  ],
  extraKeys: [
    { key: "Mod-.", run: () => fixAtCursor() },
    { key: "F2", run: () => renameHeadingAtCursor() },
  ],
});

/**
 * In VS Code the document is VS Code's: local edits go to it through `sync` (see
 * `src/vscode/sync.ts`), and undo and redo are VS Code's, so both editors share one history.
 * Nothing changes the text before VS Code's arrives.
 */
function vsCodeEditing() {
  const send = (type: "undo" | "redo") => () => {
    vscode?.postMessage({ type });
    return true;
  };
  return [
    hostReadOnly.of(EditorState.readOnly.of(true)),
    EditorState.transactionFilter.of((tr) =>
      tr.docChanged && !sync && !tr.annotation(fromHost) ? [] : tr,
    ),
    Prec.highest(
      keymap.of([
        { key: "Mod-z", run: send("undo"), shift: send("redo"), preventDefault: true },
        { key: "Mod-y", run: send("redo"), preventDefault: true },
      ]),
    ),
    EditorView.updateListener.of((u) => {
      if (u.docChanged && !u.transactions.some((tr) => tr.annotation(fromHost)))
        sync?.changed(u.state.doc.toString());
    }),
  ];
}

let draftTimer = 0;
let draftHandle: FileSystemFileHandle | null = null;

/** Remember the document for the next visit (soon, not on every keystroke). */
function persistDraft(): void {
  if (inVsCode) return;
  clearTimeout(draftTimer);
  draftTimer = window.setTimeout(writeDraft, 400);
}

function writeDraft(): void {
  clearTimeout(draftTimer);
  const dirty = isDirty();
  const draft: Draft = {
    name: current.name,
    content: dirty ? view.state.doc.toString() : "",
    path: current.path,
    modified: current.modified,
    dirty,
  };
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* quota or privacy mode */
  }
  // A file in a folder comes back through its path; a single file needs its handle.
  const handle = current.path ? null : (current.handle as FileSystemFileHandle | null);
  if (handle !== draftHandle) {
    draftHandle = handle;
    void setDraftHandle(handle);
  }
}

/**
 * Link restored unsaved changes to their file again, so Save writes to it instead of asking
 * for a new location. With read access the file's current text becomes the saved state, so
 * the unsaved marker stays accurate.
 */
async function reattachDraft(): Promise<void> {
  const draft = restoredDraft;
  if (!draft || draft.path) return; // files in a folder reattach when the folder reopens
  const handle = await getDraftHandle();
  // Skip if another document was opened meanwhile.
  if (!handle || current.handle || current.path || current.name !== draft.name) return;
  draftHandle = handle;
  current = { ...current, name: handle.name, handle };
  if (await hasPermission(handle, false, "read")) {
    try {
      const file = await handle.getFile();
      savedContent = await file.text();
      current.modified ??= file.lastModified;
    } catch {
      current = { ...current, handle: null }; // the file is gone: Save asks where to save
    }
  }
  updateTitle();
}

function isDirty(): boolean {
  if (inVsCode) return false; // VS Code shows its own unsaved marker
  return view.state.doc.toString() !== savedContent;
}

function displayName(): string {
  return current.path ?? current.name;
}

function updateTitle(): void {
  const dirty = isDirty();
  fileNameEl.textContent = displayName();
  fileNameEl.classList.toggle("dirty", dirty);
  const folder = workspace.host ? ` — ${workspace.host.name}` : "";
  document.title = `${dirty ? "● " : ""}${current.name}${folder} — Markdown Studio`;
  if (inTauri) void setWindowTitle(document.title).catch(reportError);
  // Every change of document, text or saved state passes here.
  persistDraft();
}

// ── Compatibility analyzer ───────────────────────────────

const compat = new CompatPanel({
  onShow: showIssue,
  onFix: fixIssues,
  canFix: (issue) => canFix(issue.feature),
  onTargets: (targets) => vscode?.postMessage({ type: "targets", targets }),
});

// Safari has no requestIdleCallback.
const hasIdle = typeof (window as Partial<Window>).requestIdleCallback === "function";
const whenIdle = (fn: () => void): number =>
  hasIdle ? requestIdleCallback(fn, { timeout: 1000 }) : window.setTimeout(fn, 50);
const cancelIdle = (handle: number): void =>
  hasIdle ? cancelIdleCallback(handle) : clearTimeout(handle);

let analysisHandle = 0;
/** Analyse when the browser is idle, reusing the parse the preview just made. */
function scheduleAnalysis(doc: RenderedMarkdown, source: string): void {
  cancelIdle(analysisHandle);
  analysisHandle = whenIdle(() => {
    analyzed = { source, hits: detectFeatures(source, doc) };
    const reports = evaluate(analyzed.hits);
    compat.update(reports);
    const issues = validateLinks(source, doc, doc.headings);
    // Only once the folder is listed: before that every link target would look missing.
    if (workspace.host && workspace.listed) {
      const outLinks = linksOf(source, doc);
      if (current.path) index.setOpen(current.path, { headings: doc.headings, links: outLinks });
      issues.push(
        ...checkWorkspaceLinks(outLinks, {
          path: current.path ?? "",
          source,
          files: workspace.files,
          folders: workspace.folders,
          headingsOf: (p) => index.headingsOf(p),
          create: (p) => void createNote(p).catch(reportError),
        }),
      );
      issues.sort((a, b) => a.from - b.from || a.to - b.to);
    }
    showLinkIssues(view, issues, source);
    if (vscode && problemsOn) {
      latestProblems = {
        source,
        problems: [
          ...compatProblems(reports, compat.currentTargets, source),
          ...linkProblems(issues),
        ].sort((a, b) => a.from - b.from),
      };
      sendProblems();
    }
  });
}

/** In VS Code: report problems in the Problems panel (setting `markdownStudio.problems`). */
let problemsOn = true;
let latestProblems: { source: string; problems: Problem[] } | null = null;
/** Send the latest problems once VS Code has the text they were found in. */
function sendProblems(): void {
  if (!latestProblems || !sync || !vscode) return;
  const version = sync.versionOf(latestProblems.source);
  if (version === null) return; // after the next ack or document
  vscode.postMessage({ type: "problems", version, problems: latestProblems.problems });
  latestProblems = null;
}

let analyzed: { source: string; hits: FeatureHit[] } | null = null;

/** Replace the document with `after` as one undoable change, then re-render and re-analyse. */
function applyFixed(before: string, after: string): boolean {
  const change = minimalChange(before, after);
  if (!change) return false;
  view.dispatch({ changes: change, userEvent: "input.compatFix", scrollIntoView: true });
  renderNow();
  return true;
}

/** Fix every hit of the given issues (an issue may cover only some kinds, e.g. VitePress containers). */
function fixIssues(issues: Issue[]): void {
  const wanted = new Map<string, Set<string | undefined>>();
  for (const issue of issues) {
    const details = wanted.get(issue.feature) ?? new Set();
    for (const hit of issue.hits) details.add(hit.detail);
    wanted.set(issue.feature, details);
  }
  const before = view.state.doc.toString();
  const fresh = analyzed?.source === before ? analyzed.hits : undefined;
  const after = fixSource(before, (h) => wanted.get(h.feature)?.has(h.detail) ?? false, fresh);
  applyFixed(before, after);
}

/** Ctrl+.: fix the innermost fixable feature under the cursor. */
function fixAtCursor(): boolean {
  const source = view.state.doc.toString();
  const head = view.state.selection.main.head;
  const hits = analyzed?.source === source ? analyzed.hits : detectFeatures(source);
  const hit = hits
    .filter((h) => h.from <= head && head <= h.to && canFix(h.feature))
    .sort((a, b) => a.to - a.from - (b.to - b.from))[0];
  const change = hit && fixHit(hit, source);
  if (!change) return false;
  return applyFixed(source, source.slice(0, change.from) + change.insert + source.slice(change.to));
}

function showIssue(issue: Issue): void {
  const switching = mode === "preview";
  if (switching) setMode("edit");
  // Split stays split; Preview switches to Edit. Wait for setMode's own scroll correction.
  setTimeout(
    () => {
      showHits(view, issue.hits);
      view.focus();
    },
    switching ? 120 : 0,
  );
}

// ── Modes ────────────────────────────────────────────────────

const scrollSync = new ScrollSync(view, previewPane);
const toggle = new ModeToggle((m) => setMode(m === mode && m === "split" ? lastSingleMode : m));
app.append(toggle.el);
toggle.el.prepend(compat.el);

let mode: Mode = "preview";
let lastSingleMode: Exclude<Mode, "split"> = "preview";

// ── Side panel: files and outline ────────────────────────────

const side = new SidePanel({
  onToggle(open) {
    app.toggleAttribute("data-side", open);
    view.requestMeasure();
    if (open) updateSection();
  },
  onTab: () => updateSection(),
});

const tree = new FileTreeView({
  supported: hasFolderAccess,
  visible: () => side.showing("files"),
  onOpen: (path) => void openPath(path).catch(reportError),
  onOpenFolder: () => void commands.openFolder().catch(reportError),
  onReopen: () => void reopenFolder().catch(reportError),
  onNewFile: (folder) => void newFileIn(folder).catch(reportError),
  onNewFolder: (folder) => void newFolderIn(folder).catch(reportError),
  dragText: (path) => linkTo(path),
  onContextMenu: (path, kind, at) => treeMenu(path, kind, at),
});

const outline = new OutlineView({
  onJump: jumpToHeading,
  onInsertToc: insertToc,
  visible: () => side.showing("outline"),
});

if (!inVsCode)
  side.addTab({
    id: "files",
    label: "Files",
    shortcut: keys("Ctrl+Shift+E"),
    el: tree.el,
    onShow: () => tree.render(),
    focus: () => tree.focus(),
  });
const backlinks = new BacklinksView({
  visible: () => side.showing("links"),
  onOpen: (path, line, from, to) => void openAt(path, line, from, to).catch(reportError),
  onFindMentions: () => findMentionsOfCurrent(),
  onLinkMention: (path, mention) => linkMention(path, mention),
});

side.addTab({
  id: "outline",
  label: "Outline",
  shortcut: keys("Ctrl+Shift+O"),
  el: outline.el,
  onShow: () => outline.render(),
  focus: () => outline.focus(),
});
side.addTab({
  id: "links",
  label: "Links",
  el: backlinks.el,
  onShow: () => refreshBacklinks(),
});
fileChip.prepend(side.button);
app.append(side.panel);
side.restore("outline");
app.toggleAttribute("data-side", side.isOpen);

/** Headings and links of every note in the folder (link checks, completion, backlinks). */
const index = new WorkspaceIndex(workspace, workerIndexer());
// Other files changed: their headings may fix (or break) this document's links.
index.subscribe(() => {
  if (latest) scheduleAnalysis(latest, latestSource);
  refreshBacklinks();
});

let lastHost: WorkspaceHost | null = null;
workspace.subscribe(() => {
  if (workspace.host !== lastHost) {
    lastHost = workspace.host;
    imageUrls.setHost(lastHost);
    history.clear();
    index.clear();
  }
  if (workspace.host) void index.sync();
  // The cross-file link checks wait for a listing (and change with it).
  if (latest) scheduleAnalysis(latest, latestSource);
  tree.setWorkspace(workspace.host?.name ?? null, workspace.host ? workspace.listing : null);
  closeFolderItem.hidden = !workspace.host;
  updateTitle();
});

/** Highlight the section the reader is in: at the cursor when editing, at the top when reading. */
function updateSection(): void {
  if (!latest || !side.showing("outline")) return;
  const line =
    mode === "preview"
      ? // Probe just below the floating toolbars, where a jumped-to heading lands.
        Math.floor(previewTopLine(previewPane, 72))
      : view.state.doc.lineAt(view.state.selection.main.head).number;
  outline.setCurrent(sectionAt(latest.headings, line));
}

let sectionFrame = 0;
previewPane.addEventListener(
  "scroll",
  () => {
    if (mode !== "preview" || !side.showing("outline")) return;
    cancelAnimationFrame(sectionFrame);
    sectionFrame = requestAnimationFrame(updateSection);
  },
  { passive: true },
);

function jumpToHeading(heading: Heading): void {
  outline.setCurrent(latest?.headings.indexOf(heading) ?? -1);
  if (mode === "preview") {
    previewPane
      .querySelector(`[id="${CSS.escape(heading.id)}"]`)
      ?.scrollIntoView({ block: "start" });
    return;
  }
  const pos = view.state.doc.line(Math.min(heading.line, view.state.doc.lines)).from;
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: "start", yMargin: 56 }),
  });
  view.focus();
}

/** Insert a table of contents at the cursor, or refresh the one the document already has. */
function insertToc(): void {
  renderNow();
  const source = view.state.doc.toString();
  const blocks = (latest?.tree.children ?? []).flatMap((n) =>
    n.position ? [{ start: n.position.start.line, end: n.position.end.line }] : [],
  );
  const change = upsertToc(source, view.state.selection.main.head, latest?.headings ?? [], blocks);
  if (!change) return;
  // A new TOC lands at the cursor, so show where; refreshing one in place needs no switch.
  if (mode === "preview" && !findToc(source)) setMode("edit");
  view.dispatch({ changes: change, userEvent: "input.toc", scrollIntoView: true });
  renderNow();
}

function setMode(next: Mode, initial = false): void {
  if (next === mode && !initial) return;

  // Capture the reader's position in whatever is currently visible.
  const line = initial ? 1 : mode === "edit" ? editorTopLine(view) : previewTopLine(previewPane);
  const cursorLine = view.state.doc.lineAt(view.state.selection.main.head).number;
  const from = mode;

  mode = next;
  if (next !== "split") lastSingleMode = next;
  app.dataset.mode = next;
  toggle.set(next);
  scrollSync.enabled = next === "split";
  try {
    localStorage.setItem(MODE_KEY, next);
  } catch {
    /* ignore */
  }
  saveTabState();

  if (next !== "edit") renderNow();
  updateSection();
  if (initial) return;

  view.requestMeasure();
  requestAnimationFrame(() => {
    if (next === "edit") {
      scrollEditorToLine(view, line);
      view.focus();
    } else if (next === "preview") {
      scrollPreviewToLine(previewPane, line);
      if (from === "edit") preview.flashLine(cursorLine);
      previewPane.focus({ preventScroll: true });
    } else {
      scrollEditorToLine(view, line);
      scrollPreviewToLine(previewPane, line);
    }
    // A hidden editor only has estimated line heights; once CodeMirror has
    // measured the real ones, correct the position.
    if (next !== "preview") setTimeout(() => scrollEditorToLine(view, line), 80);
  });
}

// ── File commands ────────────────────────────────────────────

function loadFile(file: OpenedFile): void {
  current = file;
  savedContent = file.content;
  setDoc(view, file.content);
  updateTitle();
  tree.setCurrent(file.path ?? null);
  refreshBacklinks();
  renderNow();
  previewPane.scrollTop = 0;
  view.scrollDOM.scrollTop = 0;
}

/** Before replacing the document: offer to save unsaved changes. false if the user cancelled. */
async function guardUnsaved(): Promise<boolean> {
  if (!isDirty()) return true;
  const choice = await askToSave(current.name);
  if (choice === "cancel") return false;
  if (choice === "discard") return true;
  await commands.save();
  return !isDirty();
}

/** A Markdown link (or image) from the open document to a workspace file. */
function linkTo(path: string): string {
  const href = hrefFor(current.path ? relativePath(current.path, path) : path);
  return isImage(path) ? imageMarkdown(stem(path), href) : `[${stem(path)}](${href})`;
}

// ── Following links ──────────────────────────────────────────

const history = new NavHistory();

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function decodeHrefPath(href: string): string {
  const path = href.split("#")[0];
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}

/** Where the reader is: the open file and the line at the top of the visible pane. */
function here(): Location | null {
  if (!current.path) return null;
  const line = mode === "edit" ? editorTopLine(view) : previewTopLine(previewPane);
  return { path: current.path, line: Math.max(1, Math.floor(line)) };
}

/**
 * Open a file of the workspace. false if it was not opened (cancelled, or not Markdown: those
 * open in a browser tab). Records the previous file for Back unless `record` is false.
 */
async function openPath(path: string, record = true): Promise<boolean> {
  const host = workspace.host;
  if (!host) return false;
  if (path === current.path) return true;
  if (vscode) {
    vscode.postMessage({ type: "open", path });
    return false;
  }
  if (!isMarkdown(path)) {
    // Not something the editor shows: the desktop app hands it to the system's app for it.
    const absolute = inTauri && host instanceof BrowserHost ? absolutePath(host.root, path) : null;
    if (absolute) {
      await openWithSystem(absolute);
      return false;
    }
    // In the browser, a new tab shows it.
    const url = URL.createObjectURL(await host.readBlob(path));
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return false;
  }
  const from = here();
  if (!(await guardUnsaved())) return false;
  const [content, stat] = await Promise.all([host.read(path), host.stat(path)]);
  loadFile({ name: basename(path), content, handle: null, path, modified: stat?.modified });
  if (record && from) history.push(from);
  return true;
}

/** Scroll to a heading (by id, or by text for wiki links), or else to a line. */
function reveal(anchor: string | null, line?: number): void {
  const headings = latest?.headings ?? [];
  if (anchor) {
    const heading = findHeading(headings, anchor);
    if (heading) {
      jumpToHeading(heading);
      return;
    }
  }
  if (line === undefined) return;
  requestAnimationFrame(() => {
    if (mode !== "edit") scrollPreviewToLine(previewPane, line);
    if (mode !== "preview") scrollEditorToLine(view, line);
  });
}

/** Show the notes that link to the open one. */
function refreshBacklinks(): void {
  const path = workspace.host ? current.path : undefined;
  const note = path ? { path, name: stem(path) } : null;
  backlinks.update(note, path ? index.backlinks(path) : [], index.complete);
}

/** Open a file at a line; in the editor, select the given range (a backlink). */
async function openAt(path: string, line: number, from: number, to: number): Promise<void> {
  if (vscode && path !== current.path) {
    vscode.postMessage({ type: "open", path, line });
    return;
  }
  if (!(await openPath(path))) return;
  if (mode === "preview") {
    reveal(null, line);
    return;
  }
  const end = Math.min(to, view.state.doc.length);
  view.dispatch({
    selection: { anchor: Math.min(from, end), head: end },
    effects: EditorView.scrollIntoView(Math.min(from, end), { y: "center" }),
  });
  view.focus();
}

/** Mentions of the open note's name in the other notes, without a link. */
async function findMentionsOfCurrent(): Promise<MentionGroup[]> {
  const host = workspace.host;
  const path = current.path;
  if (!host || !path) return [];
  const groups: MentionGroup[] = [];
  for (const file of workspace.files) {
    if (file === path || !isMarkdown(file)) continue;
    const mentions = findMentions(await host.read(file), stem(path));
    if (mentions.length) groups.push({ path: file, mentions });
  }
  return groups;
}

/** Replace a mention in another note with a wiki link to the open note. */
async function linkMention(path: string, mention: Mention): Promise<void> {
  const host = workspace.host;
  if (!host || !current.path) return;
  const text = await host.read(path);
  if (text.slice(mention.from, mention.to) !== mention.text) return; // changed meanwhile
  const link = mentionLink(mention.text, wikiTarget(current.path, workspace.files));
  await host.write(path, text.slice(0, mention.from) + link + text.slice(mention.to));
  await index.sync();
}

// ── Renaming headings and files ──────────────────────────────

/** A dialog body listing files and how many links in each would change. */
function changeSummary(intro: string, items: { path: string; count: number }[]): Node[] {
  const p = document.createElement("p");
  p.textContent = intro;
  const list = document.createElement("ul");
  for (const { path, count } of items) {
    const li = document.createElement("li");
    const code = document.createElement("code");
    code.textContent = path;
    li.append(code, ` (${count} ${count === 1 ? "link" : "links"})`);
    list.append(li);
  }
  return [p, list];
}

/** F2 on a heading line: rename it and update the links that point at it. */
function renameHeadingAtCursor(): boolean {
  renderNow();
  const line = view.state.doc.lineAt(view.state.selection.main.head).number;
  const heading = latest?.headings.find((h) => h.line === line);
  if (!heading) return false;
  void renameHeading(heading).catch(reportError);
  return true;
}

async function renameHeading(heading: Heading): Promise<void> {
  const docLine = view.state.doc.line(heading.line);
  const written = headingContent(docLine.text);
  const text = await askText("Rename heading", "New heading text", written, {
    action: "Rename",
    validate: (v) => (v.trim() ? null : "Enter the heading text"),
  });
  if (!text || text === written) return;
  const before = view.state.doc.toString();
  let after =
    before.slice(0, docLine.from) +
    withHeadingContent(docLine.text, text) +
    before.slice(docLine.to);
  const position = latest?.headings.indexOf(heading) ?? -1;
  const renamed = headingsOf(parseMarkdown(after))[position];
  const path = current.path ?? "";
  const rename = {
    target: path,
    oldId: heading.id,
    newId: renamed?.id ?? heading.id,
    oldText: heading.text,
    newText: renamed?.text ?? text,
  };
  after = applyTextChanges(after, rewriteHeadingLinks(after, path, rename, workspace.files));

  // Other notes that link to this heading.
  const host = workspace.host;
  const others: { path: string; source: string; changes: TextChange[] }[] = [];
  if (host && current.path) {
    const linking = new Set(index.backlinks(current.path).map((b) => b.path));
    linking.delete(current.path);
    for (const p of linking) {
      const source = await host.read(p);
      const changes = rewriteHeadingLinks(source, p, rename, workspace.files);
      if (changes.length) others.push({ path: p, source, changes });
    }
  }
  if (others.length) {
    const answer = await showDialog({
      title: `Rename "${heading.text}" to "${rename.newText}"?`,
      body: changeSummary(
        "Links to this heading in these notes will be updated too:",
        others.map((o) => ({ path: o.path, count: o.changes.length })),
      ),
      buttons: [
        { label: "Rename", value: true, primary: true },
        { label: "Cancel", value: false },
      ],
    });
    if (!answer?.value) return;
  }
  // The document changes through the editor, so Ctrl+Z undoes it there.
  if (view.state.doc.toString() !== before) return; // edited meanwhile
  const change = minimalChange(before, after);
  if (change) view.dispatch({ changes: change, userEvent: "input.rename" });
  renderNow();
  for (const o of others) {
    const fresh = await host!.read(o.path);
    if (fresh !== o.source) continue; // changed meanwhile: leave it to the link check
    await host!.write(o.path, applyTextChanges(o.source, o.changes));
  }
  if (others.length) await index.sync();
}

/** Rename or move a file or folder, updating every link to (and inside) what moves. */
async function renameEntry(oldPath: string, kind: "file" | "folder"): Promise<void> {
  const host = workspace.host;
  if (!host) return;
  const inside = (p?: string) => !!p && (p === oldPath || p.startsWith(`${oldPath}/`));
  if (inside(current.path) && !(await guardUnsaved())) return;
  const name = basename(oldPath);
  const start = oldPath.length - name.length;
  const next = await askText(
    kind === "file" ? "Rename or move file" : "Rename or move folder",
    "Path in the folder",
    oldPath,
    {
      action: "Rename",
      select: [start, start + (kind === "file" ? stem(name).length : name.length)],
      validate: (v) => {
        const p = normalize(v.trim());
        if (!p) return "Enter a path inside the folder";
        if (p === oldPath) return null;
        if (workspace.has(p) || workspace.hasFolder(p)) return "That name is taken";
        if (kind === "folder" && p.startsWith(`${oldPath}/`))
          return "A folder cannot move into itself";
        return null;
      },
    },
  );
  const newPath = next ? normalize(next) : null;
  if (!newPath || newPath === oldPath) return;
  const moved = (p: string): string | null =>
    kind === "file"
      ? p === oldPath
        ? newPath
        : null
      : p.startsWith(`${oldPath}/`)
        ? `${newPath}${p.slice(oldPath.length)}`
        : null;
  const oldFiles = workspace.files;
  const newFiles = oldFiles.map((f) => moved(f) ?? f);

  const updates = new Map<string, { next: string; count: number }>();
  for (const f of oldFiles.filter(isMarkdown)) {
    const source = await host.read(f);
    const changes = rewriteForMove(source, f, moved(f) ?? f, moved, oldFiles, newFiles);
    if (changes.length)
      updates.set(f, { next: applyTextChanges(source, changes), count: changes.length });
  }
  const elsewhere = [...updates].filter(([f]) => !moved(f));
  if (elsewhere.length) {
    const answer = await showDialog({
      title: `Move ${name} to ${newPath}?`,
      body: changeSummary(
        "Links in these notes will be updated:",
        elsewhere.map(([path, u]) => ({ path, count: u.count })),
      ),
      buttons: [
        { label: "Move and update links", value: true, primary: true },
        { label: "Cancel", value: false },
      ],
    });
    if (!answer?.value) return;
  }

  const oldFolders = kind === "folder" ? workspace.folders.filter(inside) : [];
  if (kind === "folder") {
    await host.createFolder(newPath);
    for (const f of oldFolders)
      if (f !== oldPath) await host.createFolder(newPath + f.slice(oldPath.length));
  }
  for (const f of oldFiles) {
    const to = moved(f);
    if (!to) continue;
    const update = updates.get(f);
    await host.write(to, update ? update.next : await host.readBlob(f));
  }
  for (const [f, update] of elsewhere) await host.write(f, update.next);
  for (const f of oldFiles) if (moved(f)) await host.remove(f);
  // Folders go only once empty: anything the listing skips (hidden folders) stays where it was.
  for (const f of oldFolders.sort((a, b) => b.length - a.length))
    await host.remove(f, { onlyIfEmpty: true }).catch(() => {});
  for (const f of oldFiles) {
    const to = moved(f);
    if (to) history.rename(f, to);
  }

  // The open document moved or had its links rewritten: show the file as it is on disk now.
  if (current.path && (moved(current.path) || updates.has(current.path))) {
    const path = moved(current.path) ?? current.path;
    const content = await host.read(path);
    const change = minimalChange(view.state.doc.toString(), content);
    current = {
      ...current,
      path,
      name: basename(path),
      modified: (await host.stat(path))?.modified,
    };
    savedContent = content;
    if (change) view.dispatch({ changes: change, annotations: Transaction.addToHistory.of(false) });
    tree.setCurrent(path);
    updateTitle();
  }
  await workspace.refresh();
  await index.sync();
}

/** Delete a file or folder, saying which links will break. */
async function deleteEntry(path: string, kind: "file" | "folder"): Promise<void> {
  const host = workspace.host;
  if (!host) return;
  const targets =
    kind === "file" ? [path] : workspace.files.filter((f) => f.startsWith(`${path}/`));
  const broken = targets
    .flatMap((t) => index.backlinks(t))
    .filter((b) => !targets.includes(b.path));
  const counts = new Map<string, number>();
  for (const b of broken) counts.set(b.path, (counts.get(b.path) ?? 0) + 1);
  const what = kind === "file" ? path : `${path} and the ${targets.length} files in it`;
  const answer = await showDialog({
    title: `Delete ${basename(path)}?`,
    body: counts.size
      ? changeSummary(
          `This deletes ${what}. Links in these notes will no longer work:`,
          [...counts].map(([p, count]) => ({ path: p, count })),
        )
      : `This deletes ${what}. It cannot be undone here.`,
    buttons: [
      { label: "Delete", value: true, primary: true },
      { label: "Cancel", value: false },
    ],
  });
  if (!answer?.value) return;
  await host.remove(path);
  for (const t of targets) history.rename(t, null);
  if (current.path && targets.includes(current.path)) {
    // Keep the text on screen as an unsaved document, so nothing is lost by accident.
    current = { name: current.name, content: "", handle: null };
    savedContent = "";
    tree.setCurrent(null);
    updateTitle();
  }
  await workspace.refresh();
}

function treeMenu(path: string, kind: "file" | "folder", at: { x: number; y: number }): void {
  const run = (fn: () => Promise<unknown>) => () => void fn().catch(reportError);
  showMenu(
    [
      ...(kind === "file"
        ? [{ label: "Open", run: run(() => openPath(path)) }]
        : [
            { label: "New file here…", run: run(() => newFileIn(path)) },
            { label: "New folder here…", run: run(() => newFolderIn(path)) },
          ]),
      { label: "Rename or move…", run: run(() => renameEntry(path, kind)) },
      { label: "Delete…", danger: true, run: run(() => deleteEntry(path, kind)) },
    ],
    at,
  );
}

/** Create a note a wiki link points at (the link check's fix), without opening it. */
async function createNote(path: string): Promise<void> {
  const host = workspace.host;
  if (!host || workspace.has(path)) return;
  await host.write(path, `# ${stem(path)}\n`);
  await workspace.refresh();
}

/** Offer to create a missing Markdown file a link points at. */
async function offerCreate(path: string): Promise<boolean> {
  const host = workspace.host;
  if (!host || !isMarkdown(path)) {
    reportError(new Error(`${path} does not exist in this folder`));
    return false;
  }
  const answer = await showDialog({
    title: `${basename(path)} does not exist`,
    body: `Create ${path}?`,
    buttons: [
      { label: "Create", value: true, primary: true },
      { label: "Cancel", value: false },
    ],
  });
  if (!answer?.value) return false;
  await host.write(path, `# ${stem(path)}\n`);
  await workspace.refresh();
  return true;
}

/**
 * Follow a link from the open document: a relative path, or (with `wikiTarget`) a wiki link
 * resolved like Obsidian. A link to a missing Markdown file offers to create it.
 */
async function followHref(href: string, wikiTarget?: string): Promise<void> {
  if (EXTERNAL.test(href)) {
    if (inTauri) await openExternal(href);
    else window.open(href, "_blank", "noopener,noreferrer");
    return;
  }
  if (href.startsWith("#") && wikiTarget === undefined) {
    reveal(decode(href.slice(1)));
    return;
  }
  if (!workspace.host) {
    reportError(new Error("Open the folder this document is in to follow links to other files."));
    return;
  }
  const from = current.path ?? "";
  let path: string | null;
  let anchor: string | null;
  if (wikiTarget !== undefined) {
    const hash = href.indexOf("#");
    anchor = hash === -1 ? null : decode(href.slice(hash + 1));
    if (!wikiTarget) {
      reveal(anchor);
      return;
    }
    path = resolveWiki(wikiTarget, workspace.files, from).path;
    if (!path) {
      const hasExt = /\.[a-z0-9]+$/i.test(basename(wikiTarget));
      const created = join(dirname(from), hasExt ? wikiTarget : `${wikiTarget}.md`);
      if (!created || !(await offerCreate(created))) return;
      path = created;
    }
  } else {
    const resolved = resolveHref(from, href);
    if (!resolved) return;
    anchor = resolved.anchor;
    path = workspace.actual(resolved.path);
    if (!path) {
      if (!(await offerCreate(resolved.path))) return;
      path = resolved.path;
    }
  }
  if (vscode && path !== current.path && isMarkdown(path)) {
    // VS Code opens it; the text editor needs a line, Markdown Studio takes the heading.
    const line = anchor ? headingLine(index.headingsOf(path) ?? [], anchor) : undefined;
    vscode.postMessage({ type: "open", path, anchor: anchor ?? undefined, line });
    return;
  }
  if (await openPath(path)) reveal(anchor);
}

/** The line of the heading an anchor names (by id, or by text for wiki links). */
function findHeading(headings: Heading[], anchor: string): Heading | undefined {
  const slug = slugify(anchor);
  return (
    headings.find((h) => h.id === anchor) ??
    headings.find((h) => h.id === slug || slugify(h.text) === slug)
  );
}
function headingLine(headings: Heading[], anchor: string): number | undefined {
  return findHeading(headings, anchor)?.line;
}

/** Ctrl+click on a link in the editor. */
function openLinkAt(link: LinkAt): void {
  if (link.kind === "wiki") {
    const anchor = link.anchor ? `#${encodeURIComponent(link.anchor)}` : "";
    void followHref(`${encodeURI(link.target)}${anchor}`, link.target).catch(reportError);
  } else {
    const href = link.href.startsWith("<") ? link.href.slice(1, -1) : link.href;
    void followHref(href).catch(reportError);
  }
}

async function goBack(): Promise<void> {
  const to = history.goBack(here());
  if (to && workspace.has(to.path) && (await openPath(to.path, false))) reveal(null, to.line);
}

async function goForward(): Promise<void> {
  const to = history.goForward(here());
  if (to && workspace.has(to.path) && (await openPath(to.path, false))) reveal(null, to.line);
}

/** Save a pasted image next to the document (in its `assets/` folder if there is one). */
async function saveImageToWorkspace(image: Blob, name: string): Promise<string> {
  const host = workspace.host!;
  const docFolder = dirname(current.path!);
  const assets = join(docFolder, "assets")!;
  const folder = workspace.hasFolder(assets) ? assets : docFolder;
  const dot = name.lastIndexOf(".");
  let path = join(folder, name)!;
  for (let n = 1; workspace.has(path); n++)
    path = join(folder, `${name.slice(0, dot)}-${n}${name.slice(dot)}`)!;
  await host.write(path, image);
  await workspace.refresh();
  return relativePath(current.path!, path);
}

async function saveToWorkspace(content: string): Promise<boolean> {
  const host = workspace.host!;
  const path = current.path!;
  const stat = await host.stat(path);
  if (stat && current.modified !== undefined && stat.modified !== current.modified)
    if (!(await confirmOverwrite(basename(path)))) return false;
  await host.write(path, content);
  current.modified = (await host.stat(path))?.modified;
  savedContent = content;
  updateTitle();
  if (!stat) void workspace.refresh();
  else void index.sync();
  return true;
}

async function confirmOverwrite(name: string): Promise<boolean> {
  const answer = await showDialog({
    title: `${name} changed on disk`,
    body: "Another program changed this file after it was opened here. Save anyway and replace those changes?",
    buttons: [
      { label: "Overwrite", value: true, primary: true },
      { label: "Cancel", value: false },
    ],
  });
  return !!answer?.value;
}

/**
 * Save a single file (no folder) back to its file. After a restart the browser may ask for
 * permission again; a cancelled prompt leaves the changes unsaved.
 */
async function saveToFile(handle: FileSystemFileHandle, content: string): Promise<void> {
  if (!(await hasPermission(handle, true))) return;
  const before = await handle.getFile().catch(() => null);
  if (before && current.modified !== undefined && before.lastModified !== current.modified)
    if (!(await confirmOverwrite(handle.name))) return;
  await saveToHandle(handle, content);
  current.modified = (await handle.getFile()).lastModified;
  savedContent = content;
  updateTitle();
}

/** If the open file was changed by another program and has no unsaved edits here, reload it. */
async function reloadIfChanged(): Promise<void> {
  const host = workspace.host;
  const path = current.path;
  if (!host || !path) return;
  const stat = await host.stat(path);
  if (!stat || stat.modified === current.modified || path !== current.path || isDirty()) return;
  const content = await host.read(path);
  const before = view.state.doc.toString();
  const change = minimalChange(before, content);
  current.modified = stat.modified;
  savedContent = content;
  if (change) view.dispatch({ changes: change, annotations: Transaction.addToHistory.of(false) });
  updateTitle();
}

function rememberFolderOpen(open: boolean): void {
  try {
    localStorage.setItem(FOLDER_OPEN_KEY, String(open));
  } catch {
    /* ignore */
  }
}

/**
 * Open `host` as the workspace. The document stays unless it belonged to the previous folder;
 * an untouched document is replaced by the folder's README or index.
 */
async function openWorkspace(
  host: WorkspaceHost,
  handle?: FileSystemDirectoryHandle,
  restoring = false,
): Promise<void> {
  if (!restoring && current.path && !(await guardUnsaved())) return;
  await workspace.open(host);
  watchWorkspace(host);
  pendingFolder = null;
  tree.setPending(null);
  rememberFolderOpen(true);
  if (handle) void addRecent({ kind: "folder", name: host.name, handle });

  if (restoring && draftPath && workspace.has(draftPath)) {
    // The draft was this folder's file: reattach it, keeping its unsaved edits.
    const path = workspace.actual(draftPath)!;
    current.path = path;
    current.name = basename(path);
    savedContent = await host.read(path);
    current.modified = (await host.stat(path))?.modified;
    tree.setCurrent(path);
    updateTitle();
  } else if (!restoring) {
    const landing = ["README.md", "readme.md", "index.md"].find((f) => workspace.has(f));
    if (current.path || (!isDirty() && !current.handle && landing)) {
      if (landing) await openPath(workspace.actual(landing)!);
      else loadFile({ name: "Untitled.md", content: "", handle: null });
    }
  }
  // Relative images and links now resolve against the folder.
  preview.refresh();
  if (!restoring) side.open("files");
}

/** The desktop app watches the open folder (the browser looks again on focus instead). */
let stopWatching: (() => void) | null = null;
let watching = 0;
function watchWorkspace(host: WorkspaceHost | null): void {
  stopWatching?.();
  stopWatching = null;
  const started = ++watching;
  const root = host instanceof BrowserHost ? (host.root as { path?: unknown }).path : undefined;
  if (!inTauri || typeof root !== "string") return;
  watchFolder(root, () => {
    filesChanged();
    void reloadIfChanged().catch(() => undefined);
  })
    .then((stop) => {
      if (started === watching) stopWatching = stop;
      else stop(); // another folder was opened (or this one closed) meanwhile
    })
    .catch((err) => console.warn("Not watching the folder for changes", err));
}

async function reopenFolder(): Promise<void> {
  const entry = pendingFolder;
  if (!entry) return;
  if (!(await hasPermission(entry.handle, true))) return;
  await openWorkspace(new BrowserHost(entry.handle as FileSystemDirectoryHandle), undefined, true);
}

async function closeWorkspace(): Promise<void> {
  if (current.path && !(await guardUnsaved())) return;
  if (current.path) {
    // Keep the text on screen, detached from the folder it no longer has access to.
    current = { name: current.name, content: savedContent, handle: null };
    savedContent = "";
  }
  workspace.close();
  watchWorkspace(null);
  rememberFolderOpen(false);
  tree.setCurrent(null);
  updateTitle();
}

const validName = (folder: string) => (value: string) => {
  const name = value.trim();
  if (!name) return "Enter a name";
  if (/[\\:*?"<>|]/.test(name)) return 'A name cannot contain \\ : * ? " < > |';
  const path = join(folder, name);
  if (!path) return "That is outside the folder";
  if (workspace.has(path) || workspace.hasFolder(path) || workspace.has(`${path}.md`))
    return "That name is taken";
  return null;
};

async function newFileIn(folder: string): Promise<void> {
  const host = workspace.host;
  if (!host) return;
  const name = await askText(
    "New file",
    folder ? `In ${folder}/` : "In the folder root",
    "Untitled.md",
    {
      action: "Create",
      select: [0, "Untitled".length],
      validate: validName(folder),
    },
  );
  if (!name) return;
  const path = join(folder, /\.[a-z0-9]+$/i.test(name) ? name : `${name}.md`)!;
  if (!(await guardUnsaved())) return;
  await host.write(path, "");
  await workspace.refresh();
  await openPath(path);
  setMode("edit");
  view.focus();
}

async function newFolderIn(folder: string): Promise<void> {
  const host = workspace.host;
  if (!host) return;
  const name = await askText("New folder", folder ? `In ${folder}/` : "In the folder root", "", {
    action: "Create",
    validate: validName(folder),
  });
  if (!name) return;
  await host.createFolder(join(folder, name)!);
  await workspace.refresh();
}

/** A dialog-picked file: inside the workspace it becomes a workspace document. */
async function adopt(file: OpenedFile): Promise<OpenedFile> {
  const host = workspace.host;
  if (!(host instanceof BrowserHost) || !file.handle) return file;
  const path = await host.pathOf(file.handle);
  return path ? { ...file, path } : file;
}

const commands = {
  async new() {
    if (!(await guardUnsaved())) return;
    loadFile({ name: "Untitled.md", content: "", handle: null });
    setMode("edit");
  },
  async open() {
    if (!(await guardUnsaved())) return;
    const host = workspace.host;
    const file = await openFile(host instanceof BrowserHost ? host.root : undefined);
    if (!file) return;
    const adopted = await adopt(file);
    loadFile(adopted);
    if (!adopted.path && file.handle)
      void addRecent({ kind: "file", name: file.name, handle: file.handle });
  },
  async openFolder() {
    const handle = await pickFolder();
    if (handle) await openWorkspace(new BrowserHost(handle), handle);
  },
  async closeFolder() {
    await closeWorkspace();
  },
  async save() {
    const content = view.state.doc.toString();
    if (current.path && workspace.host) {
      await saveToWorkspace(content);
    } else if (current.handle) {
      await saveToFile(current.handle as FileSystemFileHandle, content);
    } else {
      await commands.saveAs();
    }
  },
  async saveAs() {
    const content = view.state.doc.toString();
    const host = workspace.host;
    const file = await saveAs(
      current.name,
      content,
      host instanceof BrowserHost ? host.root : undefined,
    );
    if (file) {
      current = await adopt(file);
      if (current.path) {
        current.modified = (await workspace.host?.stat(current.path))?.modified;
        void workspace.refresh();
      }
      savedContent = content;
      tree.setCurrent(current.path ?? null);
      updateTitle();
    }
  },
  async exportHtml() {
    const html = await exportHtml(await settledPreview(), documentTitle());
    const host = workspace.host;
    await saveExport(
      `${stem(current.name)}.html`,
      html,
      { description: "Web page", mime: "text/html", extension: ".html" },
      host instanceof BrowserHost ? host.root : undefined,
    );
  },
  async print() {
    const html = await exportHtml(await settledPreview(), documentTitle(), "light");
    await (inTauri && onMac ? printInBrowser(html) : printHtml(html));
  },
  async copyHtml() {
    const root = await settledPreview();
    const copy = await staticCopy(root);
    const html = `<article class="markdown-body">${copy.innerHTML}</article>`;
    // The desktop app writes through the system clipboard: WebKit may refuse a write that
    // comes after the awaits above.
    if (inTauri) return copyRichText(html, root.innerText);
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([root.innerText], { type: "text/plain" }),
      }),
    ]);
  },
};

/** The preview, up to date with the editor and done with highlighting, diagrams and images. */
async function settledPreview(): Promise<HTMLElement> {
  renderNow();
  await preview.settled();
  return previewRoot;
}

/** The exported document's title: its first heading, else the file name. */
function documentTitle(): string {
  return latest?.headings.find((h) => h.depth === 1)?.text ?? stem(current.name);
}
type Command = keyof typeof commands;

async function openRecent(entry: RecentEntry): Promise<void> {
  if (!(await hasPermission(entry.handle, true))) return;
  try {
    if (entry.kind === "folder") {
      await openWorkspace(
        new BrowserHost(entry.handle as FileSystemDirectoryHandle),
        entry.handle as FileSystemDirectoryHandle,
      );
      return;
    }
    await openFileHandle(entry.handle as FileSystemFileHandle);
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotFoundError") {
      await removeRecent(entry);
      reportError(new Error(`${entry.name} no longer exists`));
    } else throw err;
  }
}

/** Open a file the browser handed over (recent list, the system's "Open with"). */
async function openFileHandle(handle: FileSystemFileHandle): Promise<void> {
  if (!(await guardUnsaved())) return;
  const file = await handle.getFile();
  loadFile(
    await adopt({
      name: file.name,
      content: await file.text(),
      handle,
      modified: file.lastModified,
    }),
  );
  void addRecent({ kind: "file", name: file.name, handle });
}

let recentEntries: RecentEntry[] = [];
async function renderRecent(): Promise<void> {
  recentEntries = hasFolderAccess ? await getRecent() : [];
  const buttons = recentEntries.map((entry, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.recent = String(i);
    b.textContent = entry.name;
    const kind = document.createElement("kbd");
    kind.textContent = entry.kind === "folder" ? "folder" : "file";
    b.append(kind);
    return b;
  });
  const heading = document.createElement("div");
  heading.className = "file-menu-heading";
  heading.textContent = "Recent";
  recentEl.replaceChildren(heading, ...buttons);
  recentEl.hidden = !buttons.length;
}

fileNameEl.addEventListener("click", () => {
  fileMenu.hidden = !fileMenu.hidden;
  if (!fileMenu.hidden) void renderRecent();
});
fileMenu.addEventListener("click", (e) => {
  const button = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!button) return;
  fileMenu.hidden = true;
  const recent = button.dataset.recent;
  if (recent !== undefined) {
    void openRecent(recentEntries[Number(recent)]).catch(reportError);
    return;
  }
  const cmd = button.dataset.cmd as Command | undefined;
  if (cmd) void commands[cmd]().catch(reportError);
});
document.addEventListener("pointerdown", (e) => {
  if (!fileChip.contains(e.target as Node)) fileMenu.hidden = true;
});

function reportError(err: unknown): void {
  console.error(err);
  alert(err instanceof Error ? err.message : String(err));
}

// ── Global shortcuts ─────────────────────────────────────────

window.addEventListener(
  "keydown",
  (e) => {
    if (inVsCode) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    // Alt+Left / Alt+Right: back and forward through linked files (only when there is
    // somewhere to go, so the editor keeps the keys otherwise).
    if (e.altKey && !mod && !e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const back = e.key === "ArrowLeft";
      if (back ? !history.canGoBack : !history.canGoForward) return;
      e.preventDefault();
      e.stopPropagation();
      void (back ? goBack() : goForward()).catch(reportError);
      return;
    }
    if (!mod) return;
    const key = e.key.toLowerCase();
    let handled = true;
    if (e.altKey) {
      if (key === "o" && e.shiftKey && hasFolderAccess)
        void commands.openFolder().catch(reportError);
      else handled = false;
    } else if (key === "k" && e.shiftKey) compat.toggle();
    else if (key === "o" && e.shiftKey) side.toggle("outline");
    else if (key === "e" && e.shiftKey) side.toggle("files");
    else if (key === "e" && !e.shiftKey) setMode(mode === "edit" ? "preview" : "edit");
    else if (key === "\\") setMode(mode === "split" ? lastSingleMode : "split");
    else if (key === "s" && e.shiftKey) void commands.saveAs().catch(reportError);
    else if (key === "s") void commands.save().catch(reportError);
    else if (key === "o" && !e.shiftKey) void commands.open().catch(reportError);
    else if (key === "n" && !e.shiftKey) void commands.new().catch(reportError);
    else if (key === "p" && !e.shiftKey) void commands.print().catch(reportError);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  },
  { capture: true },
);

// The browser's own Print command prints the page: make sure the preview is current (in Edit
// mode it may be behind). Ctrl+P goes through commands.print instead.
window.addEventListener("beforeprint", () => renderNow());

// The desktop window asks with the app's own dialog (Save / Don't save / Cancel) instead.
if (inTauri) void guardWindowClose(() => guardUnsaved()).catch(reportError);

window.addEventListener("beforeunload", (e) => {
  if (inVsCode || inTauri) return;
  if ((current.handle || current.path) && isDirty()) e.preventDefault();
});

// The mouse's back and forward buttons would leave the app: use them for linked files.
for (const type of ["mousedown", "mouseup"] as const) {
  window.addEventListener(type, (e) => {
    if (inVsCode || (e.button !== 3 && e.button !== 4)) return;
    e.preventDefault();
    if (type === "mouseup") void (e.button === 3 ? goBack() : goForward()).catch(reportError);
  });
}

// No file watching in the browser: look again when the user comes back to the app.
let lastFocusCheck = 0;
window.addEventListener("focus", () => {
  if (inVsCode || !workspace.host || Date.now() - lastFocusCheck < 1500) return;
  lastFocusCheck = Date.now();
  void workspace.refresh().catch(() => undefined);
  void reloadIfChanged().catch(() => undefined);
  void imageUrls.revalidate().then((changed) => changed && preview.refresh());
});

// ── Drag & drop ──────────────────────────────────────────────

let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types.includes("Files")) return;
  dragDepth++;
  dropOverlay.hidden = false;
});
window.addEventListener("dragleave", () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    dropOverlay.hidden = true;
  }
});
window.addEventListener("dragover", (e) => {
  if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
});
window.addEventListener("drop", (e) => {
  dragDepth = 0;
  dropOverlay.hidden = true;
  if (e.defaultPrevented) return; // the editor took it (an image dropped onto the text)
  const images = imageFiles(e.dataTransfer?.files);
  if (images.length) {
    // Images go into the document at the cursor; only Markdown files replace it.
    e.preventDefault();
    if (mode === "preview") setMode("edit");
    void insertImages(view, images, imageHost);
    return;
  }
  const item = [...(e.dataTransfer?.items ?? [])].find((i) => i.kind === "file");
  if (!item || inVsCode) return;
  e.preventDefault();
  const reading = readDropped(item);
  void (async () => {
    const dropped = await reading;
    if (!dropped) return;
    if ("folder" in dropped) {
      await openWorkspace(new BrowserHost(dropped.folder), dropped.folder);
      return;
    }
    if (!(await guardUnsaved())) return;
    loadFile(await adopt(dropped.file));
  })().catch(reportError);
});

/**
 * Open what the desktop app was given by path: a folder as the workspace, then a document.
 * Images are inserted into the document, only when dropped (`at`, in CSS pixels): at the drop
 * point over the editor, else at the cursor.
 */
async function openDesktopPaths(paths: string[], at?: { x: number; y: number }): Promise<void> {
  const { folder, file, images } = sortOpened(await Promise.all(paths.map(handleAt)));
  if (at && images.length && !folder && !file) {
    if (mode === "preview") setMode("edit");
    const over = document.elementFromPoint(at.x, at.y);
    const pos = over && view.dom.contains(over) ? (view.posAtCoords(at) ?? undefined) : undefined;
    const files = await Promise.all(images.map((image) => image.getFile()));
    await insertImages(view, files, imageHost, pos);
    return;
  }
  if (folder) await openWorkspace(new BrowserHost(folder), folder);
  if (file) await openFileHandle(file);
}

// On macOS and Linux, files dragged from outside come as the shell's drop events, with paths.
if (inTauri)
  void onDesktopDrop({
    enter: () => (dropOverlay.hidden = false),
    leave: () => (dropOverlay.hidden = true),
    drop: (paths, x, y) => {
      dropOverlay.hidden = true;
      void openDesktopPaths(paths, { x, y }).catch(reportError);
    },
  }).catch(reportError);

// ── Boot ─────────────────────────────────────────────────────

const tabState = inVsCode ? readTabState() : {};
const storedMode = (() => {
  try {
    return localStorage.getItem(MODE_KEY) as Mode | null;
  } catch {
    return null;
  }
})();
const startMode = tabState.mode ?? storedMode;
updateTitle();
setMode(startMode === "edit" || startMode === "split" ? startMode : "preview", true);
renderNow();

/** Reopen the folder that was open last time (silently if the browser still allows it). */
async function restoreFolder(): Promise<void> {
  if (!hasFolderAccess) return;
  try {
    if (localStorage.getItem(FOLDER_OPEN_KEY) !== "true") return;
  } catch {
    return;
  }
  const folder = (await getRecent()).find((r) => r.kind === "folder");
  if (!folder) return;
  if (await hasPermission(folder.handle, false)) {
    await openWorkspace(
      new BrowserHost(folder.handle as FileSystemDirectoryHandle),
      undefined,
      true,
    );
  } else {
    pendingFolder = folder;
    tree.setPending(folder.name);
  }
}
const restoring = inVsCode
  ? Promise.resolve()
  : restoreFolder().catch((err) => console.warn("Could not reopen the folder", err));
if (!inVsCode) {
  void reattachDraft().catch((err) => console.warn("Could not reattach the draft", err));
  // Leaving the page: write the draft now rather than after the debounce.
  window.addEventListener("pagehide", writeDraft);
}

// ── VS Code ──────────────────────────────────────────────────

/**
 * This tab's mode and position. VS Code keeps a webview's state while its tab is hidden or
 * moved, and the page starts again from it.
 */
interface TabState {
  mode?: Mode;
  line?: number;
}
function readTabState(): TabState {
  return (vscode?.getState() as TabState | undefined) ?? {};
}
let tabStateTimer = 0;
function saveTabState(): void {
  if (!vscode || !sync) return; // nothing to remember before the document is in
  clearTimeout(tabStateTimer);
  tabStateTimer = window.setTimeout(() => {
    const line = mode === "edit" ? editorTopLine(view) : previewTopLine(previewPane);
    vscode?.setState({ mode, line } satisfies TabState);
  }, 200);
}
if (vscode) {
  previewPane.addEventListener("scroll", saveTabState, { passive: true });
  view.scrollDOM.addEventListener("scroll", saveTabState, { passive: true });
}

/** Back where this tab was, once the preview has its final layout. */
function restorePosition(line: number): void {
  void preview.settled().then(() =>
    requestAnimationFrame(() => {
      if (mode !== "preview") scrollEditorToLine(view, line);
      if (mode !== "edit") scrollPreviewToLine(previewPane, line);
    }),
  );
}

/**
 * Export in VS Code: the page is built here, VS Code saves it (its save dialog), prints it
 * (through the browser) or copies it.
 */
async function exportForVsCode(command: ExportCommand): Promise<void> {
  if (!vscode) return;
  const name = `${stem(current.name)}.html`;
  if (command === "copyHtml") {
    try {
      await commands.copyHtml(); // rich HTML, if the webview may write the clipboard
    } catch {
      const copy = await staticCopy(await settledPreview());
      const html = `<article class="markdown-body">${copy.innerHTML}</article>`;
      vscode.postMessage({ type: "export", action: "copy", name, html });
    }
    return;
  }
  const print = command === "print";
  const html = await exportHtml(
    await settledPreview(),
    documentTitle(),
    print ? "light" : undefined,
  );
  vscode.postMessage({ type: "export", action: print ? "print" : "save", name, html });
}

let settingsApplied = false;
/** VS Code's settings: on start and whenever they change. */
function applySettings(settings: Settings): void {
  compat.setTargets(settings.targets);
  const wasOn = problemsOn;
  problemsOn = settings.problems;
  // A new tab (nothing remembered) opens in the default mode.
  if (!settingsApplied && !tabState.mode) setMode(settings.defaultMode);
  settingsApplied = true;
  // Targets or reporting changed: analyse again (the extension cleared what it had).
  if (latest && (problemsOn || wasOn)) scheduleAnalysis(latest, latestSource);
}

/** The folder, reached through the extension; null for an untitled document. */
let vsHost: VsCodeHost | null = null;

/** Files changed on disk: list the folder again, reload changed images. */
function filesChanged(): void {
  void workspace.refresh().catch(() => undefined);
  void imageUrls.revalidate().then((changed) => changed && preview.refresh());
}

/** Apply changes that came from VS Code (they are VS Code's to undo, not ours). */
function applyFromHost(edits: TextEdit[]): void {
  if (edits.length)
    view.dispatch({
      changes: edits,
      annotations: [fromHost.of(true), Transaction.addToHistory.of(false)],
    });
}

/** VS Code's text: on open, after a change made elsewhere (undo, another editor), or a refusal. */
function receiveDocument(message: Extract<ToWebview, { type: "document" }>): void {
  const local = view.state.doc.toString();
  current = {
    name: message.name,
    content: message.text,
    handle: null,
    path: message.folder?.path,
  };
  if (!vsHost && message.folder) {
    vsHost = new VsCodeHost(message.folder.name, (m) => vscode?.postMessage(m));
    folderLoading = workspace
      .open(vsHost)
      .catch(reportError)
      .finally(() => (folderLoading = null));
  }
  if (!sync || message.resync) {
    const first = !sync;
    if (sync) sync.reset(message.text, message.version);
    else
      sync = new DocumentSync(message.text, message.version, (edit) =>
        vscode?.postMessage({ type: "edit", ...edit }),
      );
    const change = minimalChange(local, message.text);
    applyFromHost(change ? [change] : []);
    if (first) {
      view.dispatch({ effects: hostReadOnly.reconfigure([]) });
      renderNow();
      const line = readTabState().line;
      if (line && line > 1) restorePosition(line);
    }
  } else {
    applyFromHost(sync.received(message.text, message.version, local, message.applied));
    sync.changed(view.state.doc.toString()); // local edits VS Code has not seen yet
  }
  updateTitle();
}

if (vscode) {
  followVsCodeTheme();
  window.addEventListener("message", (event: MessageEvent<ToWebview>) => {
    const message = event.data;
    switch (message?.type) {
      case "document":
        receiveDocument(message);
        sendProblems();
        break;
      case "ack":
        sync?.ack(message.id, message.version, view.state.doc.toString());
        sendProblems();
        break;
      case "settings":
        applySettings(message);
        break;
      case "command":
        void exportForVsCode(message.command).catch(reportError);
        break;
      case "reject":
        sync?.reject(message.id, view.state.doc.toString());
        break;
      case "fs":
        vsHost?.answer(message);
        break;
      case "files-changed":
        filesChanged();
        break;
      case "reveal": {
        const { anchor, line } = message;
        void preview.settled().then(() => reveal(anchor ?? null, line));
        break;
      }
    }
  });
  vscode.postMessage({ type: "ready" });
}

// ── Installed app ────────────────────────────────────────────

interface LaunchParams {
  files: readonly FileSystemHandle[];
}
interface LaunchQueue {
  setConsumer(consumer: (params: LaunchParams) => void): void;
}

/** A .md file opened from the system (the installed app is registered for Markdown files). */
if (!inVsCode)
  (window as { launchQueue?: LaunchQueue }).launchQueue?.setConsumer((params) => {
    const handle = params.files.find((f): f is FileSystemFileHandle => f.kind === "file");
    if (!handle) return;
    // After the folder is back, so a file inside it opens as part of the folder.
    void restoring.then(() => openFileHandle(handle)).catch(reportError);
  });

/** Files the system asks the desktop app to open: at start-up, or from a later launch. */
if (inTauri)
  void onOpenedPaths((paths) => {
    void restoring.then(() => openDesktopPaths(paths)).catch(reportError);
  }).catch(reportError);

if (import.meta.env.PROD && !inVsCode && !inTauri && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((registration) => {
        watchForUpdates(navigator.serviceWorker, registration, updateNotice(), () =>
          location.reload(),
        );
        setInterval(() => void registration.update().catch(() => undefined), UPDATE_CHECK_MS);
      })
      .catch((err) => console.warn("No offline support", err));
  });
}

if (import.meta.env.DEV) {
  // Lets browser tests open a folder (e.g. an origin-private one) without a picker.
  (window as unknown as Record<string, unknown>).__studio = {
    openFolder: (handle: FileSystemDirectoryHandle) =>
      openWorkspace(new BrowserHost(handle), handle),
    workspace,
    index,
  };
}
