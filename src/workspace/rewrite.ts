import type { Html, Nodes, Root } from "mdast";
import { visit } from "unist-util-visit";
import { parseMarkdown } from "../preview/parse.ts";
import { SourceMap } from "../preview/positions.ts";
import { slugify } from "../preview/remarkInline.ts";
import { linksOf } from "./indexer.ts";
import { EXTERNAL, hrefFor, relativePath, resolveHref, resolveWiki, wikiTarget } from "./paths.ts";

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

interface WikiProps {
  dataSyntax?: string;
  dataTarget?: string;
}

const HTML_HREF = /\bhref\s*=\s*(["'])([^"'\n]*)\1/gi;

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Apply non-overlapping changes to a string. */
export function applyTextChanges(source: string, changes: TextChange[]): string {
  let out = source;
  for (const c of [...changes].sort((a, b) => b.from - a.from))
    out = out.slice(0, c.from) + c.insert + out.slice(c.to);
  return out;
}

export interface HeadingRename {
  /** The document that holds the heading. */
  target: string;
  oldId: string;
  newId: string;
  oldText: string;
  newText: string;
}

/**
 * Changes to `source` (the document at `docPath`) that keep its links to a renamed heading
 * working: `[x](target.md#old)`, `[x](#old)` in the target itself, `href="#old"`, and wiki
 * links `[[Target#Old text]]` / `[[#Old text]]`.
 */
export function rewriteHeadingLinks(
  source: string,
  docPath: string,
  rename: HeadingRename,
  files: string[],
): TextChange[] {
  if (rename.oldId === rename.newId && rename.oldText === rename.newText) return [];
  const { tree, file } = parseMarkdown(source);
  const parsed = String(file.value);
  const map = new SourceMap(source, parsed);
  const changes: TextChange[] = [];
  const same = (p: string) => p.toLowerCase() === rename.target.toLowerCase();

  /** Replace the anchor of `dest`, written inside parsed[start, end). */
  const anchorChange = (dest: string, start: number, end: number) => {
    const hash = dest.indexOf("#");
    const anchor = dest.slice(hash + 1);
    if (decode(anchor) !== rename.oldId || rename.oldId === rename.newId) return;
    const path = dest.slice(0, hash);
    const resolved = path ? resolveHref(docPath, path) : { path: docPath };
    if (!resolved || !same(resolved.path)) return;
    const raw = parsed.slice(start, end);
    const at = raw.lastIndexOf(`#${anchor}`);
    if (at === -1) return;
    const range = map.offsets(start + at + 1, start + at + 1 + anchor.length);
    changes.push({ from: range.from, to: range.to, insert: rename.newId });
  };

  visit(tree as Root, (node: Nodes) => {
    if (!node.position) return;
    const start = node.position.start.offset!;
    const end = node.position.end.offset!;
    if (node.type === "link" || node.type === "image" || node.type === "definition") {
      const props = (node.data as { hProperties?: WikiProps } | undefined)?.hProperties;
      if (props?.dataSyntax === "wikilink" || props?.dataSyntax === "wikiembed") {
        const raw = parsed.slice(start, end);
        const m = /^!?\[\[([^#|\]]*)#([^|\]]*)/.exec(raw);
        if (!m) return;
        const page = m[1].trim();
        const target = page ? resolveWiki(page, files, docPath).path : docPath;
        if (!target || !same(target)) return;
        const heading = m[2].trim();
        if (slugify(heading) !== slugify(rename.oldText) && heading !== rename.oldText) return;
        const headingAt = m[0].length - m[2].length + m[2].indexOf(heading);
        const range = map.offsets(start + headingAt, start + headingAt + heading.length);
        changes.push({ from: range.from, to: range.to, insert: rename.newText });
        return;
      }
      if (node.url.includes("#") && !EXTERNAL.test(node.url)) anchorChange(node.url, start, end);
      return;
    }
    if (node.type === "html") {
      for (const m of (node as Html).value.matchAll(HTML_HREF)) {
        const at = start + m.index;
        if (!parsed.startsWith(m[0], at) || !m[2].includes("#") || EXTERNAL.test(m[2])) continue;
        anchorChange(m[2], at, at + m[0].length);
      }
    }
  });
  return changes.sort((a, b) => a.from - b.from);
}

/**
 * Changes to `source` that keep its links working after files move. `docOld`/`docNew` are the
 * document's own path before and after (they differ when the document itself moves); `moved`
 * maps an old path to its new one (null if it stays). `oldFiles`/`newFiles` are the listings
 * before and after, for resolving wiki links.
 */
export function rewriteForMove(
  source: string,
  docOld: string,
  docNew: string,
  moved: (path: string) => string | null,
  oldFiles: string[],
  newFiles: string[],
): TextChange[] {
  const parsed = parseMarkdown(source);
  const changes: TextChange[] = [];
  const lower = new Map(oldFiles.map((f) => [f.toLowerCase(), f]));
  for (const link of linksOf(source, parsed)) {
    if (link.kind === "wiki") {
      const old = resolveWiki(link.target, oldFiles, docOld).path;
      if (!old) continue;
      const now = moved(old) ?? old;
      if (resolveWiki(link.target, newFiles, docNew).path === now) continue;
      const raw = source.slice(link.from, link.to);
      const at = raw.indexOf(link.target);
      if (at === -1) continue;
      changes.push({
        from: link.from + at,
        to: link.from + at + link.target.length,
        insert: wikiTarget(now, newFiles),
      });
      continue;
    }
    if (link.pathFrom === undefined || link.pathTo === undefined) continue;
    const resolved = resolveHref(docOld, link.target);
    if (!resolved) continue;
    const old = lower.get(resolved.path.toLowerCase()) ?? resolved.path;
    const now = moved(old) ?? old;
    if (now === old && docOld === docNew) continue;
    const rootRelative = link.target.startsWith("/");
    const href = hrefFor(rootRelative ? `/${now}` : relativePath(docNew, now));
    const written = source.slice(link.pathFrom, link.pathTo);
    if (decode(written) === decode(href)) continue;
    changes.push({ from: link.pathFrom, to: link.pathTo, insert: href });
  }
  return changes.sort((a, b) => a.from - b.from);
}

/** An ATX heading line: marker, content, then an optional `{#id}` and closing hashes. */
const ATX = /^( {0,3}#{1,6}[ \t]+)(.*?)((?:[ \t]*\{#[^\s{}#]+\})?(?:[ \t]+#+)?[ \t]*)$/;

/** The heading text as written on its line (with any inline Markdown). */
export function headingContent(line: string): string {
  const m = ATX.exec(line);
  return m ? m[2] : line.trim();
}

/** The heading line with new text, keeping its marker, custom id and closing hashes. */
export function withHeadingContent(line: string, text: string): string {
  const m = ATX.exec(line);
  if (m) return `${m[1]}${text}${m[3]}`;
  // Setext: the text line itself (the underline is on the next line).
  const keepId = /([ \t]*\{#[^\s{}#]+\}[ \t]*)$/.exec(line)?.[1] ?? "";
  return `${/^[ \t]*/.exec(line)![0]}${text}${keepId}`;
}
