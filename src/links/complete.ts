import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { emojiList } from "../preview/emoji.ts";
import { loadEmoji } from "../preview/emojiLoad.ts";
import type { Heading } from "../preview/rehypeHeadings.ts";
import {
  hrefFor,
  isImage,
  isMarkdown,
  relativePath,
  resolveHref,
  resolveWiki,
  wikiTarget,
} from "../workspace/paths.ts";
import type { LinkModel } from "./model.ts";

/** What completion needs from an open folder. */
export interface WorkspaceCompletion {
  /** The open document's workspace path. */
  path: string;
  files: string[];
  /** Headings of another file, if it has been indexed. */
  headingsOf: (path: string) => Heading[] | undefined;
}

/** Files as relative link destinations from the open document. */
function fileOptions(ws: WorkspaceCompletion, images: boolean): Completion[] {
  return ws.files
    .filter((f) => f !== ws.path)
    .map((f) => {
      const rel = hrefFor(relativePath(ws.path, f));
      const preferred = images ? isImage(f) : isMarkdown(f);
      return {
        label: rel,
        type: isMarkdown(f) ? "namespace" : "text",
        detail: isImage(f) ? "image" : undefined,
        boost: preferred ? 1 : 0,
      };
    });
}

/** Completions for the text just before the cursor: `start` is where the replaced text begins. */
export interface LineCompletions {
  start: number;
  options: Completion[];
  /** The replaced text may keep growing with characters matching this. */
  validFor: RegExp;
}

const headingDetail = (depth: number, text: string) => `${"#".repeat(depth)} ${text}`;

let emojiOptions: Completion[] | null = null;

/** Every `:shortcode:` as a completion; empty (and loading the table) until it is loaded. */
function emojiCompletions(): Completion[] {
  if (emojiOptions) return emojiOptions;
  const list = emojiList();
  if (!list) {
    void loadEmoji();
    return [];
  }
  emojiOptions = list.flatMap((g) =>
    g.names.map((name) => ({
      label: `:${name}:`,
      displayLabel: `${g.emoji}  :${name}:`,
      detail: g.description,
      type: "text",
    })),
  );
  return emojiOptions;
}

/**
 * What to suggest for `before` (the line up to the cursor), or null. Pure, so the
 * contexts can be tested without an editor.
 */
export function completeLine(
  before: string,
  model: LinkModel,
  ws: WorkspaceCompletion | null = null,
): LineCompletions | null {
  let m: RegExpExecArray | null;

  if (ws) {
    // [[Page#Heading in another note
    if ((m = /\[\[([^\]|#]+)#([^\]|#]*)$/.exec(before))) {
      const target = resolveWiki(m[1], ws.files, ws.path).path;
      const headings = target ? (ws.headingsOf(target) ?? []) : [];
      return {
        start: before.length - m[2].length,
        validFor: /^[^\]|#]*$/,
        options: headings.map((h) => ({ label: h.text, detail: `H${h.depth}`, type: "constant" })),
      };
    }
    // [[name — every note in the folder (and images after ![[), by the shortest unique name.
    if ((m = /(!?)\[\[([^\]|#]*)$/.exec(before)) && !m[2].startsWith("#")) {
      const embed = m[1] === "!";
      const options: Completion[] = ws.files
        .filter((f) => f !== ws.path && (isMarkdown(f) || (embed && isImage(f))))
        .map((f) => ({
          label: wikiTarget(f, ws.files),
          detail: f,
          type: isMarkdown(f) ? "namespace" : "text",
          boost: embed === isImage(f) ? 1 : 0,
        }));
      if (!embed)
        options.push(
          ...model.headings.map((h) => ({
            label: `#${h.text}`,
            detail: `H${h.depth}`,
            type: "constant",
            boost: -1,
          })),
        );
      return { start: before.length - m[2].length, validFor: /^[^\]|#]*$/, options };
    }
    // ](other.md#anchor — headings of the linked file.
    if ((m = /\]\(([^)\s#]+)#([^)\s]*)$/.exec(before))) {
      const target = resolveHref(ws.path, m[1]);
      const headings = target ? (ws.headingsOf(target.path) ?? []) : [];
      return {
        start: before.length - m[2].length,
        validFor: /^[^)\s]*$/,
        options: headings.map((h) => ({
          label: h.id,
          detail: headingDetail(h.depth, h.text),
          type: "constant",
        })),
      };
    }
    // ](path and ![alt](path — files relative to this document, then this document's anchors.
    if ((m = /(!?)\[[^\]]*\]\(([^)\s#]*)$/.exec(before))) {
      return {
        start: before.length - m[2].length,
        validFor: /^[^)\s#]*$/,
        options: [
          ...fileOptions(ws, m[1] === "!"),
          ...model.headings.map((h) => ({
            label: `#${h.id}`,
            detail: headingDetail(h.depth, h.text),
            type: "constant",
            boost: -1,
          })),
        ],
      };
    }
    // src="path" and href="path" in HTML.
    if ((m = /\b(src|href)=["']([^"'#]*)$/i.exec(before)) && !/^[a-z]+:/i.test(m[2])) {
      return {
        start: before.length - m[2].length,
        validFor: /^[^"'#\s]*$/,
        options: fileOptions(ws, m[1].toLowerCase() === "src"),
      };
    }
  }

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
      options: emojiCompletions(),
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
export function linkCompletionSource(
  getModel: () => LinkModel,
  getWorkspace: () => WorkspaceCompletion | null = () => null,
) {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    const result = completeLine(before, getModel(), getWorkspace());
    if (!result || !result.options.length) return null;
    if (isQuietZone(context.state, context.pos)) return null;
    return {
      from: line.from + result.start,
      options: result.options,
      validFor: result.validFor,
    };
  };
}
