const OPEN_KEY = "markdown-studio:outline-open";
const TAB_KEY = "markdown-studio:side-tab";

const ICON = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M5.75 2.5h8.5a.75.75 0 0 1 0 1.5h-8.5a.75.75 0 0 1 0-1.5Zm0 5h8.5a.75.75 0 0 1 0 1.5h-8.5a.75.75 0 0 1 0-1.5Zm0 5h8.5a.75.75 0 0 1 0 1.5h-8.5a.75.75 0 0 1 0-1.5ZM2 14a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm1-6a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM2 4a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z"/></svg>`;

export interface SideTab {
  id: string;
  label: string;
  /** Shown in the tab's tooltip. */
  shortcut?: string;
  el: HTMLElement;
  /** Called when the tab becomes visible (render lazily). */
  onShow?: () => void;
  /** Where keyboard focus goes when the tab is opened from a shortcut. */
  focus?: () => void;
}

export interface SidePanelOptions {
  /** Called when the user opens or closes the panel (not for the remembered initial state). */
  onToggle?: (open: boolean) => void;
  /** Called after another tab is shown. */
  onTab?: (id: string) => void;
}

/**
 * The left panel: tabs (files, outline, backlinks) in one floating column, toggled by the
 * button next to the file name. Its open state and tab are remembered.
 */
export class SidePanel {
  readonly button: HTMLButtonElement;
  readonly panel: HTMLElement;
  private readonly tabBar: HTMLElement;
  private readonly tabs: SideTab[] = [];
  private readonly opts: SidePanelOptions;
  private activeId: string | null = null;

  constructor(opts: SidePanelOptions = {}) {
    this.opts = opts;
    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "side-toggle";
    this.button.innerHTML = ICON;
    this.button.title = "Side panel";
    this.button.setAttribute("aria-label", "Side panel");
    this.button.setAttribute("aria-expanded", "false");
    this.button.addEventListener("click", () => this.toggle());

    this.panel = document.createElement("nav");
    this.panel.className = "side-panel";
    this.panel.setAttribute("aria-label", "Side panel");
    this.panel.hidden = true;
    this.tabBar = document.createElement("div");
    this.tabBar.className = "side-tabs";
    this.tabBar.setAttribute("role", "tablist");
    this.panel.append(this.tabBar);
    this.panel.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      this.close();
    });
  }

  addTab(tab: SideTab): void {
    this.tabs.push(tab);
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = tab.label;
    button.dataset.tab = tab.id;
    button.setAttribute("role", "tab");
    if (tab.shortcut) button.title = `${tab.label} (${tab.shortcut})`;
    button.addEventListener("click", () => this.select(tab.id));
    this.tabBar.append(button);
    tab.el.classList.add("side-tab");
    tab.el.setAttribute("role", "tabpanel");
    tab.el.hidden = true;
    this.panel.append(tab.el);
  }

  /** Apply the remembered state; call once all tabs are added. */
  restore(fallback: string): void {
    let open = false;
    let id = fallback;
    try {
      open = localStorage.getItem(OPEN_KEY) === "true";
      id = localStorage.getItem(TAB_KEY) ?? fallback;
    } catch {
      /* storage unavailable */
    }
    this.activate(this.tabs.some((t) => t.id === id) ? id : fallback);
    if (open) this.setOpen(true);
  }

  get isOpen(): boolean {
    return !this.panel.hidden;
  }

  get active(): string | null {
    return this.activeId;
  }

  /** Whether `id` is the tab on screen. */
  showing(id: string): boolean {
    return this.isOpen && this.activeId === id;
  }

  /** Open on `id`; if it is already showing, close (a shortcut toggles its own tab). */
  toggle(id?: string): void {
    if (this.isOpen && (!id || id === this.activeId)) this.close();
    else this.open(id);
  }

  open(id?: string): void {
    if (id) this.activate(id);
    const was = this.isOpen;
    this.setOpen(true);
    if (!was) this.opts.onToggle?.(true);
    this.tabs.find((t) => t.id === this.activeId)?.focus?.();
  }

  close(): void {
    if (!this.isOpen) return;
    const hadFocus = this.panel.contains(document.activeElement);
    this.setOpen(false);
    this.opts.onToggle?.(false);
    if (hadFocus) this.button.focus();
  }

  /** Switch tabs without moving focus into the panel. */
  select(id: string): void {
    this.activate(id);
    this.tabs.find((t) => t.id === id)?.focus?.();
  }

  private activate(id: string): void {
    const changed = id !== this.activeId;
    this.activeId = id;
    for (const tab of this.tabs) tab.el.hidden = tab.id !== id;
    for (const b of this.tabBar.querySelectorAll<HTMLButtonElement>("button")) {
      const on = b.dataset.tab === id;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    }
    try {
      localStorage.setItem(TAB_KEY, id);
    } catch {
      /* ignore */
    }
    if (this.isOpen) this.tabs.find((t) => t.id === id)?.onShow?.();
    if (changed) this.opts.onTab?.(id);
  }

  private setOpen(open: boolean): void {
    this.panel.hidden = !open;
    this.button.setAttribute("aria-expanded", String(open));
    this.button.classList.toggle("active", open);
    try {
      localStorage.setItem(OPEN_KEY, String(open));
    } catch {
      /* ignore */
    }
    if (open) this.tabs.find((t) => t.id === this.activeId)?.onShow?.();
  }
}
