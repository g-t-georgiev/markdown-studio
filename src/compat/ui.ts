import { featureLabel } from "./features.ts";
import { summarize, type Issue, type Level, type PlatformReport } from "./evaluate.ts";
import { PLATFORM_IDS, rulesVerifiedAt, type PlatformId } from "./rules.ts";

const TARGETS_KEY = "markdown-studio:compat-targets";
const DEFAULT_TARGETS: PlatformId[] = ["github"];

const ICON: Record<Level, string> = { full: "✓", partial: "◐", broken: "✕" };
const LEVEL_TEXT: Record<Level, string> = {
  full: "Renders fully",
  partial: "Renders with differences",
  broken: "Breaks",
};

export interface CompatPanelOptions {
  /** Highlight an issue's hits in the editor. */
  onShow: (issue: Issue) => void;
  /** Apply quick fixes for the given issues. */
  onFix: (issues: Issue[]) => void;
  /** Whether a quick fix exists for an issue. */
  canFix: (issue: Issue) => boolean;
  /** The user changed the targets. */
  onTargets?: (targets: PlatformId[]) => void;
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

function loadTargets(): PlatformId[] {
  try {
    const stored = JSON.parse(localStorage.getItem(TARGETS_KEY) ?? "null") as unknown;
    if (Array.isArray(stored))
      return stored.filter((t): t is PlatformId => PLATFORM_IDS.includes(t as PlatformId));
  } catch {
    /* fall through */
  }
  return DEFAULT_TARGETS;
}

/**
 * The compatibility badge ("● 5/8") and its popover: one row per platform, expandable
 * to its issues, with target checkboxes, "Show" (highlight in the editor) and quick fixes.
 */
export class CompatPanel {
  readonly el: HTMLElement;
  private readonly badge: HTMLButtonElement;
  private readonly popover: HTMLElement;
  private readonly list: HTMLElement;
  private readonly opts: CompatPanelOptions;
  private reports: PlatformReport[] = [];
  private targets: PlatformId[] = loadTargets();
  private readonly expanded = new Set<PlatformId>();

  get currentTargets(): PlatformId[] {
    return this.targets;
  }

  /** Targets set elsewhere (VS Code's settings). */
  setTargets(targets: PlatformId[]): void {
    this.targets = targets.filter((t) => PLATFORM_IDS.includes(t));
    this.renderBadge();
    if (!this.popover.hidden) this.renderList();
  }

  constructor(opts: CompatPanelOptions) {
    this.opts = opts;
    this.el = el("div", "compat");

    this.badge = el("button", "compat-badge");
    this.badge.type = "button";
    this.badge.title = "Compatibility";
    this.badge.setAttribute("aria-haspopup", "dialog");
    this.badge.setAttribute("aria-expanded", "false");
    this.badge.addEventListener("click", () => this.toggle());

    this.popover = el("div", "compat-popover");
    this.popover.hidden = true;
    this.popover.setAttribute("role", "dialog");
    this.popover.setAttribute("aria-label", "Platform compatibility");
    this.popover.tabIndex = -1;

    const head = el("div", "compat-head");
    head.append(el("strong", "", "Compatibility"), el("span", "compat-hint", "Target"));
    this.list = el("div", "compat-list");
    const foot = el("div", "compat-foot", `Rules last verified: ${rulesVerifiedAt()}`);
    this.popover.append(head, this.list, foot);
    this.popover.addEventListener("keydown", this.handleKeydown);

    this.el.append(this.badge, this.popover);
    document.addEventListener("pointerdown", (e) => {
      if (!this.popover.hidden && !this.el.contains(e.target as Node)) this.close(false);
    });
  }

  get isOpen(): boolean {
    return !this.popover.hidden;
  }

