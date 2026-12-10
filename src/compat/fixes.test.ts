import * as gemoji from "gemoji";
import { describe, expect, it } from "vite-plus/test";
import sample from "../sample.md?raw";
import { renderMarkdown } from "../preview/pipeline.ts";
import { detectFeatures } from "./detect.ts";
import type { FeatureId } from "./features.ts";
import { applyChanges, canFix, fixSource, minimalChange } from "./fixes.ts";
import { provideEmoji } from "../preview/emoji.ts";

// The app loads the emoji table on demand; these tests run with it loaded.
provideEmoji(gemoji);

/** Fix every hit of `feature` in `source`. */
function fix(source: string, feature: FeatureId): string {
  return fixSource(source, (h) => h.feature === feature);
}

/** The words a reader sees in the rendered preview. */
function words(source: string): Set<string> {
  const text = renderMarkdown(source)
    .replace(/<annotation[\s\S]*?<\/annotation>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
  return new Set(text.split(/[\s.,:;!?()]+/).filter(Boolean));
}

const CASES: [FeatureId, string, string][] = [
  ["highlight", "A ==big deal== here", "A <mark>big deal</mark> here"],
  ["subscript", "H~2~O", "H<sub>2</sub>O"],
  ["superscript", "E = mc^2^", "E = mc<sup>2</sup>"],
  ["strike-single", "a ~two words~ b", "a ~~two words~~ b"],
  ["wikilink", "See [[Page]].", "See [Page](Page.md)."],
  ["wikilink", "See [[My Page|the page]].", "See [the page](<My Page.md>)."],
  ["wikilink", "See [[Other#Part B]].", "See [Other#Part B](Other.md#part-b)."],
  ["wikilink", "See [[#Some Heading|above]].", "See [above](#some-heading)."],
  [
    "wikiembed",
    "![[pic.png|300x200]]",
    '<img src="pic.png" alt="pic.png" width="300" height="200">',
  ],
  ["wikiembed", "![[pic.png]]", "![pic.png](pic.png)"],
  ["wikiembed", "![[Note]]", "[Note](Note.md)"],
  ["emoji-shortcode", "Ship :rocket: now", "Ship 🚀 now"],
  ["callout-obsidian", "> [!info] Read me\n> Body", "> [!NOTE]\n> **Read me**\n> Body"],
  ["callout-obsidian", "> [!danger]-\n> Body", "> [!CAUTION]\n> **Danger**\n> Body"],
  ["callout-obsidian", "> [!warning]+\n> Body", "> [!WARNING]\n> Body"],
  ["callout-obsidian", "> [!tip] Title\n> Body", "> [!TIP]\n> **Title**\n> Body"],
  [
    "container",
    "::: warning Be careful\nBody\n\nMore\n:::",
    "> [!WARNING]\n> **Be careful**\n> Body\n>\n> More",
  ],
  ["container", ":::tip\nBody\n:::", "> [!TIP]\n> Body"],
  ["container", "::: custom\nBody\n:::", "> [!NOTE]\n> **Custom**\n> Body"],
  [
    "container",
    "::: details Click me\nHidden\n:::",
    "<details>\n<summary>Click me</summary>\n\nHidden\n\n</details>",
  ],
  [
    "deflist",
    "Term\n: First\n: Second\n\nOther\n: Third",
    "**Term**\\\nFirst\\\nSecond\n\n**Other**\\\nThird",
  ],
  [
    "frontmatter-toml",
    '+++\ntitle = "Hi"\ntags = ["a", "b"]\n[author]\nname = "Me"\n+++\n\nBody',
    '---\ntitle: "Hi"\ntags: ["a", "b"]\nauthor:\n  name: "Me"\n---\n\nBody',
  ],
];

describe("quick fixes", () => {
  it.each(CASES)("%s: %j", (feature, before, after) => {
    expect(fix(before, feature)).toBe(after);
  });

  it.each(CASES)("%s round-trips: feature gone, text preserved (%j)", (feature, before) => {
    const after = fix(before, feature);
    expect(detectFeatures(after).filter((h) => h.feature === feature)).toEqual([]);
    const lost = [...words(before)].filter((w) => !words(after).has(w));
    expect(lost).toEqual([]);
  });

  it("leaves unsupported shapes alone", () => {
    const toml = "+++\n[[array.of.tables]]\na = 1\n+++\n";
    expect(fix(toml, "frontmatter-toml")).toBe(toml);
    expect(fix("Ship :notanemoji:", "emoji-shortcode")).toBe("Ship :notanemoji:");
  });

  it("fixes nested hits in later passes", () => {
    expect(
      fixSource("::: tip\nA ==mark==\n:::", (h) => ["container", "highlight"].includes(h.feature)),
    ).toBe("> [!TIP]\n> A <mark>mark</mark>");
  });

  it("fixes only what is wanted", () => {
    expect(fixSource("==a== H~2~O", (h) => h.feature === "subscript")).toBe("==a== H<sub>2</sub>O");
  });

  it("makes the welcome document GitHub-safe for every fixable Obsidian-only feature", () => {
    const fixed = fixSource(sample, (h) => canFix(h.feature));
    const left = new Set(detectFeatures(fixed).map((h) => h.feature));
    for (const f of [
      "highlight",
      "wikilink",
      "container",
      "deflist",
      "emoji-shortcode",
      "subscript",
      "superscript",
    ] as const)
      expect(left.has(f), f).toBe(false);
  });
});

describe("helpers", () => {
  it("skips overlapping changes", () => {
    expect(
      applyChanges("abcdef", [
        { from: 0, to: 4, insert: "X" },
        { from: 2, to: 3, insert: "Y" },
        { from: 5, to: 6, insert: "Z" },
      ]),
    ).toBe("XeZ");
  });

  it("trims a replacement to its changed middle", () => {
    expect(minimalChange("hello world", "hello brave world")).toEqual({
      from: 6,
      to: 6,
      insert: "brave ",
    });
    expect(minimalChange("same", "same")).toBeNull();
  });
});
