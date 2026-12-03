import {
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSection,
} from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import { isQuietZone } from "../links/complete.ts";

/** Where an item may be inserted. */
type Place = "block" | "inline" | "first-line";

export interface SlashItem {
  /** Shown in the menu, and matched against what follows the `/`. */
  name: string;
  /** Short hint of the Markdown it writes. */
  hint: string;
  section: CompletionSection;
  place: Place;
  /**
   * CodeMirror snippet: `${name}` is a placeholder (Tab moves to the next), `${}` the final
   * cursor. Or a command run after the `/query` is removed.
   */
  insert: string | ((view: EditorView) => void);
  /** Needs a blank line above when the previous line has text (tables, alerts, rules…). */
  separate?: boolean;
}

const BLOCKS: CompletionSection = { name: "Blocks", rank: 1 };
const ALERTS: CompletionSection = { name: "Alerts", rank: 2 };
const INSERT: CompletionSection = { name: "Insert", rank: 3 };

/** Today's date as YYYY-MM-DD in local time. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const alert = (kind: string): SlashItem => ({
  name: kind.charAt(0) + kind.slice(1).toLowerCase(),
  hint: `> [!${kind}]`,
  section: ALERTS,
  place: "block",
  insert: `> [!${kind}]\n> \${}`,
  separate: true,
});

export function slashItems(onToc: (view: EditorView) => void): SlashItem[] {
  return [
    { name: "Heading 1", hint: "#", section: BLOCKS, place: "block", insert: "# ${}" },
    { name: "Heading 2", hint: "##", section: BLOCKS, place: "block", insert: "## ${}" },
    { name: "Heading 3", hint: "###", section: BLOCKS, place: "block", insert: "### ${}" },
    { name: "Bullet list", hint: "-", section: BLOCKS, place: "block", insert: "- ${}" },
    { name: "Numbered list", hint: "1.", section: BLOCKS, place: "block", insert: "1. ${}" },
    { name: "Task list", hint: "- [ ]", section: BLOCKS, place: "block", insert: "- [ ] ${}" },
    { name: "Quote", hint: ">", section: BLOCKS, place: "block", insert: "> ${}" },
    {
      name: "Code block",
      hint: "```",
      section: BLOCKS,
      place: "block",
      insert: "```${language}\n${}\n```",
    },
    {
      name: "Table",
      hint: "| a | b |",
      section: BLOCKS,
      place: "block",
      insert: "| ${Column 1} | ${Column 2} |\n| --- | --- |\n| ${} |  |",
      separate: true,
    },
    {
      name: "Details",
      hint: "<details>",
      section: BLOCKS,
      place: "block",
      insert: "<details>\n<summary>${Summary}</summary>\n\n${}\n\n</details>",
      separate: true,
    },
    {
      name: "Math block",
      hint: "$$",
      section: BLOCKS,
      place: "block",
      insert: "$$\n${}\n$$",
      separate: true,
    },
    {
      name: "Mermaid diagram",
      hint: "```mermaid",
      section: BLOCKS,
      place: "block",
      insert: "```mermaid\nflowchart LR\n  ${A} --> ${B}\n```",
    },
    {
      name: "Divider",
      hint: "---",
      section: BLOCKS,
      place: "block",
      insert: "---\n\n${}",
      separate: true,
    },
    {
      name: "Table of contents",
      hint: "<!-- toc -->",
      section: BLOCKS,
      place: "block",
      insert: onToc,
    },
    {
      name: "Front matter",
      hint: "---",
      section: BLOCKS,
      place: "first-line",
      insert: "---\ntitle: ${Title}\n---\n\n${}",
    },
    alert("NOTE"),
    alert("TIP"),
    alert("IMPORTANT"),
    alert("WARNING"),
    alert("CAUTION"),
    {
      name: "Link",
      hint: "[text](url)",
      section: INSERT,
      place: "inline",
      insert: "[${text}](${url})",
    },
    {
      name: "Image",
      hint: "![alt](url)",
      section: INSERT,
      place: "inline",
      insert: "![${alt}](${url})",
    },
    { name: "Footnote", hint: "[^1]", section: INSERT, place: "inline", insert: "[^${1}]${}" },
    { name: "Inline math", hint: "$x$", section: INSERT, place: "inline", insert: "$${x}$${}" },
    {
      name: "Date",
      hint: "YYYY-MM-DD",
      section: INSERT,
      place: "inline",
      insert: (view) => view.dispatch(view.state.replaceSelection(today())),
    },
  ];
}

export interface SlashContext {
  /** Offset of the `/` in the line. */
  start: number;
  /** Only whitespace or quote markers before the `/`: blocks may go here. */
  lineStart: boolean;
}

/** A `/command` being typed at the end of `before` (the line up to the cursor), or null. */
export function slashContext(before: string): SlashContext | null {
  const m = /(^|\s)\/([\w-]*)$/.exec(before);
  if (!m) return null;
  const start = m.index + m[1].length;
  return { start, lineStart: /^[\s>]*$/.test(before.slice(0, start)) };
}

/** Which items fit here: blocks only at a line start, front matter only on line 1. */
export function itemsFor(items: SlashItem[], ctx: SlashContext, lineNumber: number): SlashItem[] {
  return items.filter((i) =>
    i.place === "inline"
      ? true
      : i.place === "first-line"
        ? ctx.lineStart && lineNumber === 1 && ctx.start === 0
        : ctx.lineStart,
  );
}

function toCompletion(item: SlashItem, index: number, needsGap: boolean): Completion {
  const base: Completion = {
    // Keep the menu in the order above (completion otherwise sorts alphabetically).
    boost: -index,
    label: `/${item.name}`,
    displayLabel: item.name,
    detail: item.hint,
    section: item.section,
    type: "keyword",
  };
  if (typeof item.insert === "function") {
    const run = item.insert;
    return {
      ...base,
      apply: (view, _c, from, to) => {
        view.dispatch({ changes: { from, to, insert: "" }, userEvent: "input.complete" });
        run(view);
      },
    };
  }
  const template = needsGap && item.separate ? `\n${item.insert}` : item.insert;
  return snippetCompletion(template, base);
}

/** The `/` menu as a completion source. */
export function slashCompletionSource(onToc: (view: EditorView) => void) {
  const items = slashItems(onToc);
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const ctx = slashContext(line.text.slice(0, context.pos - line.from));
    if (!ctx || isQuietZone(context.state, context.pos)) return null;
    const previous = line.number > 1 ? context.state.doc.line(line.number - 1).text : "";
    const needsGap = previous.trim() !== "";
    return {
      from: line.from + ctx.start,
      options: itemsFor(items, ctx, line.number).map((i, n) => toCompletion(i, n, needsGap)),
      validFor: /^\/[\w-]*$/,
    };
  };
}
