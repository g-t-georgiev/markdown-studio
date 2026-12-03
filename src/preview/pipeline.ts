import type { Element, Root as HastRoot } from "hast";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import rehypeSlug from "rehype-slug";
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkFrontmatter from "remark-frontmatter";
import remarkGemoji from "remark-gemoji";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { remarkAlerts } from "./remarkAlerts.ts";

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

/** GitHub-like sanitize allowlist, extended with source-line data and a few presentational attributes. */
const schema: SanitizeSchema = {
  ...defaultSchema,
  // Keep heading ids readable (GitHub prefixes them with "user-content-").
  clobberPrefix: "",
  tagNames: [...(defaultSchema.tagNames ?? []), "mark", "abbr", "picture", "source", "u"],
  attributes: {
    ...defaultSchema.attributes,
    "*": [...(defaultSchema.attributes?.["*"] ?? []), "dataLine", "align"],
    img: [...(defaultSchema.attributes?.img ?? []), "width", "height", "align", "loading"],
    source: ["srcSet", "media", "type"],
    abbr: ["title"],
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ["className", /^language-./, "math-inline", "math-display"],
    ],
    div: [
      ...(defaultSchema.attributes?.div ?? []),
      [
        "className",
        "markdown-alert",
        "markdown-alert-note",
        "markdown-alert-tip",
        "markdown-alert-important",
        "markdown-alert-warning",
        "markdown-alert-caution",
      ],
      "dataAlertType",
      "dataAlertSource",
      "dataAlertFold",
    ],
    p: [...(defaultSchema.attributes?.p ?? []), ["className", "markdown-alert-title"]],
    input: [...(defaultSchema.attributes?.input ?? []), "dataLine"],
  },
};

const processor = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ["yaml", "toml"])
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkGemoji)
  .use(remarkAlerts)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeSourceLines)
  // GitHub-compatible heading ids (github-slugger), so `#anchor` links resolve.
  .use(rehypeSlug)
  .use(rehypeSanitize, schema)
  // KaTeX runs after sanitizing: its trusted output (MathML + spans) would not survive the allowlist.
  .use(rehypeKatex, { strict: "ignore" })
  .use(rehypeStringify);

export function renderMarkdown(source: string): string {
  return String(processor.processSync(source));
}
