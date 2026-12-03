import type { Heading } from "../preview/rehypeHeadings.ts";

export interface OutlineViewOptions {
  /** Go to a heading in the visible pane(s). */
  onJump: (heading: Heading) => void;
  /** Insert a table of contents at the cursor, or refresh the existing one. */
  onInsertToc: () => void;
  /** Whether the view is on screen (it only renders then). */
  visible: () => boolean;
}

export function el<K extends keyof HTMLElementTagNameMap>(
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
 * The document's headings: filterable, keyboard navigable, and highlighting the section the
 * reader is in. Lives in a tab of the side panel.
 */
export class OutlineView {
  readonly el: HTMLElement;
  private readonly filter: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly opts: OutlineViewOptions;
  private headings: Heading[] = [];
  private current = -1;

  constructor(opts: OutlineViewOptions) {
    this.opts = opts;
    this.el = el("div", "outline");

    const head = el("div", "side-head");
    this.filter = el("input", "side-filter");
    this.filter.type = "search";
    this.filter.placeholder = "Filter headings";
    this.filter.setAttribute("aria-label", "Filter headings");
    this.filter.addEventListener("input", () => this.render());
    const toc = el("button", "side-action", "Insert TOC");
    toc.type = "button";
    toc.title = "Insert a table of contents at the cursor, or update the existing one";
    toc.addEventListener("click", () => this.opts.onInsertToc());
    head.append(this.filter, toc);

    this.list = el("ul", "outline-list side-list");
    this.empty = el("p", "side-empty", "No headings yet");

    this.el.append(head, this.list, this.empty);
    this.el.addEventListener("keydown", this.handleKeydown);
    this.list.addEventListener("click", (e) => {
      const item = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-index]");
      if (item) this.opts.onJump(this.headings[Number(item.dataset.index)]);
    });
  }

  update(headings: Heading[]): void {
    this.headings = headings;
    if (this.opts.visible()) this.render();
  }

  focus(): void {
    this.filter.focus();
  }

  /** Mark the heading whose section the reader is in (-1 for none). */
  setCurrent(index: number): void {
    if (index === this.current) return;
    this.current = index;
    if (!this.opts.visible()) return;
    for (const item of this.list.querySelectorAll<HTMLElement>("button[data-index]")) {
      const active = Number(item.dataset.index) === index;
      item.classList.toggle("current", active);
      if (active) item.setAttribute("aria-current", "location");
      else item.removeAttribute("aria-current");
      if (active) item.scrollIntoView({ block: "nearest" });
    }
  }

  render(): void {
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
    if (e.key === "Escape" && this.filter.value && document.activeElement === this.filter) {
      // First Escape clears the filter; the next one closes the panel.
      e.preventDefault();
      this.filter.value = "";
      this.render();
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
