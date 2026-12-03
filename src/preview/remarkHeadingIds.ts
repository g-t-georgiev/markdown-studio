import type { Heading, Root, Text } from "mdast";
import type { VFile } from "vfile";
import { visit } from "unist-util-visit";

/** `{#id}` at the end of a heading (Pandoc `header_attributes`, VitePress custom anchors). */
const ATTR = /[ \t]*\{#([^\s{}#]+)\}[ \t]*$/;

declare module "mdast" {
  interface HeadingData {
    /** The custom id written as `{#id}`, for the analyzer. */
    customId?: string;
  }
}

/**
 * Give headings ending in `{#id}` that id and remove the braces from their text. rehype-slug
 * leaves headings that already have an id alone, so links to `#id` work in the preview, the
 * outline, completion and the link checks.
 */
export function remarkHeadingIds() {
  return (tree: Root, file: VFile) => {
    const source = String(file.value);
    visit(tree, "heading", (node: Heading) => {
      const last = node.children.at(-1);
      if (last?.type !== "text") return;
      const m = ATTR.exec(last.value);
      if (!m) return;
      // Ignore an escaped brace (`\{#id}`): the source must spell the attribute exactly.
      const end = last.position?.end.offset;
      if (end !== undefined) {
        const written = source.slice(end - m[0].trimEnd().length, end);
        if (written !== m[0].trimEnd() || source[end - m[0].trimEnd().length - 1] === "\\") return;
      }
      const text: Text = last;
      text.value = text.value.slice(0, m.index).trimEnd();
      if (!text.value) node.children.pop();
      node.data = {
        ...node.data,
        customId: m[1],
        hProperties: { ...node.data?.hProperties, id: m[1] },
      };
    });
  };
}
