import type { Html, Link, Nodes, Root } from "mdast";
import type { Position } from "unist";
import { visit } from "unist-util-visit";
import { parseMarkdown, type ParsedMarkdown } from "../preview/pipeline.ts";
import { createLocator, type Locator } from "../preview/positions.ts";
import type { FeatureHit, FeatureId } from "./features.ts";

const HTML_TAG = /<([a-zA-Z][a-zA-Z0-9-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
const STYLE_ATTR = /(?:^|\s)style\s*=/i;
const CLASS_ATTR = /(?:^|\s)class\s*=/i;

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

/**
 * Maps positions in the parsed (fence-normalised) text back to the original source.
 * Normalisation keeps line numbers but rewrites `::: kind Title` lines, so on those lines
 * only whole-line ranges are reliable.
 */
class SourceMap {
  readonly original: Locator;
  readonly parsed: Locator;
  private readonly changedLines = new Set<number>();
  private readonly identical: boolean;

  constructor(original: string, parsed: string) {
    this.original = createLocator(original);
    this.parsed = createLocator(parsed);
    this.identical = original === parsed;
    if (!this.identical) {
      const a = original.split("\n");
      const b = parsed.split("\n");
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) this.changedLines.add(i + 1);
    }
  }

  /** Whole-line range covering lines `start`..`end`. */
  lines(start: number, end: number): Pick<FeatureHit, "line" | "endLine" | "from" | "to"> {
    return {
      line: start,
      endLine: end,
      from: this.original.lineStart(start),
      to: this.original.lineEnd(end),
    };
  }

  range(position: Position): Pick<FeatureHit, "line" | "endLine" | "from" | "to"> {
    const { start, end } = position;
    if (this.identical) {
      return { line: start.line, endLine: end.line, from: start.offset!, to: end.offset! };
    }
    if (this.changedLines.has(start.line) || this.changedLines.has(end.line)) {
      return this.lines(start.line, end.line);
    }
    const at = (line: number, column: number) =>
      Math.min(this.original.lineStart(line) + column - 1, this.original.lineEnd(line));
    return {
      line: start.line,
      endLine: end.line,
      from: at(start.line, start.column),
      to: at(end.line, end.column),
    };
  }

  offsets(from: number, to: number): Pick<FeatureHit, "line" | "endLine" | "from" | "to"> {
    return this.range(this.parsed.position(from, to));
  }
}

function htmlHits(
  node: Html,
  parsedSource: string,
  map: SourceMap,
  push: (feature: FeatureId, range: ReturnType<SourceMap["range"]>, detail?: string) => void,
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
  const push = (feature: FeatureId, range: ReturnType<SourceMap["range"]>, detail?: string) => {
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
