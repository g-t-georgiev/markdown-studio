import "github-markdown-css/github-markdown.css";
import "./style.css";

import { markdownLanguage } from "@codemirror/lang-markdown";
import { EditorView } from "@codemirror/view";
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
  readDroppedFile,
  saveImageNextTo,
  saveAs,
  saveToHandle,
  type OpenedFile,
} from "./files/fileService.ts";
import { linkCompletionSource } from "./links/complete.ts";
import { linkLint, showLinkIssues } from "./links/lint.ts";
import { collectLinks, EMPTY_MODEL, type LinkModel } from "./links/model.ts";
import { validateLinks } from "./links/validate.ts";
import { OutlinePanel } from "./outline/panel.ts";
import { findToc, sectionAt, upsertToc } from "./outline/toc.ts";
import type { RenderedMarkdown } from "./preview/pipeline.ts";
import type { Heading } from "./preview/rehypeHeadings.ts";
import { Preview, toggleTaskMarker } from "./preview/preview.ts";
import welcome from "./sample.md?raw";
import {
  editorTopLine,
  previewTopLine,
  scrollEditorToLine,
  scrollPreviewToLine,
  ScrollSync,
} from "./sync/scroll.ts";
import { ModeToggle, type Mode } from "./ui/modeToggle.ts";

const DRAFT_KEY = "markdown-studio:draft";
const MODE_KEY = "markdown-studio:mode";
const RENDER_DEBOUNCE_MS = 150;

// ── DOM skeleton ─────────────────────────────────────────────

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `
  <div class="file-chip" title="File">
    <button type="button" class="file-name"></button>
    <div class="file-menu" hidden>
      <button type="button" data-cmd="new">New<kbd>Ctrl+N</kbd></button>
      <button type="button" data-cmd="open">Open…<kbd>Ctrl+O</kbd></button>
      <button type="button" data-cmd="save">Save<kbd>Ctrl+S</kbd></button>
      <button type="button" data-cmd="saveAs">Save as…<kbd>Ctrl+Shift+S</kbd></button>
    </div>
  </div>
  <main class="panes">
    <section class="pane editor-pane" aria-label="Markdown source"></section>
    <section class="pane preview-pane" aria-label="Preview" tabindex="-1">
      <article class="markdown-body"></article>
    </section>
  </main>
  <div class="drop-overlay" hidden>Drop a Markdown file to open it</div>
`;

const editorPane = app.querySelector<HTMLElement>(".editor-pane")!;
const previewPane = app.querySelector<HTMLElement>(".preview-pane")!;
const fileChip = app.querySelector<HTMLElement>(".file-chip")!;
const fileNameEl = app.querySelector<HTMLButtonElement>(".file-name")!;
const fileMenu = app.querySelector<HTMLElement>(".file-menu")!;
const dropOverlay = app.querySelector<HTMLElement>(".drop-overlay")!;

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
if (isMac)
  for (const k of fileMenu.querySelectorAll("kbd"))
    k.textContent = k.textContent!.replace("Ctrl+", "⌘");

// ── Document state ───────────────────────────────────────────

let current: OpenedFile = { name: "Untitled.md", content: "", handle: null };
let savedContent = "";

function loadInitialDoc(): string {
  try {
    const draft = localStorage.getItem(DRAFT_KEY);
    if (draft) {
      const parsed = JSON.parse(draft) as { name: string; content: string };
      current.name = parsed.name;
      return parsed.content;
    }
  } catch {
    /* storage unavailable or corrupt: fall through */
  }
  current.name = "Welcome.md";
  savedContent = welcome;
  return welcome;
}

const initialDoc = loadInitialDoc();

// ── Preview ──────────────────────────────────────────────────

const preview = new Preview({
  root: previewPane.querySelector<HTMLElement>(".markdown-body")!,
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
  resolveImage(src) {
    let path = src;
    try {
      path = decodeURIComponent(src);
    } catch {
      /* keep as written */
    }
    return sessionImages.get(src) ?? sessionImages.get(path);
  },
  onRendered(doc, source) {
    latest = doc;
    links = collectLinks(doc.tree, doc.headings);
    outline.update(doc.headings);
    updateSection();
    scheduleAnalysis(doc, source);
  },
});

/** The most recent render: its headings feed the outline. */
let latest: RenderedMarkdown | null = null;
/** Headings, targets and labels of the latest render, for link completion. */
let links: LinkModel = EMPTY_MODEL;

let renderTimer = 0;

/** Images saved beside the document this session, by path: the browser cannot read that folder. */
const sessionImages = new Map<string, string>();

const imageHost: ImageHost = {
  save: (image, name) => saveImageNextTo(current.handle, image, name),
  remember(path, image) {
    const old = sessionImages.get(path);
    if (old) URL.revokeObjectURL(old);
    sessionImages.set(path, URL.createObjectURL(image));
  },
  onError: (err) => reportError(err),
};
function scheduleRender(): void {
  clearTimeout(renderTimer);
  renderTimer = window.setTimeout(renderNow, RENDER_DEBOUNCE_MS);
}
function renderNow(): void {
  clearTimeout(renderTimer);
  preview.render(view.state.doc.toString());
}

