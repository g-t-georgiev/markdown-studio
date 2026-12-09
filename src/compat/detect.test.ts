import * as gemoji from "gemoji";
import { describe, expect, it } from "vite-plus/test";
import sample from "../sample.md?raw";
import { detectFeatures } from "./detect.ts";
import type { FeatureId } from "./features.ts";
import { provideEmoji } from "../preview/emoji.ts";

// The app loads the emoji table on demand; these tests run with it loaded.
provideEmoji(gemoji);

/** Features found in `source`, with the source text each hit covers. */
function hits(source: string) {
  return detectFeatures(source).map((h) => ({
    feature: h.feature,
    line: h.line,
    text: source.slice(h.from, h.to),
    ...(h.detail ? { detail: h.detail } : {}),
  }));
}

function features(source: string): FeatureId[] {
  return [...new Set(detectFeatures(source).map((h) => h.feature))];
}

describe("detectFeatures", () => {
  it("reports nothing for core CommonMark", () => {
    expect(
      hits("# Title\n\nSome *em* and **strong**, `code` and [a link](x.md).\n\n- a\n- b"),
    ).toEqual([]);
  });

  it("detects tables and alignment", () => {
    expect(features("| a | b |\n| - | - |\n| 1 | 2 |")).toEqual(["table"]);
    const aligned = hits("| a | b |\n| :- | -: |\n| 1 | 2 |");
    expect(aligned.map((h) => h.feature)).toEqual(["table", "table-align"]);
    expect(aligned[1].text).toBe("| a | b |\n| :- | -: |");
  });

  it("detects both strikethrough flavours", () => {
    expect(hits("~~gone~~ and ~two words~")).toEqual([
      { feature: "strikethrough", line: 1, text: "~~gone~~" },
      { feature: "strike-single", line: 1, text: "~two words~" },
    ]);
  });

  it("detects task list items by their first line", () => {
    expect(hits("- [ ] todo\n- [x] done\n- plain")).toEqual([
      { feature: "tasklist", line: 1, text: "- [ ] todo" },
      { feature: "tasklist", line: 2, text: "- [x] done" },
    ]);
  });

  it("detects bare URLs but not bracketed or angle links", () => {
    expect(hits("See https://example.com, [x](https://a.b) and <https://c.d>")).toEqual([
      {
        feature: "autolink-literal",
        line: 1,
        text: "https://example.com",
        detail: "https://example.com",
      },
    ]);
  });

  it("detects footnote references and definitions", () => {
    expect(hits("A[^1]\n\n[^1]: Note").map((h) => [h.feature, h.line])).toEqual([
      ["footnote", 1],
      ["footnote", 3],
    ]);
  });

  it("tells GitHub alerts from Obsidian callouts", () => {
    expect(
      hits("> [!NOTE]\n> GitHub\n\n> [!info] Title\n> Obsidian\n\n> [!tip]-\n> Folded"),
    ).toEqual([
      { feature: "alert-github", line: 1, text: "> [!NOTE]\n> GitHub", detail: "note" },
      { feature: "callout-obsidian", line: 4, text: "> [!info] Title\n> Obsidian", detail: "info" },
      { feature: "callout-obsidian", line: 7, text: "> [!tip]-\n> Folded", detail: "tip" },
    ]);
  });

  it("detects inline and display math", () => {
    expect(hits("$x$\n\n$$\ny\n$$")).toEqual([
      { feature: "math-inline", line: 1, text: "$x$" },
      { feature: "math-block", line: 3, text: "$$\ny\n$$" },
    ]);
  });

  it("detects mermaid but not other code", () => {
    expect(features("```mermaid\ngraph TD\n```\n\n```ts\nlet x\n```")).toEqual(["mermaid"]);
  });

  it("detects emoji shortcodes, but only real ones and not in code", () => {
    expect(hits("Ship it :rocket: at 10:30 :notanemoji: `:smile:`")).toEqual([
      { feature: "emoji-shortcode", line: 1, text: ":rocket:", detail: "rocket" },
    ]);
  });

  it("detects frontmatter flavours", () => {
    expect(features("---\na: 1\n---\n\nx")).toEqual(["frontmatter-yaml"]);
    expect(features('+++\na = "1"\n+++\n\nx')).toEqual(["frontmatter-toml"]);
  });

  it("classifies raw HTML tags and attributes", () => {
    expect(
      hits(
        '<details class="x">\n<summary>S</summary>\n\nB\n\n</details>\n\nPress <kbd style="color:red">K</kbd>',
      ),
    ).toEqual([
      { feature: "html-tag:details", line: 1, text: '<details class="x">', detail: "details" },
      { feature: "html-attr:class", line: 1, text: '<details class="x">', detail: "details" },
      { feature: "html-tag:summary", line: 2, text: "<summary>", detail: "summary" },
      { feature: "html-tag:kbd", line: 8, text: '<kbd style="color:red">', detail: "kbd" },
      { feature: "html-attr:style", line: 8, text: '<kbd style="color:red">', detail: "kbd" },
    ]);
  });

  it("detects wiki links and embeds", () => {
    expect(hits("[[Page|Alias]] and ![[pic.png|200]] and ![[Note]]")).toEqual([
      { feature: "wikilink", line: 1, text: "[[Page|Alias]]" },
      { feature: "wikiembed", line: 1, text: "![[pic.png|200]]" },
      { feature: "wikiembed", line: 1, text: "![[Note]]" },
    ]);
  });

  it("detects highlight, subscript and superscript with exact ranges", () => {
    expect(hits("Text\n\n==hi== H~2~O x^2^")).toEqual([
      { feature: "highlight", line: 3, text: "==hi==" },
      { feature: "subscript", line: 3, text: "~2~" },
      { feature: "superscript", line: 3, text: "^2^" },
    ]);
  });

  it("finds repeated inline syntax at the right offsets", () => {
    const found = detectFeatures("a ==x== b ==x==");
    expect(found.map((h) => h.from)).toEqual([2, 10]);
  });

  it("detects definition lists", () => {
    expect(hits("Term\n: Definition")).toEqual([
      { feature: "deflist", line: 1, text: "Term\n: Definition" },
    ]);
  });

  it("detects containers as whole lines and keeps later offsets exact", () => {
    const src = "::: warning Be careful\nBody\n:::\n\nAfter ==mark==";
    expect(hits(src)).toEqual([
      {
        feature: "container",
        line: 1,
        text: "::: warning Be careful\nBody\n:::",
        detail: "warning",
      },
      { feature: "highlight", line: 5, text: "==mark==" },
    ]);
  });

  it("ignores text and leaf directives", () => {
    expect(hits("Ratio 3:1 at 10:30, :name and\n\n::leaf")).toEqual([]);
  });

  it("finds features nested in lists and quotes", () => {
    expect(hits("> - item with ==mark==")).toEqual([
      { feature: "highlight", line: 1, text: "==mark==" },
    ]);
  });
});

describe("welcome document", () => {
  it("uses nearly every feature", () => {
    const found = new Set(features(sample));
    for (const f of [
      "table",
      "tasklist",
      "alert-github",
      "callout-obsidian",
      "math-inline",
      "mermaid",
      "emoji-shortcode",
      "frontmatter-yaml",
      "highlight",
      "wikilink",
      "deflist",
      "container",
    ] as const) {
      expect(found, f).toContain(f);
    }
  });

  it("matches the golden feature list", () => {
    expect(hits(sample)).toMatchSnapshot();
  });
});
