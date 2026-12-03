import type { Definition, FootnoteDefinition, Html, Link, Nodes, Root } from "mdast";
import { visit } from "unist-util-visit";
import type { ParsedMarkdown } from "../preview/pipeline.ts";
import { SourceMap } from "../preview/positions.ts";
import type { Heading } from "../preview/rehypeHeadings.ts";
import { slugify } from "../preview/remarkInline.ts";

export type Severity = "error" | "warning" | "info";

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export interface LinkFix {
  label: string;
  changes: TextChange[];
  /** Where to put the cursor afterwards (offset in the changed document). */
  select?: number;
  /** Instead of changing the text, do this (e.g. create a missing file). */
  run?: () => void;
}

export interface LinkIssue {
  /** Offsets into the original source. */
  from: number;
  to: number;
  severity: Severity;
  message: string;
  fix?: LinkFix;
}

interface WikiProps {
  dataSyntax?: string;
  dataTarget?: string;
}

const HREF_ANCHOR = /\bhref\s*=\s*(["'])#([^"']*)\1/gi;
const ID_ATTR = /\b(?:id|name)\s*=\s*(["'])([^"']+)\1/gi;
/** `[text][label]` and `[label][]` left as text: remark found no definition. */
const UNDEFINED_REF = /(?<!\\)\[((?:[^[\]\\\n]|\\.)+)\]\[((?:[^[\]\\\n]|\\.)*)\]/g;
/** `[^label]` left as text: no footnote definition. */
const UNDEFINED_FOOTNOTE = /(?<!\\)\[\^([^\]\s]+)\](?!:)/g;
/** Inline nodes whose source must not be scanned for leftover brackets. */
const MASKED = new Set([
  "inlineCode",
  "inlineMath",
  "link",
  "image",
  "linkReference",
  "imageReference",
  "footnoteReference",
  "html",
]);

/** CommonMark label matching: case-insensitive, whitespace collapsed. */
export function normalizeLabel(label: string): string {
  return label.replace(/\s+/g, " ").trim().toLowerCase();
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

/** The candidate closest to `target`, if it is close enough to be a likely typo. */
export function closest(target: string, candidates: string[]): string | null {
  let best: string | null = null;
  let bestDistance = Infinity;
  const t = target.toLowerCase();
  for (const c of candidates) {
    const d = c.toLowerCase().startsWith(t) && t ? 0.5 : distance(t, c.toLowerCase());
    if (d < bestDistance) {
      best = c;
      bestDistance = d;
    }
  }
  return best !== null && bestDistance <= Math.max(2, Math.floor(target.length / 3)) ? best : null;
}

/** Text to append at the end of `source` as a new block, and where it starts. */
function appendBlock(source: string, block: string): { change: TextChange; start: number } {
  const sep = !source ? "" : source.endsWith("\n\n") ? "" : source.endsWith("\n") ? "\n" : "\n\n";
  return {
    change: { from: source.length, to: source.length, insert: `${sep}${block}\n` },
    start: source.length + sep.length,
  };
}

/**
 * Check every link that can be checked inside one document: anchors, reference links,
 * footnotes, unused definitions, empty targets and duplicate headings. Relative files and
 * external URLs are out of reach in the browser.
 */
export function validateLinks(
  source: string,
  { tree, file }: ParsedMarkdown,
  headings: Heading[],
): LinkIssue[] {
  const parsed = String(file.value);
  const map = new SourceMap(source, parsed);
  const issues: LinkIssue[] = [];

  const ids = new Set(headings.map((h) => h.id));
  const definitions = new Map<string, Definition>();
  const usedDefinitions = new Set<string>();
  const footnotes = new Map<string, FootnoteDefinition>();
  const usedFootnotes = new Set<string>();
  const phrasing: Nodes[] = [];
  const anchorLinks: { node: Link | Definition; anchor: string; wiki: boolean }[] = [];
  const htmlNodes: Html[] = [];

  visit(tree as Root, (node: Nodes) => {
    switch (node.type) {
      case "definition":
        if (!definitions.has(node.identifier)) definitions.set(node.identifier, node);
        if (node.url.startsWith("#"))
          anchorLinks.push({ node, anchor: node.url.slice(1), wiki: false });
        break;
      case "footnoteDefinition":
        footnotes.set(node.identifier, node);
        break;
      case "linkReference":
      case "imageReference":
        usedDefinitions.add(node.identifier);
        break;
      case "footnoteReference":
        usedFootnotes.add(node.identifier);
        break;
      case "link": {
        const props = (node.data as { hProperties?: WikiProps } | undefined)?.hProperties;
        const wiki = props?.dataSyntax === "wikilink";
        if (node.url.startsWith("#") && (!wiki || !props?.dataTarget))
          anchorLinks.push({ node, anchor: node.url.slice(1), wiki });
        else if (!node.url && !wiki) {
          issues.push({
            ...map.range(node.position!),
            severity: "warning",
            message: "Empty link target",
          });
        }
        break;
      }
      case "html":
        htmlNodes.push(node);
        for (const m of node.value.matchAll(ID_ATTR)) ids.add(m[2]);
        break;
      case "paragraph":
      case "heading":
      case "tableCell":
        phrasing.push(node);
        break;
    }
  });

  const headingIds = headings.map((h) => h.id);
  const headingTexts = headings.map((h) => h.text);

  // Links to #anchors that match no heading (or HTML id).
  for (const { node, anchor, wiki } of anchorLinks) {
    let decoded = anchor;
    try {
      decoded = decodeURIComponent(anchor);
    } catch {
      /* keep as written */
    }
    if (!anchor || ids.has(anchor) || ids.has(decoded)) continue;
    // Wiki links name the heading by its text; the preview slugifies that text.
    if (wiki && headingTexts.some((t) => slugify(t) === anchor)) continue;

    const start = node.position!.start.offset!;
    const raw = parsed.slice(start, node.position!.end.offset!);
    const issue: LinkIssue = {
      ...map.range(node.position!),
      severity: "error",
      message: `No heading with the id "#${decoded}" in this document`,
    };
    // The anchor's text inside the link, for the fix.
    let at = -1;
    let len = 0;
    if (wiki) {
      at = raw.indexOf("#") + 1;
      len = raw.slice(at).search(/[|\]]/);
    } else {
      at = raw.lastIndexOf(`#${anchor}`) + 1;
      len = anchor.length;
    }
    const suggestion = wiki
      ? closest(raw.slice(at, at + len), headingTexts)
      : closest(anchor, headingIds);
    if (at > 0 && len >= 0 && suggestion) {
      const range = map.offsets(start + at, start + at + len);
      issue.fix = {
        label: `Change to #${suggestion}`,
        changes: [{ from: range.from, to: range.to, insert: suggestion }],
      };
    }
    issues.push(issue);
  }

  // href="#anchor" in raw HTML.
  for (const node of htmlNodes) {
    const start = node.position!.start.offset!;
    for (const m of node.value.matchAll(HREF_ANCHOR)) {
      const anchor = m[2];
      if (!anchor || ids.has(anchor)) continue;
      const at = start + m.index;
      // Raw HTML inside blockquotes loses its `> ` prefixes: only trust exact positions.
      const range = parsed.startsWith(m[0], at)
        ? map.offsets(at, at + m[0].length)
        : map.range(node.position!);
      const suggestion = closest(anchor, headingIds);
      const anchorAt = at + m[0].indexOf("#") + 1;
      const anchorRange = map.offsets(anchorAt, anchorAt + anchor.length);
      issues.push({
        ...range,
        severity: "error",
        message: `No heading with the id "#${anchor}" in this document`,
        ...(suggestion && parsed.startsWith(m[0], at)
          ? {
              fix: {
                label: `Change to #${suggestion}`,
                changes: [{ from: anchorRange.from, to: anchorRange.to, insert: suggestion }],
              },
            }
          : {}),
      });
    }
  }

  // Reference links and footnotes left as plain text: their definition is missing.
  const missingRefs = new Set<string>();
  const missingNotes = new Set<string>();
  for (const node of phrasing) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) continue;
    let text = parsed.slice(start, end);
    visit(node as Nodes, (child: Nodes) => {
      if (child === node || !MASKED.has(child.type) || !child.position) return;
      const a = child.position.start.offset! - start;
      const b = child.position.end.offset! - start;
      text = text.slice(0, a) + " ".repeat(b - a) + text.slice(b);
      return "skip";
    });

    for (const m of text.matchAll(UNDEFINED_REF)) {
      if (m[1].startsWith("^") || m[1].startsWith("!")) continue;
      const label = m[2] || m[1];
      if (definitions.has(normalizeLabel(label))) continue;
      const labelAt = start + m.index + (m[2] ? m[1].length + 3 : 1);
      const range = map.offsets(labelAt, labelAt + label.length);
      const key = normalizeLabel(label);
      const fix = missingRefs.has(key)
        ? undefined
        : appendFix(source, `[${label}]: <>`, `[${label}]: <`.length, "Add a definition");
      missingRefs.add(key);
      issues.push({
        ...range,
        severity: "error",
        message: `No definition for the reference "[${label}]"`,
        ...(fix ? { fix } : {}),
      });
    }

    for (const m of text.matchAll(UNDEFINED_FOOTNOTE)) {
      const label = m[1];
      if (footnotes.has(normalizeLabel(label))) continue;
      const range = map.offsets(start + m.index, start + m.index + m[0].length);
      const key = normalizeLabel(label);
      const block = `[^${label}]: `;
      const fix = missingNotes.has(key)
        ? undefined
        : appendFix(source, block, block.length, "Add the footnote");
      missingNotes.add(key);
      issues.push({
        ...range,
        severity: "error",
        message: `No footnote "[^${label}]"`,
        ...(fix ? { fix } : {}),
      });
    }
  }

  // Definitions nothing refers to.
  for (const [id, node] of definitions) {
    if (usedDefinitions.has(id)) continue;
    const range = map.range(node.position!);
    const whole = map.lines(range.line, range.endLine);
    issues.push({
      ...range,
      severity: "warning",
      message: `The definition "[${node.label ?? id}]" is never used`,
      fix: {
        label: "Remove the definition",
        changes: [{ from: whole.from, to: Math.min(whole.to + 1, source.length), insert: "" }],
      },
    });
  }
  for (const [id, node] of footnotes) {
    if (usedFootnotes.has(id)) continue;
    const pos = node.position!;
    const range = map.lines(pos.start.line, pos.start.line);
    issues.push({
      ...range,
      severity: "warning",
      message: `The footnote "[^${node.label ?? id}]" is never referenced`,
    });
  }

  // Headings with the same text: "#id" reaches only the first one.
  const seen = new Map<string, Heading>();
  for (const h of headings) {
    const key = h.text.toLowerCase();
    const first = seen.get(key);
    if (!first) {
      seen.set(key, h);
      continue;
    }
    issues.push({
      ...map.lines(h.line, h.line),
      severity: "info",
      message: `Same text as the heading on line ${first.line}: "#${first.id}" links go there; this one is "#${h.id}"`,
    });
  }

  return issues.sort((a, b) => a.from - b.from || a.to - b.to);
}

function appendFix(source: string, block: string, cursorInBlock: number, label: string): LinkFix {
  const { change, start } = appendBlock(source, block);
  return { label, changes: [change], select: start + cursorInBlock };
}
