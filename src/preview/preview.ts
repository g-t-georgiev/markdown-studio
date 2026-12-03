import { renderMarkdown } from "./pipeline.ts";

export interface PreviewOptions {
  /** The `.markdown-body` article that receives rendered HTML. */
  root: HTMLElement;
  /** Called when a task checkbox is clicked, with the 1-based source line. */
  onToggleTask: (line: number) => void;
  /** Called on double-click, with the 1-based source line of the nearest block. */
  onJumpToSource: (line: number) => void;
}

const COPY_ICON = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z"/><path fill="currentColor" d="M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z"/></svg>`;
const CHECK_ICON = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.75.75 0 0 1 1.06-1.06L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z"/></svg>`;

export class Preview {
  private readonly root: HTMLElement;
  private readonly opts: PreviewOptions;
  private lastSource: string | null = null;

  constructor(opts: PreviewOptions) {
    this.opts = opts;
    this.root = opts.root;
    this.root.addEventListener("click", this.handleClick);
    this.root.addEventListener("dblclick", this.handleDblClick);
  }

  render(source: string): void {
    if (source === this.lastSource) return;
    this.lastSource = source;
    this.root.innerHTML = renderMarkdown(source);
    this.enhance();
  }

  /** Post-process rendered HTML: interactive tasks, copy buttons, safe external links. */
  private enhance(): void {
    for (const box of this.root.querySelectorAll<HTMLInputElement>(
      "li.task-list-item > input[type=checkbox]",
    )) {
      box.disabled = false;
      box.title = "Toggle task";
    }

    for (const pre of this.root.querySelectorAll<HTMLPreElement>("pre")) {
      const button = document.createElement("button");
      button.className = "copy-code";
      button.type = "button";
      button.title = "Copy";
      button.setAttribute("aria-label", "Copy code");
      button.innerHTML = COPY_ICON;
      pre.append(button);
    }

    for (const a of this.root.querySelectorAll<HTMLAnchorElement>("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
    }
  }

  private handleClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement;

    const box = target.closest<HTMLInputElement>("li.task-list-item > input[type=checkbox]");
    if (box) {
      const line = Number(box.parentElement?.dataset.line);
      if (line) this.opts.onToggleTask(line);
      return;
    }

    const copy = target.closest<HTMLButtonElement>("button.copy-code");
    if (copy) {
      const code = copy.parentElement?.querySelector("code")?.textContent ?? "";
      void navigator.clipboard.writeText(code).then(() => {
        copy.innerHTML = CHECK_ICON;
        copy.classList.add("copied");
        setTimeout(() => {
          copy.innerHTML = COPY_ICON;
          copy.classList.remove("copied");
        }, 1200);
      });
      return;
    }

    // In-document anchors: scroll inside the preview pane instead of changing the URL.
    const anchor = target.closest<HTMLAnchorElement>("a[href^='#']");
    if (anchor) {
      const id = decodeURIComponent(anchor.getAttribute("href")!.slice(1));
      const dest = this.root.querySelector(`[id="${CSS.escape(id)}"]`);
      if (dest) {
        event.preventDefault();
        dest.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  };

  private handleDblClick = (event: MouseEvent): void => {
    const block = (event.target as HTMLElement).closest<HTMLElement>("[data-line]");
    if (block?.dataset.line) this.opts.onJumpToSource(Number(block.dataset.line));
  };

  /** Briefly highlight the block that best matches a source line. */
  flashLine(line: number): void {
    let best: HTMLElement | null = null;
    for (const el of this.root.querySelectorAll<HTMLElement>("[data-line]")) {
      if (Number(el.dataset.line) <= line) best = el;
      else break;
    }
    if (!best) return;
    const el = best;
    el.classList.remove("flash");
    requestAnimationFrame(() => el.classList.add("flash"));
  }
}

/** Toggle `[ ]` ↔ `[x]` on a task list line. Returns the new line text, or null if not a task. */
export function toggleTaskMarker(lineText: string): string | null {
  const match = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/.exec(lineText);
  if (!match) return null;
  const next = match[2] === " " ? "x" : " ";
  return match[1] + next + match[3] + lineText.slice(match[0].length);
}
