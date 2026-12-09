import { cachedHighlight, highlight } from "./highlight.ts";
import { mathNow, renderMath } from "./math.ts";
import { cachedMermaid, renderMermaid } from "./mermaid.ts";

const svg = (body: string) =>
  `<svg class="alert-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const ALERT_ICONS: Record<string, string> = {
  note: svg(`<circle cx="8" cy="8" r="6.25"/><path d="M8 7.25v4M8 4.9v.1"/>`),
  tip: svg(
    `<path d="M5.75 13.25h4.5M6.5 11c0-1.2-2.25-2.4-2.25-4.75a3.75 3.75 0 0 1 7.5 0C11.75 8.6 9.5 9.8 9.5 11Z"/>`,
  ),
  important: svg(
    `<path d="M2.75 2.75h10.5v8h-6l-3 2.5v-2.5h-1.5Z"/><path d="M8 4.75v3M8 9.5v.1"/>`,
  ),
  warning: svg(`<path d="M8 2.25 14.25 13.25H1.75Z"/><path d="M8 6.5v3M8 11.25v.1"/>`),
  caution: svg(
    `<path d="M5.5 1.75h5l3.75 3.75v5l-3.75 3.75h-5L1.75 10.5v-5Z"/><path d="M8 5v3.5M8 10.75v.1"/>`,
  ),
};

const CHEVRON = `<svg class="alert-fold" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="m6 4 4 4-4 4"/></svg>`;

/** Add icons to alert titles and make Obsidian fold callouts (`[!x]-` / `[!x]+`) collapsible. */
export function enhanceAlerts(root: HTMLElement): void {
  for (const alert of root.querySelectorAll<HTMLElement>(".markdown-alert")) {
    const kind = /markdown-alert-(\w+)/.exec(alert.className)?.[1] ?? "note";
    const title = alert.querySelector<HTMLElement>(":scope > .markdown-alert-title");
    if (!title) continue;
    title.insertAdjacentHTML("afterbegin", ALERT_ICONS[kind] ?? ALERT_ICONS.note);
    const fold = alert.dataset.alertFold;
    if (fold) {
      title.insertAdjacentHTML("beforeend", CHEVRON);
      title.setAttribute("role", "button");
      title.tabIndex = 0;
      alert.classList.add("foldable");
      alert.classList.toggle("collapsed", fold === "-");
    }
  }
}

function languageOf(code: Element): string | null {
  for (const cls of code.classList) if (cls.startsWith("language-")) return cls.slice(9);
  return null;
}

/**
 * Swap `$…$` / `$$…$$` (left as `code.math-inline` / `pre > code.math-display` by the pipeline)
 * for KaTeX. Synchronous once KaTeX is loaded or the formula is cached; otherwise the source
 * shows until KaTeX arrives. Async work is applied only if the node is still mounted.
 */
export function enhanceMath(root: HTMLElement): Promise<unknown>[] {
  const pending: Promise<unknown>[] = [];
  for (const code of root.querySelectorAll<HTMLElement>("code.math-inline, code.math-display")) {
    const display = code.classList.contains("math-display");
    // Display math replaces its <pre>, keeping the source line for scroll sync.
    const target = display && code.parentElement?.tagName === "PRE" ? code.parentElement : code;
    const tex = code.textContent ?? "";
    const swap = (html: string) => {
      const template = document.createElement("template");
      template.innerHTML = html;
      const math = template.content.firstElementChild as HTMLElement | null;
      if (!math || !target.isConnected) return;
      if (target.dataset.line) math.dataset.line = target.dataset.line;
      target.replaceWith(math);
    };
    const now = mathNow(tex, display);
    if (now !== undefined) swap(now);
    else pending.push(renderMath(tex, display).then(swap));
  }
  return pending;
}

/**
 * Shiki-highlight fenced code and swap ```mermaid blocks for diagrams. Async work is applied only
 * if the node is still mounted; the returned promises settle when it is done.
 */
export function enhanceCode(root: HTMLElement): Promise<unknown>[] {
  const pending: Promise<unknown>[] = [];
  for (const code of root.querySelectorAll<HTMLElement>("pre > code")) {
    const lang = languageOf(code);
    // Display math (`language-math`) is KaTeX's, in enhanceMath.
    if (!lang || code.classList.contains("math-display")) continue;
    const pre = code.parentElement as HTMLPreElement;
    const source = code.textContent ?? "";

    if (lang.toLowerCase() === "mermaid") {
      const rendering = mountMermaid(pre, source);
      if (rendering) pending.push(rendering);
      continue;
    }

    pre.dataset.lang = lang;
    const cached = cachedHighlight(lang, source);
    if (cached !== undefined) {
      code.innerHTML = cached;
      pre.classList.add("highlighted");
      continue;
    }
    pending.push(
      highlight(lang, source).then((html) => {
        if (html === null || !code.isConnected) return;
        code.innerHTML = html;
        pre.classList.add("highlighted");
      }),
    );
  }
  return pending;
}

