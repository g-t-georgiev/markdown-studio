import { el } from "../outline/panel.ts";
import type { WorkspaceListing } from "./host.ts";
import { basename, dirname, isImage, isMarkdown } from "./paths.ts";

const EXPANDED_KEY = "markdown-studio:tree-expanded";

const FOLDER_ICON = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M1.75 1A1.75 1.75 0 0 0 0 2.75v10.5C0 14.216.784 15 1.75 15h12.5A1.75 1.75 0 0 0 16 13.25v-8.5A1.75 1.75 0 0 0 14.25 3H7.5a.25.25 0 0 1-.2-.1l-.9-1.2C6.07 1.26 5.55 1 5 1H1.75Z"/></svg>`;
const FILE_ICON = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.062V4.25c0 .138.112.25.25.25h2.688l-.011-.013-2.914-2.914-.013-.011Z"/></svg>`;

export interface FileTreeOptions {
  onOpen: (path: string) => void;
  onOpenFolder: () => void;
  /** Grant access to the remembered folder again (needs this click). */
  onReopen: () => void;
  onNewFile: (folder: string) => void;
  onNewFolder: (folder: string) => void;
  /** Text a dragged file drops into the editor (a link relative to the open document). */
  dragText: (path: string) => string;
  /** Right-click or Shift+F10 on an entry. */
  onContextMenu?: (path: string, kind: "file" | "folder", at: { x: number; y: number }) => void;
  visible: () => boolean;
  /** Whether this browser can open folders at all. */
  supported: boolean;
}

interface Row {
  path: string;
  kind: "file" | "folder";
  depth: number;
}

/** The workspace's files as a collapsible tree, with a filter. */
export class FileTreeView {
  readonly el: HTMLElement;
  private readonly filter: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly message: HTMLElement;
  private readonly head: HTMLElement;
  private readonly opts: FileTreeOptions;
  private name: string | null = null;
  private pending: string | null = null;
  private listing: WorkspaceListing | null = null;
  private current: string | null = null;
  private readonly expanded = new Set<string>();

