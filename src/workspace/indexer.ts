import type { Html, Nodes, Root } from "mdast";
import { visit } from "unist-util-visit";
import { headingsOf, parseMarkdown, type ParsedMarkdown } from "../preview/parse.ts";
import { SourceMap } from "../preview/positions.ts";
import type { Heading } from "../preview/rehypeHeadings.ts";
import { EXTERNAL } from "./paths.ts";

/** A link from a document to another file (or to itself with a path). */
export interface OutLink {
  /** `href`: a Markdown/HTML destination; `wiki`: `[[target]]` (resolved by name). */
  kind: "href" | "wiki";
  /** The destination as written (href), or the wiki target (page name, no `#`). */
  target: string;
  /** The `#fragment` (decoded for hrefs; the heading's slug for wiki links), or null. */
  anchor: string | null;
  /** `![image](…)`, `<img src>` or `![[embed]]`. */
  image: boolean;
  /** The whole link in the source (offsets into the original text). */
  from: number;
  to: number;
  /** Where the destination's path is written, for rewriting it (offsets), if found. */
  pathFrom?: number;
  pathTo?: number;
  /** 1-based line. */
  line: number;
  /** The line's text (trimmed, shortened), shown with backlinks. */
  context: string;
}

export interface DocIndex {
  headings: Heading[];
  links: OutLink[];
}

interface WikiProps {
  dataSyntax?: string;
  dataTarget?: string;
}

const HTML_DEST = /\b(href|src)\s*=\s*(["'])([^"'\n]*)\2/gi;

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The line around offset, trimmed and shortened for display. */
export function contextOf(source: string, offset: number): string {
  const start = source.lastIndexOf("\n", offset - 1) + 1;
  const end = source.indexOf("\n", offset);
  const line = source.slice(start, end === -1 ? undefined : end).trim();
  return line.length > 160 ? `${line.slice(0, 157)}…` : line;
}

/** Whether a destination can point at a workspace file (not external, not `#x` alone). */
function isFileLink(url: string): boolean {
  return !!url && !url.startsWith("#") && !EXTERNAL.test(url);
}

/** Every link from this document to a file, with source positions. */
export function linksOf(source: string, { tree, file }: ParsedMarkdown): OutLink[] {
  const parsed = String(file.value);
  const map = new SourceMap(source, parsed);
  const out: OutLink[] = [];

  const push = (
    link: Omit<OutLink, "from" | "to" | "line" | "context">,
    start: number,
    end: number,
  ) => {
    const range = map.offsets(start, end);
    out.push({
      ...link,
      from: range.from,
      to: range.to,
      line: range.line,
      context: contextOf(source, range.from),
    });
  };

  /** Locate `dest` inside the node's source and record where its path part is. */
  const withPath = (
    link: Omit<OutLink, "from" | "to" | "line" | "context">,
    start: number,
    end: number,
    dest: string,
  ) => {
    const raw = parsed.slice(start, end);
    const at = raw.lastIndexOf(dest);
    const pathLength = dest.split("#")[0].length;
    const before = out.length;
    push(link, start, end);
    if (at !== -1 && pathLength) {
      const range = map.offsets(start + at, start + at + pathLength);
      out[before].pathFrom = range.from;
      out[before].pathTo = range.to;
    }
  };

  visit(tree as Root, (node: Nodes) => {
    if (!node.position) return;
    const start = node.position.start.offset!;
    const end = node.position.end.offset!;
    switch (node.type) {
      case "link":
      case "image": {
        const props = (node.data as { hProperties?: WikiProps } | undefined)?.hProperties;
        if (props?.dataSyntax === "wikilink" || props?.dataSyntax === "wikiembed") {
          const hash = node.url.indexOf("#");
          const fromUrl = decode(hash === -1 ? node.url : node.url.slice(0, hash));
          const target =
            props.dataTarget ?? (node.type === "image" ? fromUrl : fromUrl.replace(/\.md$/i, ""));
          if (!target) return;
          push(
            {
              kind: "wiki",
              target,
              anchor: hash === -1 ? null : decode(node.url.slice(hash + 1)),
              image: node.type === "image",
            },
            start,
            end,
          );
          return;
        }
        if (!isFileLink(node.url)) return;
        const hash = node.url.indexOf("#");
        withPath(
          {
            kind: "href",
            target: node.url,
            anchor: hash === -1 ? null : decode(node.url.slice(hash + 1)),
            image: node.type === "image",
          },
          start,
          end,
          node.url,
        );
        return;
      }
      case "definition": {
        if (!isFileLink(node.url)) return;
        const hash = node.url.indexOf("#");
        withPath(
          {
            kind: "href",
            target: node.url,
            anchor: hash === -1 ? null : decode(node.url.slice(hash + 1)),
            image: false,
          },
          start,
          end,
          node.url,
        );
        return;
      }
      case "html": {
        for (const m of (node as Html).value.matchAll(HTML_DEST)) {
          const dest = m[3];
          if (!isFileLink(dest)) continue;
          const at = start + m.index;
          // Raw HTML in blockquotes loses its `> ` prefixes: only trust exact positions.
          if (!parsed.startsWith(m[0], at)) continue;
          const hash = dest.indexOf("#");
          withPath(
            {
              kind: "href",
              target: dest,
              anchor: hash === -1 ? null : decode(dest.slice(hash + 1)),
              image: m[1].toLowerCase() === "src",
            },
            at,
            at + m[0].length,
            dest,
          );
        }
        return;
      }
    }
  });
  return out.sort((a, b) => a.from - b.from);
}

/** Headings and links of a document, for the workspace index. */
export function indexDocument(source: string): DocIndex {
  const parsed = parseMarkdown(source);
  return { headings: headingsOf(parsed), links: linksOf(source, parsed) };
}
