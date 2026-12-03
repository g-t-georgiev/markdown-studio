import { HighlightStyle } from "@codemirror/language";
import { Tag, tags as t } from "@lezer/highlight";
import {
  Emoji,
  Subscript,
  Superscript,
  type DelimiterType,
  type MarkdownConfig,
} from "@lezer/markdown";

/**
 * Editor-side parsing for syntax the preview supports beyond CommonMark/GFM,
 * so it gets highlighted while typing: `==highlight==`, `[[wiki links]]`,
 * `~sub~`, `^sup^`, `:emoji:` and `::: containers`.
 */

const highlightTag = Tag.define();
const wikiLinkTag = Tag.define(t.link);
const containerTag = Tag.define(t.processingInstruction);

const EQUALS = 61;
const BRACKET_OPEN = 91;
const BRACKET_CLOSE = 93;
const COLON = 58;

const HighlightDelim: DelimiterType = { resolve: "Highlight", mark: "HighlightMark" };
const isSpace = (s: string) => s === "" || /\s/.test(s);

const Highlight: MarkdownConfig = {
  defineNodes: [
    { name: "Highlight", style: highlightTag },
    { name: "HighlightMark", style: t.processingInstruction },
  ],
  parseInline: [
    {
      name: "Highlight",
      parse(cx, next, pos) {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS)
          return -1;
        const before = cx.slice(pos - 1, pos);
        const after = cx.slice(pos + 2, pos + 3);
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, !isSpace(after), !isSpace(before));
      },
      after: "Emphasis",
    },
  ],
};

const WikiLink: MarkdownConfig = {
  defineNodes: [
    { name: "WikiLink", style: wikiLinkTag },
    { name: "WikiLinkMark", style: t.processingInstruction },
  ],
  parseInline: [
    {
      name: "WikiLink",
      parse(cx, next, pos) {
        let start = pos;
        if (next === 33 /* ! */ && cx.char(pos + 1) === BRACKET_OPEN) start = pos + 1;
        else if (next !== BRACKET_OPEN) return -1;
        if (cx.char(start + 1) !== BRACKET_OPEN) return -1;
        for (let i = start + 2; i < cx.end; i++) {
          const c = cx.char(i);
          if (c === 10 || c === BRACKET_OPEN) return -1;
          if (c === BRACKET_CLOSE) {
            if (cx.char(i + 1) !== BRACKET_CLOSE || i === start + 2) return -1;
            const end = i + 2;
            return cx.addElement(
              cx.elt("WikiLink", pos, end, [
                cx.elt("WikiLinkMark", pos, start + 2),
                cx.elt("WikiLinkMark", i, end),
              ]),
            );
          }
        }
        return -1;
      },
      before: "Link",
    },
  ],
};

/** `:::` container fence lines (opening `::: kind title` or closing `:::`) as a leaf block. */
const FENCE = /^:{3,}(\s*[A-Za-z][\w-]*.*)?\s*$/;

const ContainerFence: MarkdownConfig = {
  defineNodes: [{ name: "ContainerFence", block: true, style: containerTag }],
  parseBlock: [
    {
      name: "ContainerFence",
      parse(cx, line) {
        if (line.next !== COLON || !FENCE.test(line.text.slice(line.pos))) return false;
        cx.addElement(
          cx.elt("ContainerFence", cx.lineStart + line.pos, cx.lineStart + line.text.length),
        );
        cx.nextLine();
        return true;
      },
      // A fence line ends a preceding paragraph instead of continuing it.
      endLeaf: (_cx, line) => line.next === COLON && FENCE.test(line.text.slice(line.pos)),
    },
  ],
};

export const markdownExtensions = [
  Highlight,
  WikiLink,
  ContainerFence,
  Subscript,
  Superscript,
  Emoji,
];

export const extendedSyntaxHighlight = HighlightStyle.define([
  { tag: highlightTag, backgroundColor: "var(--md-highlight-bg)", borderRadius: "2px" },
  { tag: wikiLinkTag, color: "var(--md-link)", textDecoration: "underline dotted" },
  { tag: containerTag, color: "var(--md-keyword)", fontWeight: "600" },
]);
