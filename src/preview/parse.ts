import type { Root as MdastRoot } from "mdast";
import rehypeRaw from "rehype-raw";
import rehypeSlug from "rehype-slug";
import remarkDefinitionList, { defListHastHandlers } from "remark-definition-list";
import remarkDirective from "remark-directive";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified, type PluggableList } from "unified";
import { VFile } from "vfile";
import { remarkAlerts } from "./remarkAlerts.ts";
import { remarkEmojiHits } from "./remarkEmojiHits.ts";
import { remarkGemoji } from "./remarkGemoji.ts";
import { normalizeContainerFences, remarkContainers } from "./remarkContainers.ts";
import { rehypeHeadings, type Heading } from "./rehypeHeadings.ts";
import { remarkHeadingIds } from "./remarkHeadingIds.ts";
import { remarkInlineExtensions } from "./remarkInline.ts";

/*
 * The parse half of the pipeline. It has no DOM dependencies (KaTeX, which needs the DOM in
 * browser builds, stays in pipeline.ts), so it also runs in Node and in Web Workers.
 */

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
  // `## Title {#id}`: a custom heading id (runs last, on the final heading text).
  remarkHeadingIds,
];

/** The remark half: parse plus mdast transforms. */
const parser = unified().use(remarkParse).use(remarkPlugins);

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

/** The rehype steps that decide heading ids, without sanitizing or HTML output (for indexing). */
const headingRenderer = unified()
  .use(remarkRehype, { allowDangerousHtml: true, handlers: defListHastHandlers })
  .use(rehypeRaw)
  .use(rehypeSlug)
  .use(rehypeHeadings);

/** The headings of a parsed document with the ids the preview would give them, cheaply. */
export function headingsOf(parsed: ParsedMarkdown): Heading[] {
  const file = new VFile(parsed.file.value);
  headingRenderer.runSync(parsed.tree, file);
  return file.data.headings ?? [];
}