  update(reports: PlatformReport[]): void {
    this.reports = reports;
    this.renderBadge();
    if (this.isOpen) this.renderList();
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  open(): void {
    this.renderList();
    this.popover.hidden = false;
    this.badge.setAttribute("aria-expanded", "true");
    (this.list.querySelector<HTMLElement>("button, input") ?? this.popover).focus();
  }

  close(restoreFocus = true): void {
    if (!this.isOpen) return;
    this.popover.hidden = true;
    this.badge.setAttribute("aria-expanded", "false");
    if (restoreFocus) this.badge.focus();
  }

  private renderBadge(): void {
    const s = summarize(this.reports, this.targets);
    this.el.dataset.status = s.status;
    this.badge.replaceChildren(
      el("span", "compat-dot", s.status === "ok" ? "✓" : s.status === "warn" ? "◐" : "✕"),
      el("span", "", `${s.full}/${s.total}`),
    );
    const targetNames = this.reports
      .filter((r) => this.targets.includes(r.platform.id))
      .map((r) => r.platform.name);
    this.badge.title = `Compatibility: renders fully on ${s.full} of ${s.total} platforms${
      targetNames.length ? ` (targets: ${targetNames.join(", ")})` : ""
    }. Ctrl+Shift+K`;
  }

  private renderList(): void {
    const focusedKey = (document.activeElement as HTMLElement | null)?.dataset.key;
    this.list.replaceChildren(...this.reports.map((r) => this.renderRow(r)));
    if (focusedKey)
      this.list.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
  }

  private renderRow(report: PlatformReport): HTMLElement {
    const id = report.platform.id;
    const row = el("div", "compat-row");
    row.dataset.level = report.level;

    const line = el("div", "compat-row-head");
    const expand = el("button", "compat-expand");
    expand.type = "button";
    expand.dataset.key = `expand:${id}`;
    const open = this.expanded.has(id) && report.issues.length > 0;
    expand.setAttribute("aria-expanded", String(open));
    expand.disabled = report.issues.length === 0;
    const count = report.issues.length;
    expand.append(
      el("span", "compat-status", ICON[report.level]),
      el("span", "compat-name", report.platform.name),
      el(
        "span",
        "compat-count",
        count ? `${count} issue${count === 1 ? "" : "s"}` : LEVEL_TEXT[report.level],
      ),
    );
    expand.title = `${report.platform.name}: ${LEVEL_TEXT[report.level]}`;
    expand.addEventListener("click", () => {
      if (this.expanded.has(id)) this.expanded.delete(id);
      else this.expanded.add(id);
      this.renderList();
    });

    const target = el("input", "compat-target");
    target.type = "checkbox";
    target.checked = this.targets.includes(id);
    target.dataset.key = `target:${id}`;
    target.setAttribute("aria-label", `Target ${report.platform.name}`);
    target.addEventListener("change", () => {
      this.targets = target.checked ? [...this.targets, id] : this.targets.filter((t) => t !== id);
      try {
        localStorage.setItem(TARGETS_KEY, JSON.stringify(this.targets));
      } catch {
        /* ignore */
      }
      this.renderBadge();
      this.opts.onTargets?.(this.targets);
    });
    line.append(expand, target);
    row.append(line);

    if (open) {
      const issues = el("ul", "compat-issues");
      for (const issue of report.issues) issues.append(this.renderIssue(issue, id));
      row.append(issues);
      const fixable = report.issues.filter((i) => this.opts.canFix(i));
      if (fixable.length) {
        const fixAll = el("button", "compat-fix-all", `Fix all for ${report.platform.name}`);
        fixAll.type = "button";
        fixAll.dataset.key = `fixall:${id}`;
        fixAll.addEventListener("click", () => this.opts.onFix(fixable));
        row.append(fixAll);
      }
    }
    return row;
  }

  private renderIssue(issue: Issue, platform: PlatformId): HTMLElement {
    const item = el("li", "compat-issue");
    item.dataset.severity = issue.support.level === "partial" ? "partial" : issue.support.fallback;
    const text = el("div", "compat-issue-text");
    const title = el("div", "compat-issue-title", featureLabel(issue.feature));
    if (issue.support.unverified) {
      const tag = el("span", "compat-unverified", "unverified");
      tag.title = "Not yet confirmed against this platform's documentation";
      title.append(" ", tag);
    }
    text.append(title, el("div", "compat-issue-note", issue.support.note));

    const actions = el("div", "compat-issue-actions");
    const key = `${platform}:${issue.feature}:${issue.support.note}`;
    const show = el("button", "", `Show ${issue.hits.length}`);
    show.type = "button";
    show.dataset.key = `show:${key}`;
    show.title = "Highlight in the editor (F8 / Shift+F8 to move between them)";
    show.addEventListener("click", () => {
      this.close(false);
      this.opts.onShow(issue);
    });
    actions.append(show);
    if (this.opts.canFix(issue)) {
      const fix = el("button", "", "Fix");
      fix.type = "button";
      fix.dataset.key = `fix:${key}`;
      fix.title = "Rewrite with a portable equivalent";
      fix.addEventListener("click", () => this.opts.onFix([issue]));
      actions.append(fix);
    }
    item.append(text, actions);
    return item;
  }

  private readonly handleKeydown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      return;
    }
    if (e.key !== "Tab") return;
    // Keep focus inside the dialog.
    const focusable = [
      ...this.popover.querySelectorAll<HTMLElement>("button:not(:disabled), input"),
    ];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
}
