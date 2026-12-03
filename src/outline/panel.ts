import type { Heading } from "../preview/rehypeHeadings.ts";

const OPEN_KEY = "markdown-studio:outline-open";

const ICON = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M5.75 2.5h8.5a.75.75 0 0 1 0 1.5h-8.5a.75.75 0 0 1 0-1.5Zm0 5h8.5a.75.75 0 0 1 0 1.5h-8.5a.75.75 0 0 1 0-1.5Zm0 5h8.5a.75.75 0 0 1 0 1.5h-8.5a.75.75 0 0 1 0-1.5ZM2 14a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm1-6a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM2 4a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>`;

export interface OutlinePanelOptions {
  /** Go to a heading in the visible pane(s). */
  onJump: (heading: Heading) => void;
  /** Insert a table of contents at the cursor, or refresh the existing one. */
  onInsertToc: () => void;
  /** Called when the user opens or closes the panel (not for the remembered initial state). */
  onToggle?: (open: boolean) => void;
  /** Keyboard shortcut shown in tooltips, e.g. "Ctrl+Shift+O". */
  shortcut: string;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * A floating, non-modal list of the document's headings: filterable, keyboard navigable,
 * and highlighting the section the reader is in.
 */
export class OutlinePanel {
  readonly button: HTMLButtonElement;
  readonly panel: HTMLElement;
  private readonly filter: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly opts: OutlinePanelOptions;
  private headings: Heading[] = [];
  private current = -1;

  constructor(opts: OutlinePanelOptions) {
    this.opts = opts;

    this.button = el("button", "outline-toggle");
    this.button.type = "button";
    this.button.innerHTML = ICON;
    this.button.title = `Outline (${opts.shortcut})`;
    this.button.setAttribute("aria-label", "Outline");
    this.button.setAttribute("aria-expanded", "false");
    this.button.addEventListener("click", () => this.toggle());

    this.panel = el("nav", "outline");
    this.panel.setAttribute("aria-label", "Outline");
    this.panel.hidden = true;

    const head = el("div", "outline-head");
    const toc = el("button", "outline-toc", "Insert TOC");
    toc.type = "button";
    toc.title = "Insert a table of contents at the cursor, or update the existing one";
    toc.addEventListener("click", () => this.opts.onInsertToc());
    head.append(el("strong", "", "Outline"), toc);

    this.filter = el("input", "outline-filter");
    this.filter.type = "search";
    this.filter.placeholder = "Filter headings";
    this.filter.setAttribute("aria-label", "Filter headings");
    this.filter.addEventListener("input", () => this.render());

    this.list = el("ul", "outline-list");
    this.empty = el("p", "outline-empty", "No headings yet");

    this.panel.append(head, this.filter, this.list, this.empty);
    this.panel.addEventListener("keydown", this.handleKeydown);
    this.list.addEventListener("click", (e) => {
      const item = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-index]");
      if (item) this.opts.onJump(this.headings[Number(item.dataset.index)]);
    });

    try {
      if (localStorage.getItem(OPEN_KEY) === "true") this.show();
    } catch {
      /* storage unavailable */
    }
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  update(headings: Heading[]): void {
    this.headings = headings;
    if (this.isOpen) this.render();
  }

  /** Mark the heading whose section the reader is in (-1 for none). */
  setCurrent(index: number): void {
    if (index === this.current) return;
    this.current = index;
    if (!this.isOpen) return;
    for (const item of this.list.querySelectorAll<HTMLElement>("button[data-index]")) {
      const active = Number(item.dataset.index) === index;
      item.classList.toggle("current", active);
      if (active) item.setAttribute("aria-current", "location");
      else item.removeAttribute("aria-current");
      if (active) item.scrollIntoView({ block: "nearest" });
    }
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  open(): void {
    this.show();
    this.remember(true);
    this.opts.onToggle?.(true);
    this.filter.focus();
  }

  private show(): void {
    this.panel.hidden = false;
    this.button.setAttribute("aria-expanded", "true");
    this.button.classList.add("active");
    this.render();
  }

  close(): void {
    if (!this.isOpen) return;
    const hadFocus = this.panel.contains(document.activeElement);
    this.panel.hidden = true;
    this.button.setAttribute("aria-expanded", "false");
    this.button.classList.remove("active");
    this.remember(false);
    this.opts.onToggle?.(false);
    if (hadFocus) this.button.focus();
  }

  private remember(open: boolean): void {
    try {
      localStorage.setItem(OPEN_KEY, String(open));
    } catch {
      /* ignore */
    }
  }

  private render(): void {
    const query = this.filter.value.trim().toLowerCase();
    const base = Math.min(6, ...this.headings.map((h) => h.depth));
    const items: HTMLElement[] = [];
    this.headings.forEach((h, i) => {
      if (query && !h.text.toLowerCase().includes(query)) return;
      const li = el("li");
      const item = el("button", i === this.current ? "current" : "", h.text || "(empty heading)");
      item.type = "button";
      item.dataset.index = String(i);
      item.dataset.depth = String(h.depth);
      // Filtering flattens the tree: matches are easier to scan without indentation.
      item.style.paddingLeft = `${10 + (query ? 0 : (h.depth - base) * 14)}px`;
      item.title = `${"#".repeat(h.depth)} ${h.text} (line ${h.line})`;
      if (i === this.current) item.setAttribute("aria-current", "location");
      li.append(item);
      items.push(li);
    });
    this.list.replaceChildren(...items);
    this.empty.hidden = items.length > 0;
    this.empty.textContent = this.headings.length ? "No matching headings" : "No headings yet";
    this.list.querySelector<HTMLElement>(".current")?.scrollIntoView({ block: "nearest" });
  }

  private items(): HTMLButtonElement[] {
    return [...this.list.querySelectorAll<HTMLButtonElement>("button[data-index]")];
  }

  private readonly handleKeydown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (this.filter.value && document.activeElement === this.filter) {
        this.filter.value = "";
        this.render();
      } else this.close();
      return;
    }
    const items = this.items();
    if (!items.length) return;
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (e.key === "ArrowDown") next = at === -1 ? 0 : Math.min(items.length - 1, at + 1);
    else if (e.key === "ArrowUp") next = at <= 0 ? (at === 0 ? -2 : -1) : at - 1;
    else if (e.key === "Home" && at !== -1) next = 0;
    else if (e.key === "End" && at !== -1) next = items.length - 1;
    else if (e.key === "Enter" && document.activeElement === this.filter) {
      // Enter in the filter jumps to the first match.
      e.preventDefault();
      this.opts.onJump(this.headings[Number(items[0].dataset.index)]);
      return;
    } else return;
    e.preventDefault();
    if (next === -2) this.filter.focus();
    else if (next >= 0) items[next].focus();
  };
}
