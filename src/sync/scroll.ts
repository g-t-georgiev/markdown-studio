import type { EditorView } from "@codemirror/view";

/**
 * Scroll positions are exchanged as fractional 1-based source lines
 * (e.g. 12.4 = 40% of the way through line 12), so Edit, Preview and
 * Split modes can hand off position without losing the reader's place.
 */

// ── Editor side ──────────────────────────────────────────────

export function editorTopLine(view: EditorView): number {
  const rect = view.scrollDOM.getBoundingClientRect();
  const height = Math.max(0, rect.top - view.documentTop);
  const block = view.lineBlockAtHeight(height);
  const line = view.state.doc.lineAt(block.from).number;
  const frac = block.height > 0 ? Math.min(1, Math.max(0, (height - block.top) / block.height)) : 0;
  return line + frac;
}

export function scrollEditorToLine(view: EditorView, line: number): void {
  const doc = view.state.doc;
  const whole = Math.min(doc.lines, Math.max(1, Math.floor(line)));
  const block = view.lineBlockAt(doc.line(whole).from);
  const scroller = view.scrollDOM;
  const docOffset = view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop;
  scroller.scrollTop = docOffset + block.top + (line - whole) * block.height;
}

// ── Preview side ─────────────────────────────────────────────

interface Anchor {
  line: number;
  top: number;
}

/** Collect data-line anchors with their offset inside the scroll container, in document order. */
function previewAnchors(container: HTMLElement): Anchor[] {
  const base = container.getBoundingClientRect().top - container.scrollTop;
  const anchors: Anchor[] = [];
  let lastLine = 0;
  let lastTop = -Infinity;
  for (const el of container.querySelectorAll<HTMLElement>("[data-line]")) {
    const line = Number(el.dataset.line);
    if (!line || line < lastLine) continue; // keep monotonic order
    // Skip content without a layout box (collapsed callouts, closed <details>).
    if (el.getClientRects().length === 0) continue;
    const top = el.getBoundingClientRect().top - base;
    if (top < lastTop) continue;
    anchors.push({ line, top });
    lastLine = line;
    lastTop = top;
  }
  return anchors;
}

/** The source line at the top of the preview, or `offset` pixels below it. */
export function previewTopLine(container: HTMLElement, offset = 0): number {
  const anchors = previewAnchors(container);
  if (!anchors.length) return 1;
  const y = container.scrollTop + offset;
  let i = 0;
  while (i + 1 < anchors.length && anchors[i + 1].top <= y) i++;
  const a = anchors[i];
  const b = anchors[i + 1];
  if (!b || y < a.top) return a.line;
  const frac = (y - a.top) / Math.max(1, b.top - a.top);
  return a.line + frac * (b.line - a.line);
}

export function scrollPreviewToLine(container: HTMLElement, line: number): void {
  const anchors = previewAnchors(container);
  if (!anchors.length) return;
  let i = 0;
  while (i + 1 < anchors.length && anchors[i + 1].line <= line) i++;
  const a = anchors[i];
  const b = anchors[i + 1];
  let top = a.top;
  if (b && line > a.line) {
    top += ((line - a.line) / (b.line - a.line)) * (b.top - a.top);
  }
  container.scrollTop = Math.max(0, top);
}

// ── Bidirectional sync for split mode ────────────────────────

/**
 * Keeps the editor and preview scrolled to the same source position while
 * both are visible. Whichever pane the user last scrolled drives the other.
 */
export class ScrollSync {
  private driver: "editor" | "preview" | null = null;
  private releaseTimer = 0;
  private readonly view: EditorView;
  private readonly preview: HTMLElement;
  enabled = false;

  constructor(view: EditorView, preview: HTMLElement) {
    this.view = view;
    this.preview = preview;
    view.scrollDOM.addEventListener("scroll", () => this.onScroll("editor"), { passive: true });
    preview.addEventListener("scroll", () => this.onScroll("preview"), { passive: true });
  }

  private onScroll(source: "editor" | "preview"): void {
    if (!this.enabled) return;
    if (this.driver && this.driver !== source) return; // echo from programmatic scroll
    this.driver = source;
    clearTimeout(this.releaseTimer);
    this.releaseTimer = window.setTimeout(() => (this.driver = null), 120);
    requestAnimationFrame(() => {
      if (source === "editor") scrollPreviewToLine(this.preview, editorTopLine(this.view));
      else scrollEditorToLine(this.view, previewTopLine(this.preview));
    });
  }
}
