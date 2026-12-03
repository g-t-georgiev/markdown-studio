import type { Link, Parent, PhrasingContent, Root, Text } from "mdast";
import type { Position } from "unist";
import type { VFile } from "vfile";
import { SKIP, visit } from "unist-util-visit";
import { createLocator, locateInNode, type Locator } from "./positions.ts";

/**
 * Inline syntax extensions implemented as text-node transforms:
 *
 * - `==highlight==`            → <mark>      (Obsidian, Pandoc `+mark`, markdown-it-mark)
 * - `H~2~O`, `X^2^`            → <sub>/<sup> (Pandoc; content without spaces)
 * - `~some words~`             → <del>       (GitHub single-tilde strikethrough, kept for spaced text)
 * - `[[Page]]`, `[[Page|Alias]]`, `[[Page#Heading]]`, `[[#Heading]]` → wiki links (Obsidian, Foam, etc.)
 * - `![[image.png]]`           → embedded image (Obsidian)
 *
 * They only see plain text, so they never fire inside code spans or code blocks.
 * Each produced node records its syntax in `data-syntax` for the compatibility analyzer.
 */

const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i;

// Order matters: embeds before links, then marks, then sub/sup.
const PATTERN = new RegExp(
  [
    String.raw`!\[\[([^\[\]\n]+?)\]\]`, // 1: embed
    String.raw`\[\[([^\[\]\n]+?)\]\]`, // 2: wiki link
    String.raw`==(?=\S)([^=\n]*?[^\s=])==`, // 3: highlight
    String.raw`~(?=\S)([^~\n]*?\S)~`, // 4: sub (no spaces) or single-tilde strike (spaces)
    String.raw`\^([^\s^]+)\^`, // 5: superscript
  ].join("|"),
  "g",
);

export function slugify(text: string): string {
  // Same shape as github-slugger for typical headings.
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function element(tag: string, syntax: string, children: PhrasingContent[]): PhrasingContent {
  // A neutral mdast node rendered as `tag` by remark-rehype via data.hName.
  return {
    type: "emphasis",
    children,
    data: { hName: tag, hProperties: { dataSyntax: syntax } },
  };
}

function wikiLink(target: string): PhrasingContent {
  const [rawPage, alias] = target.split("|", 2);
  const [page, heading] = rawPage.split("#", 2);
  const label = alias?.trim() || (page.trim() ? rawPage.trim() : heading?.trim() || rawPage);
  const href = page.trim()
    ? `${encodeURI(page.trim())}${/\.[a-z0-9]+$/i.test(page.trim()) ? "" : ".md"}${heading ? `#${slugify(heading)}` : ""}`
    : `#${slugify(heading ?? "")}`;
  const link: Link = {
    type: "link",
    url: href,
    children: [{ type: "text", value: label }],
    data: {
      hProperties: {
        className: ["wikilink"],
        dataSyntax: "wikilink",
        dataTarget: page.trim(),
      },
    },
  };
  return link;
}

function embed(target: string): PhrasingContent {
  const [file, size] = target.split("|", 2);
  if (!IMAGE_EXT.test(file.trim())) {
    return {
      ...(wikiLink(target) as Link),
      data: { hProperties: { className: ["wikilink", "wikilink-embed"], dataSyntax: "wikiembed" } },
    };
  }
  const width = size && /^\d+(x\d+)?$/.test(size.trim()) ? size.trim().split("x") : null;
  return {
    type: "image",
    url: encodeURI(file.trim()),
    alt: file.trim(),
    data: {
      hProperties: {
        dataSyntax: "wikiembed",
        ...(width ? { width: width[0], ...(width[1] ? { height: width[1] } : {}) } : {}),
      },
    },
  };
}

/** Source position of a match, so the compatibility analyzer can point at it. */
type Place = (match: string, index: number) => Position | undefined;

function splitText(value: string, place: Place): PhrasingContent[] | null {
  PATTERN.lastIndex = 0;
  const out: PhrasingContent[] = [];
  let last = 0;
  let found = false;
  for (let m = PATTERN.exec(value); m; m = PATTERN.exec(value)) {
    found = true;
    if (m.index > last) out.push({ type: "text", value: value.slice(last, m.index) });
    const before = out.length;
    if (m[1] !== undefined) out.push(embed(m[1]));
    else if (m[2] !== undefined) out.push(wikiLink(m[2]));
    else if (m[3] !== undefined)
      out.push(element("mark", "highlight", [{ type: "text", value: m[3] }]));
    else if (m[4] !== undefined) {
      out.push(
        /\s/.test(m[4])
          ? element("del", "strike-single", [{ type: "text", value: m[4] }])
          : element("sub", "subscript", [{ type: "text", value: m[4] }]),
      );
    } else if (m[5] !== undefined)
      out.push(element("sup", "superscript", [{ type: "text", value: m[5] }]));
    const position = place(m[0], m.index);
    if (position) out[before].position = position;
    last = m.index + m[0].length;
  }
  if (!found) return null;
  if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  return out;
}

export function remarkInlineExtensions() {
  return (tree: Root, file: VFile) => {
    const source = String(file.value);
    let locator: Locator | null = null;
    visit(tree, "text", (node: Text, index, parent: Parent | undefined) => {
      if (!parent || index === undefined) return;
      let cursor = 0;
      const replacement = splitText(node.value, (match, at) => {
        const from = locateInNode(source, node, match, at, cursor);
        if (from === null) return undefined;
        cursor = from + match.length;
        locator ??= createLocator(source);
        return locator.position(from, cursor);
      });
      if (!replacement) return;
      parent.children.splice(index, 1, ...(replacement as never[]));
      return [SKIP, index + replacement.length];
    });
  };
}
