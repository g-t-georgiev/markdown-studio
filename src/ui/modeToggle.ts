export type Mode = "preview" | "edit" | "split";

const ICONS = {
  preview: `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M8 2c1.981 0 3.671.992 4.933 2.078 1.27 1.091 2.187 2.345 2.637 3.023a1.62 1.62 0 0 1 0 1.798c-.45.678-1.367 1.932-2.637 3.023C11.67 13.008 9.981 14 8 14c-1.981 0-3.671-.992-4.933-2.078C1.797 10.83.88 9.576.43 8.898a1.62 1.62 0 0 1 0-1.798c.45-.677 1.367-1.931 2.637-3.022C4.33 2.992 6.019 2 8 2ZM1.679 7.932a.12.12 0 0 0 0 .136c.411.622 1.241 1.75 2.366 2.717C5.176 11.758 6.527 12.5 8 12.5c1.473 0 2.825-.742 3.955-1.715 1.124-.967 1.954-2.096 2.366-2.717a.12.12 0 0 0 0-.136c-.412-.621-1.242-1.75-2.366-2.717C10.824 4.242 9.473 3.5 8 3.5c-1.473 0-2.825.742-3.955 1.715-1.124.967-1.954 2.096-2.366 2.717ZM8 10a2 2 0 1 1-.001-3.999A2 2 0 0 1 8 10Z"/></svg>`,
  edit: `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M11.013 1.427a1.75 1.75 0 0 1 2.474 0l1.086 1.086a1.75 1.75 0 0 1 0 2.474l-8.61 8.61c-.21.21-.47.364-.756.445l-3.251.93a.75.75 0 0 1-.927-.928l.929-3.25c.081-.286.235-.547.445-.758l8.61-8.61Zm.176 4.823L9.75 4.81l-6.286 6.287a.253.253 0 0 0-.064.108l-.558 1.953 1.953-.558a.253.253 0 0 0 .108-.064Zm1.238-3.763a.25.25 0 0 0-.354 0L10.811 3.75l1.439 1.44 1.263-1.263a.25.25 0 0 0 0-.354Z"/></svg>`,
  split: `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M1.75 1h12.5c.966 0 1.75.784 1.75 1.75v10.5A1.75 1.75 0 0 1 14.25 15H1.75A1.75 1.75 0 0 1 0 13.25V2.75C0 1.784.784 1 1.75 1ZM1.5 2.75v10.5c0 .138.112.25.25.25H7.25v-11H1.75a.25.25 0 0 0-.25.25Zm7.25 10.75h5.5a.25.25 0 0 0 .25-.25V2.75a.25.25 0 0 0-.25-.25h-5.5Z"/></svg>`,
};

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl";

/**
 * Floating pill anchored top-right: [Preview | Edit] with a sliding thumb,
 * plus a detached Split button.
 */
export class ModeToggle {
  readonly el: HTMLElement;
  private readonly buttons: Record<Mode, HTMLButtonElement>;
  private readonly onChange: (mode: Mode) => void;

  constructor(onChange: (mode: Mode) => void) {
    this.onChange = onChange;
    this.el = document.createElement("div");
    this.el.className = "mode-toggle";
    this.el.setAttribute("role", "toolbar");
    this.el.setAttribute("aria-label", "View mode");
    this.el.innerHTML = `
      <div class="mode-pill" role="radiogroup">
        <span class="mode-thumb" aria-hidden="true"></span>
        <button type="button" data-mode="preview" role="radio" title="Preview (${MOD}+E)">${ICONS.preview}<span>Preview</span></button>
        <button type="button" data-mode="edit" role="radio" title="Edit (${MOD}+E)">${ICONS.edit}<span>Edit</span></button>
      </div>
      <button type="button" class="mode-split" data-mode="split" title="Split view (${MOD}+\\)" aria-label="Split view">${ICONS.split}</button>
    `;
    const q = (m: Mode) => this.el.querySelector<HTMLButtonElement>(`[data-mode="${m}"]`)!;
    this.buttons = { preview: q("preview"), edit: q("edit"), split: q("split") };
    this.el.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-mode]");
      if (btn) this.onChange(btn.dataset.mode as Mode);
    });
  }

  set(mode: Mode): void {
    this.el.dataset.mode = mode;
    for (const [m, btn] of Object.entries(this.buttons) as [Mode, HTMLButtonElement][]) {
      const active = m === mode;
      btn.classList.toggle("active", active);
      btn.setAttribute(m === "split" ? "aria-pressed" : "aria-checked", String(active));
    }
  }
}
