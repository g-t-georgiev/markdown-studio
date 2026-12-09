import { describe, expect, it } from "vite-plus/test";
import { completeLine } from "../links/complete.ts";
import { EMPTY_MODEL } from "../links/model.ts";
import { emojiList, emojiNames, hasShortcode } from "./emoji.ts";
import { loadEmoji } from "./emojiLoad.ts";
import { parseMarkdown } from "./parse.ts";
import { renderMarkdown } from "./pipeline.ts";

// Runs in file order: first without the table (as the app starts), then after loading it.
describe("lazy emoji table", () => {
  it("spots shortcode-shaped text", () => {
    expect(hasShortcode("Ship :rocket: now")).toBe(true);
    expect(hasShortcode("Ship :+1:")).toBe(true);
    expect(hasShortcode("10:30 and a: b")).toBe(false);
  });

  it("leaves shortcodes as text and records no hits before the table loads", () => {
    expect(emojiNames()).toBeNull();
    expect(renderMarkdown("Ship :rocket: now")).toContain("Ship :rocket: now");
    expect(parseMarkdown("Ship :rocket: now").file.data.emojiShortcodes).toEqual([]);
  });

  it("offers no emoji completions yet, and starts loading the table", async () => {
    expect(completeLine("Ship :roc", EMPTY_MODEL)?.options).toEqual([]);
    await loadEmoji();
    expect(emojiList()).not.toBeNull();
  });

  it("replaces shortcodes, records hits and completes them once loaded", async () => {
    await loadEmoji();
    expect(renderMarkdown("Ship :rocket: now")).toContain("Ship 🚀 now");
    expect(parseMarkdown("Ship :rocket: now").file.data.emojiShortcodes).toEqual([
      { name: "rocket", from: 5, to: 13 },
    ]);
    const options = completeLine("Ship :roc", EMPTY_MODEL)?.options ?? [];
    expect(options.some((o) => o.label === ":rocket:")).toBe(true);
  });
});
