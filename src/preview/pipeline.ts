import type { Element, Root as HastRoot } from "hast";
import rehypeRaw from "rehype-raw";
import rehypeSlug from "rehype-slug";
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import { defListHastHandlers } from "remark-definition-list";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { parseMarkdown, type ParsedMarkdown } from "./parse.ts";
import { rehypeHeadings, type Heading } from "./rehypeHeadings.ts";

export { headingsOf, parseMarkdown, remarkPlugins, type ParsedMarkdown } from "./parse.ts";

/** Block-level tags that get a `data-line` attribute for scroll sync and source mapping. */
const LINE_TAGGED = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "pre",
  "blockquote",
  "table",
  "tr",
  "hr",
  "details",
  "div",
  "img",
  "dl",
  "dt",
  "dd",
]);

/**
 * Attach the 1-based source line of each block element as `data-line`.
 * Runs after rehype-raw so raw HTML blocks (e.g. <details>) are mapped too.
 */
function rehypeSourceLines() {
  return (tree: HastRoot) => {
    visit(tree, "element", (node: Element) => {
      const line = node.position?.start.line;
      if (line && LINE_TAGGED.has(node.tagName)) {
        node.properties = { ...node.properties, dataLine: line };
      }
    });
  };
}

type AttributeRule = NonNullable<SanitizeSchema["attributes"]>[string][number];

/**
 * Extend the default allowlist for `tag`. Class names are merged into the default
 * `className` rule (hast-util-sanitize only honours one rule per property name).
 */
function allow(
  tag: string,
  extra: AttributeRule[] = [],
  classes: (string | RegExp)[] = [],
): AttributeRule[] {
  const base = defaultSchema.attributes?.[tag] ?? [];
  const isClassRule = (r: AttributeRule) => Array.isArray(r) && r[0] === "className";
  const defaultClasses = base.filter(isClassRule).flatMap((r) => (r as unknown[]).slice(1)) as (
    | string
    | RegExp
  )[];
  const rules = base.filter((r) => !isClassRule(r));
  const allClasses = [...defaultClasses, ...classes];
  return [
    ...rules,
    ...extra,
    ...(allClasses.length ? [["className", ...allClasses] as AttributeRule] : []),
  ];
}

const ALERT_CLASSES = ["note", "tip", "important", "warning", "caution"].map(
  (k) => `markdown-alert-${k}`,
);

/** GitHub-like sanitize allowlist, extended with source-line data and a few presentational attributes. */
const schema: SanitizeSchema = {
  ...defaultSchema,
  // Keep heading ids readable (GitHub prefixes them with "user-content-").
  clobberPrefix: "",
  // Embedded (pasted) images are data: URIs. Only allowlisted elements keep a src, and an
  // <img> never runs scripts, so this does not open the door to active content.
  protocols: {
    ...defaultSchema.protocols,
    src: [...(defaultSchema.protocols?.src ?? []), "data"],
  },
  tagNames: [...(defaultSchema.tagNames ?? []), "mark", "abbr", "picture", "source", "u"],
  attributes: {
    ...defaultSchema.attributes,
    "*": [...(defaultSchema.attributes?.["*"] ?? []), "dataLine", "align", "dataSyntax"],
    a: allow("a", ["dataTarget"], ["wikilink", "wikilink-embed"]),
    img: allow("img", ["width", "height", "align", "loading"]),
    source: ["srcSet", "media", "type"],
    abbr: ["title"],
    code: allow("code", [], [/^language-./, "math-inline", "math-display"]),
    div: allow(
      "div",
      ["dataContainer", "dataAlertType", "dataAlertSource", "dataAlertFold"],
      ["markdown-alert", ...ALERT_CLASSES, "custom-container"],
    ),
    p: allow("p", [], ["markdown-alert-title", "container-title"]),
    details: allow("details", ["dataContainer"]),
    input: allow("input", ["dataLine"]),
  },
};

/** The rehype half: mdast → sanitized HTML string. */
const renderer = unified()
  .use(remarkRehype, { allowDangerousHtml: true, handlers: defListHastHandlers })
  .use(rehypeRaw)
  .use(rehypeSourceLines)
  // GitHub-compatible heading ids (github-slugger), so `#anchor` links resolve.
  .use(rehypeSlug)
  // Records the ids rehype-slug just assigned (outline, link completion and validation).
  .use(rehypeHeadings)
  .use(rehypeSanitize, schema)
  // Math stays `code.math-inline` / `code.math-display` here: KaTeX renders it lazily in the
  // preview (enhance.ts, math.ts), after sanitizing, so its trusted output skips the allowlist.
  .use(rehypeStringify);

export interface RenderedMarkdown extends ParsedMarkdown {
  html: string;
  /** Every heading with the id the preview gave it, in document order. */
  headings: Heading[];
}

/**
 * Render to HTML and keep the mdast, so the compatibility analyzer can reuse the parse
 * (parsing is by far the most expensive step). Rendering does not mutate the mdast.
 */
export function renderDocument(source: string): RenderedMarkdown {
  const parsed = parseMarkdown(source);
  const hast = renderer.runSync(parsed.tree, parsed.file) as HastRoot;
  const html = renderer.stringify(hast, parsed.file);
  return { ...parsed, html, headings: parsed.file.data.headings ?? [] };
}

export function renderMarkdown(source: string): string {
  return renderDocument(source).html;
}
