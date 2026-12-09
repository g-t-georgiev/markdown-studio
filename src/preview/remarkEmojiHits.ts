import type { Root, Text } from "mdast";
import type { VFile } from "vfile";
import { visit } from "unist-util-visit";
import { emojiNames, SHORTCODE } from "./emoji.ts";
import { locateInNode } from "./positions.ts";

export interface EmojiShortcode {
  name: string;
  /** Offsets into the processed source (`file.value`). */
  from: number;
  to: number;
}

declare module "vfile" {
  interface DataMap {
    emojiShortcodes: EmojiShortcode[];
  }
}

/**
 * remark-gemoji swaps `:rocket:` for 🚀 and leaves no trace, so this plugin runs just before
 * it and records every shortcode it will replace in `file.data.emojiShortcodes` (none until
 * the table is loaded, as none is replaced).
 */
export function remarkEmojiHits() {
  return (tree: Root, file: VFile) => {
    const source = String(file.value);
    const hits: EmojiShortcode[] = [];
    const nameToEmoji = emojiNames();
    file.data.emojiShortcodes = hits;
    if (!nameToEmoji) return;
    visit(tree, "text", (node: Text) => {
      let cursor = 0;
      for (const m of node.value.matchAll(SHORTCODE)) {
        if (!Object.hasOwn(nameToEmoji, m[1])) continue;
        const from = locateInNode(source, node, m[0], m.index, cursor);
        if (from === null) continue;
        cursor = from + m[0].length;
        hits.push({ name: m[1], from, to: cursor });
      }
    });
  };
}
