import type { Gemoji } from "gemoji";

/*
 * The `:shortcode:` → emoji table (gemoji, about 200 kB), shared by the parser, the
 * compatibility analyzer and emoji completion. The main thread loads it only for documents
 * that use shortcodes (`loadEmoji` in emojiLoad.ts); until then shortcodes stay text. The
 * index worker provides it up front. This module has no dynamic import, so the worker
 * bundle never tries to load a chunk from its blob: URL (VS Code).
 */

/** The shape GitHub (and remark-gemoji) replaces: `:rocket:`, `:+1:`. */
export const SHORTCODE = /:(\+1|[-\w]+):/g;

let names: Record<string, string> | null = null;
let list: Gemoji[] | null = null;

/**
 * Make the table available (from a static or a dynamic import of `gemoji`). The list, with
 * descriptions, is only for completion; the worker gives just the names.
 */
export function provideEmoji(table: { nameToEmoji: Record<string, string>; gemoji?: Gemoji[] }) {
  names = table.nameToEmoji;
  list = table.gemoji ?? null;
}

/** Shortcode name → emoji, or null before the table is loaded. */
export function emojiNames(): Record<string, string> | null {
  return names;
}

/** Every emoji with its names, or null before the table is loaded. */
export function emojiList(): Gemoji[] | null {
  return list;
}

/** Whether `text` has something shaped like a shortcode (so the table is worth loading). */
export function hasShortcode(text: string): boolean {
  return /:(\+1|[-\w]+):/.test(text);
}
