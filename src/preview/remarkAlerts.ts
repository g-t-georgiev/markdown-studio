import type { Blockquote, Paragraph, PhrasingContent, Root, Text } from "mdast";
import { visit } from "unist-util-visit";

/** The five GitHub alert kinds; every other callout type maps onto one of them for styling. */
export type AlertKind = "note" | "tip" | "important" | "warning" | "caution";

/** Obsidian callout types (and aliases) mapped to the closest GitHub alert colour. */
export const CALLOUT_ALIASES: Record<string, AlertKind> = {
  note: "note",
  info: "note",
  todo: "note",
  abstract: "note",
  summary: "note",
  tldr: "note",
  example: "note",
  quote: "note",
  cite: "note",
  tip: "tip",
  hint: "tip",
  success: "tip",
  check: "tip",
  done: "tip",
  important: "important",
  question: "important",
  help: "important",
  faq: "important",
  warning: "warning",
  attention: "warning",
  caution: "caution",
  danger: "caution",
  error: "caution",
  failure: "caution",
  fail: "caution",
  missing: "caution",
  bug: "caution",
};

const GITHUB_KINDS = new Set<string>(["note", "tip", "important", "warning", "caution"]);

/** `[!TYPE]` plus an optional Obsidian fold marker (+/-). */
const MARKER = /^\[!([a-z]+)\]([+-]?)(?=[ \t\n]|$)/i;

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/**
 * Turn `> [!NOTE]` blockquotes (GitHub alerts) and `> [!info] Title` (Obsidian callouts)
 * into `<div class="markdown-alert markdown-alert-*">` blocks, GitHub's own markup.
 * The original syntax flavour is recorded in `data-alert-type` / `data-alert-source`
 * for the compatibility analyzer.
 */
export function remarkAlerts() {
  return (tree: Root) => {
    visit(tree, "blockquote", (node: Blockquote) => {
      const first = node.children[0];
      if (first?.type !== "paragraph") return;
      const text = first.children[0];
      if (text?.type !== "text") return;

      const match = MARKER.exec(text.value);
      if (!match) return;
      const type = match[1].toLowerCase();
      const kind = CALLOUT_ALIASES[type];
      if (!kind) return;
      const fold = match[2];

      // Everything after the marker up to the end of its line is the (Obsidian) custom title.
      // It may span several inline nodes, e.g. `> [!tip] Use *this* one`.
      const titleNodes: PhrasingContent[] = [];
      const rest = text.value.slice(match[0].length);
      const newline = rest.indexOf("\n");
      if (newline >= 0) {
        titleNodes.push({ type: "text", value: rest.slice(0, newline) });
        text.value = rest.slice(newline + 1);
        if (!text.value) first.children.shift();
      } else {
        titleNodes.push({ type: "text", value: rest });
        first.children.shift();
        while (first.children.length) {
          const next = first.children[0];
          if (next.type === "break") {
            first.children.shift();
            break;
          }
          if (next.type === "text" && next.value.includes("\n")) {
            const cut = next.value.indexOf("\n");
            titleNodes.push({ type: "text", value: next.value.slice(0, cut) });
            next.value = next.value.slice(cut + 1);
            if (!next.value) first.children.shift();
            break;
          }
          titleNodes.push(first.children.shift()!);
        }
      }
      if (!first.children.length) node.children.shift();

      const head = titleNodes[0];
      if (head?.type === "text") head.value = head.value.replace(/^[ \t]+/, "");
      const hasCustomTitle = titleNodes.some((n) => n.type !== "text" || n.value.trim() !== "");

      // GitHub accepts the five kinds case-insensitively, but no fold marker or custom title.
      const isGitHub = GITHUB_KINDS.has(type) && !fold && !hasCustomTitle;

      const title: Paragraph = {
        type: "paragraph",
        children: hasCustomTitle
          ? titleNodes
          : [{ type: "text", value: titleCase(type) } satisfies Text],
        data: { hProperties: { className: ["markdown-alert-title"] } },
      };
      node.children.unshift(title);

      node.data = {
        ...node.data,
        hName: "div",
        hProperties: {
          className: ["markdown-alert", `markdown-alert-${kind}`],
          dataAlertType: type,
          dataAlertSource: isGitHub ? "github" : "obsidian",
          ...(fold ? { dataAlertFold: fold } : {}),
        },
      };
    });
  };
}