// ── Editor ───────────────────────────────────────────────────

const view: EditorView = createEditor({
  parent: editorPane,
  doc: initialDoc,
  onChange(doc) {
    updateTitle();
    persistDraft(doc);
    scheduleRender();
  },
  extensions: [
    compatHighlight,
    linkLint,
    tableAssist,
    imagePaste(imageHost),
    markdownLanguage.data.of({ autocomplete: linkCompletionSource(() => links) }),
    markdownLanguage.data.of({ autocomplete: slashCompletionSource(() => insertToc()) }),
    EditorView.updateListener.of((u) => {
      if (u.selectionSet) updateSection();
    }),
  ],
  extraKeys: [{ key: "Mod-.", run: () => fixAtCursor() }],
});

let draftTimer = 0;
function persistDraft(doc: string): void {
  clearTimeout(draftTimer);
  draftTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ name: current.name, content: doc }));
    } catch {
      /* quota or privacy mode */
    }
  }, 400);
}

function isDirty(): boolean {
  return view.state.doc.toString() !== savedContent;
}

function updateTitle(): void {
  const dirty = isDirty();
  fileNameEl.textContent = current.name;
  fileNameEl.classList.toggle("dirty", dirty);
  document.title = `${dirty ? "● " : ""}${current.name} — Markdown Studio`;
}

// ── Compatibility analyzer ───────────────────────────────

const compat = new CompatPanel({
  onShow: showIssue,
  onFix: fixIssues,
  canFix: (issue) => canFix(issue.feature),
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
    compat.update(evaluate(analyzed.hits));
    showLinkIssues(view, validateLinks(source, doc, doc.headings), source);
  });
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

// ── Outline ──────────────────────────────────────────────────

const outline = new OutlinePanel({
  onJump: jumpToHeading,
  onInsertToc: insertToc,
  onToggle(open) {
    app.toggleAttribute("data-outline", open);
    view.requestMeasure();
    if (open) updateSection();
  },
  shortcut: isMac ? "⌘⇧O" : "Ctrl+Shift+O",
});
fileChip.prepend(outline.button);
app.append(outline.panel);
app.toggleAttribute("data-outline", outline.isOpen);

/** Highlight the section the reader is in: at the cursor when editing, at the top when reading. */
function updateSection(): void {
  if (!latest || !outline.isOpen) return;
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
    if (mode !== "preview" || !outline.isOpen) return;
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
  renderNow();
  previewPane.scrollTop = 0;
  view.scrollDOM.scrollTop = 0;
}

function confirmDiscard(): boolean {
  return !isDirty() || confirm(`Discard unsaved changes to ${current.name}?`);
}

const commands = {
  async new() {
    if (!confirmDiscard()) return;
    loadFile({ name: "Untitled.md", content: "", handle: null });
    setMode("edit");
  },
  async open() {
    if (!confirmDiscard()) return;
    const file = await openFile();
    if (file) loadFile(file);
  },
  async save() {
    const content = view.state.doc.toString();
    if (await saveToHandle(current.handle, content)) {
      savedContent = content;
      updateTitle();
    } else {
      await commands.saveAs();
    }
  },
  async saveAs() {
    const content = view.state.doc.toString();
    const file = await saveAs(current.name, content);
    if (file) {
      current = { ...file };
      savedContent = content;
      updateTitle();
      persistDraft(content);
    }
  },
};
type Command = keyof typeof commands;

fileNameEl.addEventListener("click", () => (fileMenu.hidden = !fileMenu.hidden));
fileMenu.addEventListener("click", (e) => {
  const cmd = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-cmd]")?.dataset
    .cmd as Command;
  fileMenu.hidden = true;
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
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (!mod || e.altKey) return;
    const key = e.key.toLowerCase();
    let handled = true;
    if (key === "k" && e.shiftKey) compat.toggle();
    else if (key === "o" && e.shiftKey) outline.toggle();
    else if (key === "e" && !e.shiftKey) setMode(mode === "edit" ? "preview" : "edit");
    else if (key === "\\") setMode(mode === "split" ? lastSingleMode : "split");
    else if (key === "s" && e.shiftKey) void commands.saveAs().catch(reportError);
    else if (key === "s") void commands.save().catch(reportError);
    else if (key === "o" && !e.shiftKey) void commands.open().catch(reportError);
    else if (key === "n" && !e.shiftKey) void commands.new().catch(reportError);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  },
  { capture: true },
);

window.addEventListener("beforeunload", (e) => {
  if (current.handle && isDirty()) e.preventDefault();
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
  if (!item) return;
  e.preventDefault();
  if (!confirmDiscard()) return;
  void readDroppedFile(item).then((f) => f && loadFile(f), reportError);
});

// ── Boot ─────────────────────────────────────────────────────

const storedMode = (() => {
  try {
    return localStorage.getItem(MODE_KEY) as Mode | null;
  } catch {
    return null;
  }
})();
updateTitle();
setMode(storedMode === "edit" || storedMode === "split" ? storedMode : "preview", true);
renderNow();
