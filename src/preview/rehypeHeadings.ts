import type { Element, Root } from "hast";
import { toString } from "hast-util-to-string";
import type { VFile } from "vfile";
import { visit } from "unist-util-visit";

export interface Heading {
  /** 1–6. */
  depth: number;
  /** The heading's visible text. */
  text: string;
  /** The element id the preview uses (github-slugger, unique per document). */
  id: string;
  /** 1-based source line of the heading. */
  line: number;
}

declare module "vfile" {
  interface DataMap {
    headings: Heading[];
  }
}

const RANK: Record<string, number> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };

/**
 * Record every heading with the id `rehype-slug` gave it. Runs right after rehype-slug, so
 * the outline, link completion and link validation use exactly the ids the preview renders.
 */
export function rehypeHeadings() {
  return (tree: Root, file: VFile) => {
    const headings: Heading[] = [];
    visit(tree, "element", (node: Element) => {
      const depth = RANK[node.tagName];
      const id = node.properties.id;
      const line = node.position?.start.line;
      if (depth && typeof id === "string" && line)
        headings.push({ depth, text: toString(node).trim(), id, line });
    });
    file.data.headings = headings;
  };
}
