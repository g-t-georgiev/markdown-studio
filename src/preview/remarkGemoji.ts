import type { Root } from "mdast";
import { findAndReplace } from "mdast-util-find-and-replace";
import { emojiNames, SHORTCODE } from "./emoji.ts";

/**
 * remark-gemoji over the lazily loaded table (emoji.ts): `:rocket:` → 🚀. Before the table is
 * loaded it leaves shortcodes as text; the preview renders again once it arrives.
 */
export function remarkGemoji() {
  return (tree: Root) => {
    const names = emojiNames();
    if (!names) return;
    findAndReplace(tree, [
      SHORTCODE,
      (_: string, name: string) => (Object.hasOwn(names, name) ? names[name] : false),
    ]);
  };
}
