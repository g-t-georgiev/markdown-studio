import type { Html, Link, Nodes, Root } from "mdast";
import { visit } from "unist-util-visit";
import { parseMarkdown, type ParsedMarkdown } from "../preview/pipeline.ts";
import { SourceMap, type SourceRange } from "../preview/positions.ts";
import type { FeatureHit, FeatureId } from "./features.ts";

const HTML_TAG = /<([a-zA-Z][a-zA-Z0-9-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const STYLE_ATTR = /(?:^|\s)style\s*=/i;
const CLASS_ATTR = /(?:^|\s)class\s*=/i;
const DATA_SRC = /(?:^|\s)src\s*=\s*["']?data:/i;
const DATA_URL = /^data:/i;

const SYNTAX_FEATURES = new Set<string>([
  "highlight",
  "subscript",
  "superscript",
  "strike-single",
  "wikilink",
  "wikiembed",
  "container",
]);

interface HProps {
  dataSyntax?: string;
  dataAlertSource?: string;
  dataAlertType?: string;
  dataContainer?: string;
}

function htmlHits(
  node: Html,
  parsedSource: string,
  map: SourceMap,
  push: (feature: FeatureId, range: SourceRange, detail?: string) => void,
): void {
  const start = node.position!.start.offset!;
  const whole = map.range(node.position!);
  for (const m of node.value.matchAll(HTML_TAG)) {
    // Raw HTML inside blockquotes loses its `> ` prefixes, so only trust exact matches.
    const at = start + m.index;
    const range = parsedSource.startsWith(m[0], at) ? map.offsets(at, at + m[0].length) : whole;
    const tag = m[1].toLowerCase();
    push(`html-tag:${tag}`, range, tag);
    if (STYLE_ATTR.test(m[2])) push("html-attr:style", range, tag);
    if (CLASS_ATTR.test(m[2])) push("html-attr:class", range, tag);
    if (tag === "img" && DATA_SRC.test(m[2])) push("image-data-uri", range, tag);
  }
}

/**
 * Walk the parsed document and report every non-core syntax feature with its source range.
 * Pass the preview's parse (`renderDocument`) to avoid parsing twice.
 */
export function detectFeatures(
  source: string,
  { tree, file }: ParsedMarkdown = parseMarkdown(source),
): FeatureHit[] {
  return detectInTree(tree, String(file.value), source, file.data.emojiShortcodes ?? []);
}

export function detectInTree(
  tree: Root,
  parsedSource: string,
  source: string,
  emoji: { name: string; from: number; to: number }[] = [],
): FeatureHit[] {
  const map = new SourceMap(source, parsedSource);
  const hits: FeatureHit[] = [];
  const push = (feature: FeatureId, range: SourceRange, detail?: string) => {
    hits.push(detail === undefined ? { feature, ...range } : { feature, ...range, detail });
  };

  visit(tree, (node: Nodes) => {
    const position = node.position;
    if (!position) return;
    const range = () => map.range(position);
    const props = (node.data as { hProperties?: HProps } | undefined)?.hProperties;

    // Nodes produced by the extended-syntax plugins say what they are.
    const syntax = props?.dataSyntax;
    if (syntax && SYNTAX_FEATURES.has(syntax)) {
      if (syntax === "container") {
        // Fence lines were rewritten by normalisation: use whole lines.
        push("container", map.lines(position.start.line, position.end.line), props.dataContainer);
      } else {
        push(syntax as FeatureId, range());
      }
      return;
    }

    switch (node.type) {
      case "heading": {
        const id = node.data?.customId;
        // The whole first line: the fix moves the id in front of the heading text.
        if (id) push("heading-id-attr", map.lines(position.start.line, position.start.line), id);
        break;
      }
      case "table":
        push("table", range());
        if (node.align?.some((a) => a !== null))
          push("table-align", map.lines(position.start.line, position.start.line + 1));
        break;
      case "delete":
        push("strikethrough", range());
        break;
      case "listItem":
        if (typeof node.checked === "boolean") {
          // Only the first line: the item may hold nested blocks.
          push("tasklist", map.lines(position.start.line, position.start.line));
        }
        break;
      case "link": {
        const raw = parsedSource.slice(position.start.offset, position.end.offset);
        if (!raw.startsWith("[") && !raw.startsWith("<"))
          push("autolink-literal", range(), (node as Link).url);
        break;
      }
      case "image":
      case "definition":
        if (DATA_URL.test(node.url)) push("image-data-uri", range());
        break;
      case "footnoteReference":
      case "footnoteDefinition":
        push("footnote", range());
        break;
      case "blockquote":
        if (props?.dataAlertSource === "github") push("alert-github", range(), props.dataAlertType);
        else if (props?.dataAlertSource === "obsidian")
          push("callout-obsidian", range(), props.dataAlertType);
        break;
      case "inlineMath":
        push("math-inline", range());
        break;
      case "math":
        push("math-block", range());
        break;
      case "code":
        if (node.lang?.toLowerCase() === "mermaid") push("mermaid", range());
        break;
      case "yaml":
        push("frontmatter-yaml", range());
        break;
      case "toml" as Nodes["type"]:
        push("frontmatter-toml", range());
        break;
      case "html":
        htmlHits(node, parsedSource, map, push);
        break;
      case "defList" as Nodes["type"]:
        push("deflist", range());
        break;
    }
  });

  for (const e of emoji) push("emoji-shortcode", map.offsets(e.from, e.to), e.name);

  // Stable: on ties, outer nodes (visited first) come before what they contain.
  return hits.sort((a, b) => a.from - b.from);
}
