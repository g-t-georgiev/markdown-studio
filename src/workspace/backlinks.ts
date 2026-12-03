import { el } from "../outline/panel.ts";
import type { Backlink } from "./index.ts";
import type { Mention } from "./mentions.ts";
import { basename, dirname } from "./paths.ts";

export interface MentionGroup {
  path: string;
  mentions: Mention[];
}

export interface BacklinksOptions {
  visible: () => boolean;
  /** Open `path` at a line, selecting `from`..`to` in the editor. */
  onOpen: (path: string, line: number, from: number, to: number) => void;
  /** Search the other notes for the open note's name. */
  onFindMentions: () => Promise<MentionGroup[]>;
  /** Turn a mention into a wiki link. */
  onLinkMention: (path: string, mention: Mention) => Promise<void>;
}

/** The open note's backlinks, grouped by file, plus unlinked mentions on request. */
export class BacklinksView {
  readonly el: HTMLElement;
  private readonly list: HTMLElement;
  private readonly mentionsEl: HTMLElement;
  private readonly opts: BacklinksOptions;
  private note: { path: string; name: string } | null = null;
  private links: Backlink[] = [];
  private complete = true;
  private mentions: MentionGroup[] | null = null;
  private searching = false;

  constructor(opts: BacklinksOptions) {
    this.opts = opts;
    this.el = el("div", "backlinks");
    this.list = el("div", "backlinks-list");
    this.mentionsEl = el("div", "backlinks-mentions");
    this.el.append(this.list, this.mentionsEl);
    this.el.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;
      const item = target.closest<HTMLButtonElement>("button[data-path]");
      if (item?.dataset.action === "link") {
        const group = this.mentions?.find((g) => g.path === item.dataset.path);
        const mention = group?.mentions[Number(item.dataset.index)];
        if (mention) void this.linkMention(item.dataset.path!, mention);
        return;
      }
      if (item) {
        this.opts.onOpen(
          item.dataset.path!,
          Number(item.dataset.line ?? 1),
          Number(item.dataset.from ?? 0),
          Number(item.dataset.to ?? 0),
        );
        return;
      }
      if (target.closest("button[data-action=find]")) void this.findMentions();
    });
  }

  /** Show the backlinks of `note` (null: no folder or the document is not in it). */
  update(note: { path: string; name: string } | null, links: Backlink[], complete: boolean): void {
    if (note?.path !== this.note?.path) this.mentions = null;
    this.note = note;
    this.links = links.filter((b) => b.path !== note?.path);
    this.complete = complete;
    if (this.opts.visible()) this.render();
  }

  render(): void {
    if (!this.note) {
      this.list.replaceChildren(
        el(
          "p",
          "side-empty",
          "Backlinks list the notes that link to the open note. Open a folder and a note in it to see them.",
        ),
      );
      this.mentionsEl.replaceChildren();
      return;
    }
    const groups = new Map<string, Backlink[]>();
    for (const b of this.links) {
      if (!groups.has(b.path)) groups.set(b.path, []);
      groups.get(b.path)!.push(b);
    }
    const nodes: HTMLElement[] = [
      el(
        "h3",
        "side-section",
        `Linked from ${groups.size} ${groups.size === 1 ? "note" : "notes"}`,
      ),
    ];
    if (!groups.size) {
      nodes.push(
        el(
          "p",
          "side-empty",
          this.complete ? "No other note links here yet." : "Still reading the folder…",
        ),
      );
    }
    for (const [path, links] of groups)
      nodes.push(
        this.group(
          path,
          links.map((b) => b.link),
        ),
      );
    this.list.replaceChildren(...nodes);
    this.renderMentions();
  }

  private group(
    path: string,
    items: { line: number; from: number; to: number; context: string; anchor?: string | null }[],
    action?: (index: number) => HTMLElement,
  ): HTMLElement {
    const section = el("section", "backlink-file");
    const head = el("button", "backlink-path");
    head.type = "button";
    head.dataset.path = path;
    head.dataset.line = String(items[0]?.line ?? 1);
    head.append(el("span", "", basename(path)));
    if (dirname(path)) head.append(el("small", "", dirname(path)));
    section.append(head);
    items.forEach((item, i) => {
      const row = el("div", "backlink-row");
      const b = el("button", "backlink-item");
      b.type = "button";
      b.dataset.path = path;
      b.dataset.line = String(item.line);
      b.dataset.from = String(item.from);
      b.dataset.to = String(item.to);
      b.title = `${path}, line ${item.line}`;
      b.append(el("span", "backlink-context", item.context || "(empty line)"));
      if (item.anchor) b.append(el("span", "backlink-anchor", `#${item.anchor}`));
      row.append(b);
      if (action) row.append(action(i));
      section.append(row);
    });
    return section;
  }

  private renderMentions(): void {
    const note = this.note!;
    const nodes: HTMLElement[] = [el("h3", "side-section", "Unlinked mentions")];
    if (this.mentions === null) {
      const find = el(
        "button",
        "side-action",
        this.searching ? "Searching…" : `Find "${note.name}" in other notes`,
      );
      find.type = "button";
      find.dataset.action = "find";
      find.disabled = this.searching;
      nodes.push(find);
    } else if (!this.mentions.length) {
      nodes.push(el("p", "side-empty", `No other note mentions "${note.name}" without a link.`));
    } else {
      for (const g of this.mentions) {
        nodes.push(
          this.group(g.path, g.mentions, (i) => {
            const link = el("button", "side-action backlink-link", "Link");
            link.type = "button";
            link.dataset.action = "link";
            link.dataset.path = g.path;
            link.dataset.index = String(i);
            link.title = `Turn this mention into [[${note.name}]]`;
            return link;
          }),
        );
      }
    }
    this.mentionsEl.replaceChildren(...nodes);
  }

  private async findMentions(): Promise<void> {
    this.searching = true;
    this.renderMentions();
    try {
      this.mentions = await this.opts.onFindMentions();
    } finally {
      this.searching = false;
      if (this.note) this.renderMentions();
    }
  }

  private async linkMention(path: string, mention: Mention): Promise<void> {
    await this.opts.onLinkMention(path, mention);
    // Offsets after the change are stale: search again.
    this.mentions = await this.opts.onFindMentions();
    if (this.note) this.renderMentions();
  }
}