  constructor(opts: FileTreeOptions) {
    this.opts = opts;
    this.el = el("div", "file-tree");

    this.head = el("div", "side-head");
    this.filter = el("input", "side-filter");
    this.filter.type = "search";
    this.filter.placeholder = "Filter files";
    this.filter.setAttribute("aria-label", "Filter files");
    this.filter.addEventListener("input", () => this.render());
    const newFile = this.action("+", "New file", () => this.opts.onNewFile(this.targetFolder()));
    const newFolder = this.action(FOLDER_ICON, "New folder", () =>
      this.opts.onNewFolder(this.targetFolder()),
    );
    newFolder.innerHTML = `${FOLDER_ICON}<span aria-hidden="true">+</span>`;
    this.head.append(this.filter, newFile, newFolder);

    this.list = el("ul", "tree-list side-list");
    this.list.setAttribute("role", "tree");
    this.message = el("div", "side-empty");
    this.el.append(this.head, this.list, this.message);

    this.list.addEventListener("click", (e) => {
      const row = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-path]");
      if (row) this.activate(row);
    });
    this.list.addEventListener("contextmenu", (e) => {
      const row = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-path]");
      if (!row || !this.opts.onContextMenu) return;
      e.preventDefault();
      this.opts.onContextMenu(row.dataset.path!, row.dataset.kind as Row["kind"], {
        x: e.clientX,
        y: e.clientY,
      });
    });
    this.list.addEventListener("dragstart", (e) => {
      const row = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-path]");
      if (!row || row.dataset.kind !== "file" || !e.dataTransfer) return;
      e.dataTransfer.setData("text/plain", this.opts.dragText(row.dataset.path!));
      e.dataTransfer.effectAllowed = "copy";
    });
    this.el.addEventListener("keydown", this.handleKeydown);
    this.message.addEventListener("click", (e) => {
      const cmd = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-cmd]")?.dataset
        .cmd;
      if (cmd === "open") this.opts.onOpenFolder();
      else if (cmd === "reopen") this.opts.onReopen();
    });

    try {
      for (const p of JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? "[]") as string[])
        this.expanded.add(p);
    } catch {
      /* storage unavailable or corrupt */
    }
  }

  private action(html: string, title: string, run: () => void): HTMLButtonElement {
    const b = el("button", "side-icon");
    b.type = "button";
    b.innerHTML = html;
    b.title = title;
    b.setAttribute("aria-label", title);
    b.addEventListener("click", run);
    return b;
  }

  /** New files go into the folder of the open document, or the root. */
  private targetFolder(): string {
    const focused = this.list.querySelector<HTMLElement>("button[data-path]:focus");
    if (focused) {
      const p = focused.dataset.path!;
      return focused.dataset.kind === "folder" ? p : dirname(p);
    }
    return this.current ? dirname(this.current) : "";
  }

  get workspaceName(): string | null {
    return this.name;
  }

  /** Show a workspace, or (null) the "open a folder" state. */
  setWorkspace(name: string | null, listing: WorkspaceListing | null): void {
    if (name !== this.name) this.filter.value = "";
    this.name = name;
    this.listing = listing;
    if (name) this.pending = null;
    if (this.opts.visible()) this.render();
  }

  /** A remembered folder that needs a click to grant access again. */
  setPending(name: string | null): void {
    this.pending = name;
    if (this.opts.visible()) this.render();
  }

  setCurrent(path: string | null): void {
    this.current = path;
    if (path) for (let d = dirname(path); d; d = dirname(d)) this.expanded.add(d);
    if (this.opts.visible()) this.render();
  }

  focus(): void {
    if (this.name) this.filter.focus();
    else this.message.querySelector<HTMLButtonElement>("button")?.focus();
  }

  private remember(): void {
    try {
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...this.expanded]));
    } catch {
      /* ignore */
    }
  }

  private rows(): Row[] {
    if (!this.listing) return [];
    const query = this.filter.value.trim().toLowerCase();
    if (query) {
      return this.listing.files
        .filter((f) => f.toLowerCase().includes(query))
        .map((path) => ({ path, kind: "file" as const, depth: 0 }));
    }
    const entries: Row[] = [
      ...this.listing.folders.map((path) => ({ path, kind: "folder" as const, depth: 0 })),
      ...this.listing.files.map((path) => ({ path, kind: "file" as const, depth: 0 })),
    ];
    const children = new Map<string, Row[]>();
    for (const row of entries) {
      const parent = dirname(row.path);
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent)!.push(row);
    }
    const out: Row[] = [];
    const walk = (folder: string, depth: number) => {
      const kids = (children.get(folder) ?? []).sort(
        (a, b) =>
          Number(b.kind === "folder") - Number(a.kind === "folder") ||
          basename(a.path).localeCompare(basename(b.path), undefined, {
            sensitivity: "base",
            numeric: true,
          }),
      );
      for (const row of kids) {
        out.push({ ...row, depth });
        if (row.kind === "folder" && this.expanded.has(row.path)) walk(row.path, depth + 1);
      }
    };
    walk("", 0);
    return out;
  }

  render(): void {
    this.head.hidden = !this.name;
    if (!this.name) {
      this.list.replaceChildren();
      this.message.hidden = false;
      this.message.replaceChildren(...this.emptyState());
      return;
    }
    const query = this.filter.value.trim();
    const rows = this.rows();
    const items = rows.map((row) => {
      const li = el("li");
      li.setAttribute("role", "treeitem");
      const b = el("button", `tree-${row.kind}`);
      b.type = "button";
      b.dataset.path = row.path;
      b.dataset.kind = row.kind;
      b.style.paddingLeft = `${8 + row.depth * 14}px`;
      const open = row.kind === "folder" && this.expanded.has(row.path);
      if (row.kind === "folder") li.setAttribute("aria-expanded", String(open));
      const twisty = el("span", "tree-twisty", row.kind === "folder" ? (open ? "▾" : "▸") : "");
      const icon = el("span", "tree-icon");
      icon.innerHTML = row.kind === "folder" ? FOLDER_ICON : FILE_ICON;
      const label = el("span", "tree-label", query ? row.path : basename(row.path));
      b.append(twisty, icon, label);
      b.title = row.path;
      if (row.kind === "file") {
        b.draggable = true;
        if (!isMarkdown(row.path)) b.classList.add(isImage(row.path) ? "image" : "other");
        if (row.path === this.current) {
          b.classList.add("current");
          b.setAttribute("aria-current", "page");
        }
      }
      li.append(b);
      return li;
    });
    this.list.replaceChildren(...items);
    const notes: HTMLElement[] = [];
    if (!rows.length) notes.push(el("p", "", query ? "No matching files" : "This folder is empty"));
    if (this.listing?.truncated) notes.push(el("p", "", "Only the first 5,000 files are listed."));
    this.message.replaceChildren(...notes);
    this.message.hidden = !notes.length;
    this.list.querySelector<HTMLElement>(".current")?.scrollIntoView({ block: "nearest" });
  }

  private emptyState(): HTMLElement[] {
    if (!this.opts.supported) {
      return [
        el(
          "p",
          "",
          "Opening a folder needs Chrome or Edge. In this browser, open single files with Ctrl+O.",
        ),
      ];
    }
    const out: HTMLElement[] = [
      el("p", "", "Open a folder to browse its files and follow links between them."),
    ];
    const open = el("button", "side-action", "Open Folder…");
    open.type = "button";
    open.dataset.cmd = "open";
    if (this.pending) {
      const again = el("button", "side-action primary", `Reopen ${this.pending}`);
      again.type = "button";
      again.dataset.cmd = "reopen";
      out.push(again);
    }
    out.push(open);
    return out;
  }

  private activate(row: HTMLButtonElement): void {
    const path = row.dataset.path!;
    if (row.dataset.kind === "folder") {
      if (this.expanded.has(path)) this.expanded.delete(path);
      else this.expanded.add(path);
      this.remember();
      this.render();
      this.list
        .querySelector<HTMLButtonElement>(`button[data-path="${CSS.escape(path)}"]`)
        ?.focus();
    } else this.opts.onOpen(path);
  }

  private readonly handleKeydown = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && this.filter.value && document.activeElement === this.filter) {
      e.preventDefault();
      this.filter.value = "";
      this.render();
      return;
    }
    const rows = [...this.list.querySelectorAll<HTMLButtonElement>("button[data-path]")];
    if (!rows.length) return;
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const row = rows[at];
    if (e.key === "ArrowDown") rows[at === -1 ? 0 : Math.min(rows.length - 1, at + 1)].focus();
    else if (e.key === "ArrowUp") {
      if (at <= 0) this.filter.focus();
      else rows[at - 1].focus();
    } else if (e.key === "Enter" && document.activeElement === this.filter) {
      const first = rows.find((r) => r.dataset.kind === "file");
      if (first) this.activate(first);
    } else if (row && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      const path = row.dataset.path!;
      const isOpen = this.expanded.has(path);
      if (row.dataset.kind === "folder" && (e.key === "ArrowRight") !== isOpen) this.activate(row);
      else if (e.key === "ArrowLeft") {
        const parent = rows.find((r) => r.dataset.path === dirname(path));
        parent?.focus();
      } else return;
    } else if (row && ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu")) {
      const rect = row.getBoundingClientRect();
      this.opts.onContextMenu?.(row.dataset.path!, row.dataset.kind as Row["kind"], {
        x: rect.left + 24,
        y: rect.bottom,
      });
    } else return;
    e.preventDefault();
  };
}
