import type { Heading } from "../preview/rehypeHeadings.ts";

export const TOC_START = "<!-- toc -->";
export const TOC_END = "<!-- /toc -->";

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/** Index of the heading whose section contains `line` (the last heading at or above it), or -1. */
export function sectionAt(headings: Heading[], line: number): number {
  let lo = 0;
  let hi = headings.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (headings[mid].line <= line) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * The headings a table of contents lists: everything except a lone top-level title
 * (the only `#` heading, when it comes first, names the document rather than a section).
 */
export function tocHeadings(headings: Heading[]): Heading[] {
  const h1 = headings.filter((h) => h.depth === 1);
  return h1.length === 1 && headings[0] === h1[0] ? headings.slice(1) : headings;
}

function escapeLabel(text: string): string {
  return text.replace(/([[\]\\])/g, "\\$1");
}

/** A nested Markdown list of links to `headings`, wrapped in TOC markers so it can be updated. */
export function buildToc(headings: Heading[]): string {
  const listed = tocHeadings(headings);
  if (!listed.length) return `${TOC_START}\n${TOC_END}`;
  const base = Math.min(...listed.map((h) => h.depth));
  // Never skip a nesting level: a list item can only be one level deeper than the previous one.
  let prev = base - 1;
  const lines = listed.map((h) => {
    const level = Math.min(h.depth, prev + 1);
    prev = level;
    return `${"  ".repeat(level - base)}- [${escapeLabel(h.text)}](#${h.id})`;
  });
  return [TOC_START, ...lines, TOC_END].join("\n");
}

/** The range of an existing TOC block (markers included), or null. */
export function findToc(source: string): { from: number; to: number } | null {
  const start = source.indexOf(TOC_START);
  if (start === -1) return null;
  const end = source.indexOf(TOC_END, start + TOC_START.length);
  return end === -1 ? null : { from: start, to: end + TOC_END.length };
}

/** 1-based first and last line of a top-level block (paragraph, list, code, frontmatter…). */
export interface BlockLines {
  start: number;
  end: number;
}

/**
 * Insert a table of contents at the cursor, or refresh the document's existing one.
 * A cursor inside a block (frontmatter, a list, a code fence) inserts after that block, so
 * the TOC never splits one. Returns null when there is nothing to change.
 */
export function upsertToc(
  source: string,
  cursor: number,
  headings: Heading[],
  blocks: BlockLines[] = [],
): TextChange | null {
  const toc = buildToc(headings);
  const existing = findToc(source);
  if (existing) {
    return source.slice(existing.from, existing.to) === toc ? null : { ...existing, insert: toc };
  }
  const lines = source.split("\n");
  const cursorLine = source.slice(0, cursor).split("\n").length;
  const block = blocks.find((b) => b.start <= cursorLine && cursorLine <= b.end);
  const line = Math.min(block ? block.end : cursorLine, lines.length);
  const lineStart = lines.slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0);
  const lineEnd = lineStart + lines[line - 1].length;
  // On a blank line, fill it; otherwise add the block after the line.
  const from = source.slice(lineStart, lineEnd).trim() ? lineEnd : lineStart;
  const before = source.slice(0, from);
  const after = source.slice(lineEnd);
  // Keep the list its own block: one blank line on each side.
  const lead = !before || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail =
    !after.trim() || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  return { from, to: lineEnd, insert: `${lead}${toc}${trail}` };
}