const ZOOM_CONTROLS = `
  <div class="diagram-controls">
    <button type="button" data-zoom="in" title="Zoom in" aria-label="Zoom in">+</button>
    <button type="button" data-zoom="out" title="Zoom out" aria-label="Zoom out">−</button>
    <button type="button" data-zoom="reset" title="Reset view" aria-label="Reset view">⟲</button>
  </div>`;

function mountMermaid(pre: HTMLPreElement, source: string): Promise<void> | null {
  const figure = document.createElement("figure");
  figure.className = "mermaid-diagram";
  if (pre.dataset.line) figure.dataset.line = pre.dataset.line;
  figure.dataset.source = source;
  figure.innerHTML = `<div class="diagram-viewport"><div class="diagram-canvas"></div></div>${ZOOM_CONTROLS}`;
  pre.replaceWith(figure);

  const canvas = figure.querySelector<HTMLElement>(".diagram-canvas")!;
  const saved = views.get(source);
  if (saved) apply(figure, saved);
  const cached = cachedMermaid(source);
  if (cached) {
    canvas.innerHTML = cached;
    return null;
  }
  canvas.innerHTML = `<div class="diagram-status">Rendering diagram…</div>`;
  return renderMermaid(source).then((result) => {
    if (!figure.isConnected) return;
    if ("svg" in result) {
      canvas.innerHTML = result.svg;
    } else {
      figure.classList.add("error");
      canvas.innerHTML = "";
      const status = document.createElement("pre");
      status.className = "diagram-error";
      status.textContent = `Mermaid: ${result.error}`;
      canvas.append(status);
    }
  });
}

// ── Pan & zoom for diagrams ─────────────────────────────────

interface View {
  scale: number;
  x: number;
  y: number;
}
// Keyed by diagram source so zoom/pan survives re-renders while typing elsewhere.
const views = new Map<string, View>();
const keyOf = (figure: HTMLElement) => figure.dataset.source ?? "";

function apply(figure: HTMLElement, view: View): void {
  views.set(keyOf(figure), view);
  const canvas = figure.querySelector<HTMLElement>(".diagram-canvas");
  if (canvas) canvas.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  figure.classList.toggle("zoomed", view.scale !== 1 || view.x !== 0 || view.y !== 0);
}

export function zoomDiagram(figure: HTMLElement, action: "in" | "out" | "reset"): void {
  const v = views.get(keyOf(figure)) ?? { scale: 1, x: 0, y: 0 };
  if (action === "reset") apply(figure, { scale: 1, x: 0, y: 0 });
  else
    apply(figure, {
      ...v,
      scale: Math.min(6, Math.max(0.25, v.scale * (action === "in" ? 1.25 : 0.8))),
    });
}

/** Wire wheel-zoom (Ctrl/⌘ + wheel) and drag-to-pan on every diagram inside `root`. */
export function installDiagramGestures(root: HTMLElement): void {
  root.addEventListener(
    "wheel",
    (e) => {
      const viewport = (e.target as HTMLElement).closest<HTMLElement>(".diagram-viewport");
      if (!viewport || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const figure = viewport.parentElement!;
      const v = views.get(keyOf(figure)) ?? { scale: 1, x: 0, y: 0 };
      const rect = viewport.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0015);
      const scale = Math.min(6, Math.max(0.25, v.scale * factor));
      // Zoom around the cursor.
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const k = scale / v.scale;
      apply(figure, { scale, x: cx - k * (cx - v.x), y: cy - k * (cy - v.y) });
    },
    { passive: false },
  );

  root.addEventListener("pointerdown", (e) => {
    const viewport = (e.target as HTMLElement).closest<HTMLElement>(".diagram-viewport");
    if (!viewport || e.button !== 0) return;
    const figure = viewport.parentElement!;
    const start = views.get(keyOf(figure)) ?? { scale: 1, x: 0, y: 0 };
    const ox = e.clientX;
    const oy = e.clientY;
    let moved = false;
    viewport.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - ox;
      const dy = ev.clientY - oy;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      moved = true;
      figure.classList.add("panning");
      apply(figure, { ...start, x: start.x + dx, y: start.y + dy });
    };
    const up = () => {
      figure.classList.remove("panning");
      viewport.removeEventListener("pointermove", move);
      viewport.removeEventListener("pointerup", up);
      viewport.removeEventListener("pointercancel", up);
    };
    viewport.addEventListener("pointermove", move);
    viewport.addEventListener("pointerup", up);
    viewport.addEventListener("pointercancel", up);
  });
}
