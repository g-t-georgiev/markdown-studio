import { emojiNames, provideEmoji } from "./emoji.ts";

let loading: Promise<void> | null = null;

/** Load the shortcode table into `emoji.ts` (once). Main thread only: see emoji.ts. */
export function loadEmoji(): Promise<void> {
  if (emojiNames()) return Promise.resolve();
  loading ??= import("gemoji").then(provideEmoji);
  return loading;
}
