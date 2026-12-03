import type { Element, Root as HastRoot } from "hast";
import type { Root as MdastRoot } from "mdast";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import rehypeSlug from "rehype-slug";
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkDefinitionList, { defListHastHandlers } from "remark-definition-list";
import remarkDirective from "remark-directive";
import remarkFrontmatter from "remark-frontmatter";
import remarkGemoji from "remark-gemoji";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified, type PluggableList } from "unified";
import { VFile } from "vfile";
import { visit } from "unist-util-visit";
import { remarkAlerts } from "./remarkAlerts.ts";
import { remarkEmojiHits } from "./remarkEmojiHits.ts";
import { normalizeContainerFences, remarkContainers } from "./remarkContainers.ts";
import { rehypeHeadings, type Heading } from "./rehypeHeadings.ts";
import { remarkInlineExtensions } from "./remarkInline.ts";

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

/**
 * The remark (mdast) half of the pipeline, shared by the preview and the compatibility
 * analyzer so the two can never drift. Order matters; see CLAUDE.md.
 */
export const remarkPlugins: PluggableList = [
  [remarkFrontmatter, ["yaml", "toml"]],
  // Single-tilde `~x~` is left to remarkInlineExtensions: subscript without spaces, strikethrough with.
  [remarkGfm, { singleTilde: false }],
  remarkMath,
  remarkDefinitionList,
  remarkDirective,
  remarkContainers,
  // Records `:shortcode:` positions for the analyzer before gemoji replaces them.
  remarkEmojiHits,
  remarkGemoji,
  remarkAlerts,
  remarkInlineExtensions,
];

/** The remark half: parse plus mdast transforms. No DOM, so it also runs in Node and Workers. */
const parser = unified().use(remarkParse).use(remarkPlugins);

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
  // KaTeX runs after sanitizing: its trusted output (MathML + spans) would not survive the allowlist.
  .use(rehypeKatex, { strict: "ignore" })
  .use(rehypeStringify);

export interface ParsedMarkdown {
  tree: MdastRoot;
  /** The source after container-fence normalisation; mdast positions refer to this text. */
  file: VFile;
}

export function parseMarkdown(source: string): ParsedMarkdown {
  const file = new VFile(normalizeContainerFences(source));
  // The plugins transform mdast to mdast, so the result is still a Root.
  const tree = parser.runSync(parser.parse(file), file) as MdastRoot;
  return { tree, file };
}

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
