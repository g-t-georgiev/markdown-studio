import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { gemoji } from "gemoji";
import type { LinkModel } from "./model.ts";

/** Completions for the text just before the cursor: `start` is where the replaced text begins. */
export interface LineCompletions {
  start: number;
  options: Completion[];
  /** The replaced text may keep growing with characters matching this. */
  validFor: RegExp;
}

const headingDetail = (depth: number, text: string) => `${"#".repeat(depth)} ${text}`;

const EMOJI: Completion[] = gemoji.flatMap((g) =>
  g.names.map((name) => ({
    label: `:${name}:`,
    displayLabel: `${g.emoji}  :${name}:`,
    detail: g.description,
    type: "text",
  })),
);

/**
 * What to suggest for `before` (the line up to the cursor), or null. Pure, so the
 * contexts can be tested without an editor.
 */
export function completeLine(before: string, model: LinkModel): LineCompletions | null {
  let m: RegExpExecArray | null;

  // [[#Heading in this document]] — wiki links name headings by their text.
  if ((m = /\[\[#([^\]|#]*)$/.exec(before))) {
    return {
      start: before.length - m[1].length,
      validFor: /^[^\]|#]*$/,
      options: model.headings.map((h) => ({
        label: h.text,
        detail: `H${h.depth}`,
        type: "constant",
      })),
    };
  }

  // [[Page — pages already linked, plus headings of this document.
  if ((m = /\[\[([^\]|#]*)$/.exec(before))) {
    return {
      start: before.length - m[1].length,
      validFor: /^[^\]|#]*$/,
      options: [
        ...model.wikiPages.map((p) => ({ label: p, type: "namespace" })),
        ...model.headings.map((h) => ({
          label: `#${h.text}`,
          detail: `H${h.depth}`,
          type: "constant",
          boost: -1,
        })),
      ],
    };
  }

  // [^footnote
  if ((m = /\[\^([^\]\s]*)$/.exec(before))) {
    return {
      start: before.length - m[1].length,
      validFor: /^[^\]\s]*$/,
      options: model.footnotes.map((f) => ({ label: f, type: "variable" })),
    };
  }

  // [text][label
  if ((m = /\]\[([^\]]*)$/.exec(before))) {
    return {
      start: before.length - m[1].length,
      validFor: /^[^\]]*$/,
      options: model.definitions.map((d) => ({ label: d, type: "variable" })),
    };
  }

  // ](#anchor or href="#anchor
  if ((m = /(?:\]\(|\bhref=["'])#([^)\s"']*)$/.exec(before))) {
    return {
      start: before.length - m[1].length,
      validFor: /^[^)\s"']*$/,
      options: model.headings.map((h) => ({
        label: h.id,
        detail: headingDetail(h.depth, h.text),
        type: "constant",
      })),
    };
  }

  // ](target — anchors and the targets this document already uses.
  if ((m = /\]\(([^)\s#]*)$/.exec(before))) {
    return {
      start: before.length - m[1].length,
      validFor: /^[^)\s#]*$/,
      options: [
        ...model.targets.map((t) => ({ label: t, type: "namespace" })),
        ...model.headings.map((h) => ({
          label: `#${h.id}`,
          detail: headingDetail(h.depth, h.text),
          type: "constant",
          boost: -1,
        })),
      ],
    };
  }

  // :emoji (two letters at least, at a word start: not 10:30 or http:)
  if ((m = /(?:^|[\s([{])(:[a-z0-9_+-]{2,})$/i.exec(before))) {
    return {
      start: before.length - m[1].length,
      validFor: /^:[a-z0-9_+-]*$/i,
      options: EMOJI,
    };
  }

  return null;
}

const NO_COMPLETION = new Set([
  "FencedCode",
  "CodeBlock",
  "InlineCode",
  "CodeText",
  "HTMLBlock",
  "CommentBlock",
  "Comment",
]);

/** Whether `pos` sits in code, an HTML comment or the frontmatter, where suggestions are noise. */
export function isQuietZone(state: EditorState, pos: number): boolean {
  for (let node = syntaxTree(state).resolveInner(pos, -1); node.parent; node = node.parent) {
    if (NO_COMPLETION.has(node.name)) return true;
  }
  // The Markdown grammar has no frontmatter: look for a leading `---` / `+++` block.
  const doc = state.doc;
  const first = doc.line(1).text;
  if (first !== "---" && first !== "+++") return false;
  for (let n = 2; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (line.text === first) return pos <= line.to;
  }
  return true;
}

/** A CodeMirror completion source over the latest link model. */
export function linkCompletionSource(getModel: () => LinkModel) {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    const result = completeLine(before, getModel());
    if (!result || !result.options.length) return null;
    if (isQuietZone(context.state, context.pos)) return null;
    return {
      from: line.from + result.start,
      options: result.options,
      validFor: result.validFor,
    };
  };
}
