import type { Root } from "mdast";
import { visit } from "unist-util-visit";
import type { Heading } from "../preview/rehypeHeadings.ts";

/** What link completion (and later validation) needs to know about the document. */
export interface LinkModel {
  headings: Heading[];
  /** Relative link and image targets already used (no `#anchors`, no `scheme:` URLs), in order. */
  targets: string[];
  /** Reference definition labels as written (`[label]: url`). */
  definitions: string[];
  /** Footnote labels (`[^label]: text`). */
  footnotes: string[];
  /** Pages already linked with `[[Page]]`. */
  wikiPages: string[];
}

export const EMPTY_MODEL: LinkModel = {
  headings: [],
  targets: [],
  definitions: [],
  footnotes: [],
  wikiPages: [],
};

const EXTERNAL = /^[a-z][a-z0-9+.-]*:/i;

interface WikiProps {
  dataSyntax?: string;
  dataTarget?: string;
}

export function collectLinks(tree: Root, headings: Heading[]): LinkModel {
  const targets = new Set<string>();
  const definitions = new Set<string>();
  const footnotes = new Set<string>();
  const wikiPages = new Set<string>();

  visit(tree, (node) => {
    switch (node.type) {
      case "link":
      case "image":
      case "definition": {
        const props = (node.data as { hProperties?: WikiProps } | undefined)?.hProperties;
        if (props?.dataSyntax === "wikilink") {
          if (props.dataTarget) wikiPages.add(props.dataTarget);
          return;
        }
        if (node.type === "definition") definitions.add(node.label ?? node.identifier);
        const url = decodeURI(node.url.split("#")[0]);
        if (url && !EXTERNAL.test(url)) targets.add(url);
        return;
      }
      case "footnoteDefinition":
        footnotes.add(node.label ?? node.identifier);
        return;
    }
  });

  return {
    headings,
    targets: [...targets],
    definitions: [...definitions],
    footnotes: [...footnotes],
    wikiPages: [...wikiPages],
  };
}

function decodeURI(url: string): string {
  try {
    return globalThis.decodeURI(url);
  } catch {
    return url;
  }
}
